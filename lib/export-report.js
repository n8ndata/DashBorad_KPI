'use strict';

/**
 * Builds the downloadable Excel report as a styled dashboard.
 *
 * Sheet "สรุป KPI" has selectable dropdown filters (Month / Day / Shift / Model).
 * All KPI values and summary tables are real Excel formulas (SUMIFS / COUNTIFS)
 * that read the "ข้อมูล Lot" sheet, so changing a dropdown recalculates the report.
 * Each formula also stores a cached result so the file shows values before recalc.
 */

const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { injectCharts } = require('./xlsx-charts');

// ---------- Palette ----------
const NAVY = 'FF0F172A';
const SLATE_DARK = 'FF1E293B';
const SLATE_MID = 'FF334155';
const SLATE_TEXT = 'FF334155';
const MUTED = 'FF64748B';
const BORDER = 'FFCBD5E1';
const WHITE = 'FFFFFFFF';
const ROW_ALT = 'FFF8FAFC';
const HEAD_FILL = 'FFE2E8F0';
const SUBTEXT = 'FFE2E8F0';

const ACCENTS = {
  blue: { accent: 'FF0284C7', valueColor: 'FF0369A1', tint: 'FFE0F2FE' },
  slate: { accent: 'FF475569', valueColor: 'FF0F172A', tint: 'FFF1F5F9' },
  green: { accent: 'FF059669', valueColor: 'FF047857', tint: 'FFD1FAE5' },
  red: { accent: 'FFDC2626', valueColor: 'FFB91C1C', tint: 'FFFEE2E2' },
  amber: { accent: 'FFD97706', valueColor: 'FFB45309', tint: 'FFFEF3C7' },
  violet: { accent: 'FF7C3AED', valueColor: 'FF6D28D9', tint: 'FFEDE9FE' },
  teal: { accent: 'FF0D9488', valueColor: 'FF0F766E', tint: 'FFCCFBF1' },
};

const INPUT_FILL = 'FFFEF3C7';
const INPUT_BORDER = 'FFD97706';

const thinSide = () => ({ style: 'thin', color: { argb: BORDER } });
const thinAll = () => ({ top: thinSide(), bottom: thinSide(), left: thinSide(), right: thinSide() });
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function setFill(ws, r1, c1, r2, c2, argb) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) ws.getCell(r, c).fill = solid(argb);
  }
}

function setBoxBorder(ws, r1, c1, r2, c2, topStyle) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      const b = cell.border || {};
      if (r === r1) b.top = topStyle || thinSide();
      if (r === r2) b.bottom = thinSide();
      if (c === c1) b.left = thinSide();
      if (c === c2) b.right = thinSide();
      cell.border = b;
    }
  }
}

function colName(n) {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = (n - m - 1) / 26;
  }
  return s;
}

function kpiCard(ws, topRow, leftCol, card) {
  const r1 = topRow;
  const r2 = topRow + 2;
  const c1 = leftCol;
  const c2 = leftCol + 1;
  ws.mergeCells(r1, c1, r1, c2);
  ws.mergeCells(r1 + 1, c1, r1 + 1, c2);
  ws.mergeCells(r2, c1, r2, c2);
  setFill(ws, r1, c1, r2, c2, card.tint);
  setBoxBorder(ws, r1, c1, r2, c2, { style: 'medium', color: { argb: card.accent } });

  const label = ws.getCell(r1, c1);
  label.value = card.label;
  label.font = { name: 'Calibri', size: 9, bold: true, color: { argb: card.accent } };
  label.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  const val = ws.getCell(r1 + 1, c1);
  val.value = card.formula
    ? { formula: card.formula, result: Number(card.value) || 0 }
    : card.value;
  val.numFmt = card.numFmt;
  val.font = { name: 'Calibri', size: 20, bold: true, color: { argb: card.valueColor } };
  val.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };

  const foot = ws.getCell(r2, c1);
  foot.value = card.foot;
  foot.font = { name: 'Calibri', size: 9, color: { argb: MUTED } };
  foot.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
}

function sectionBar(ws, row, text) {
  ws.mergeCells(row, 1, row, 8);
  setFill(ws, row, 1, row, 8, SLATE_DARK);
  setBoxBorder(ws, row, 1, row, 8, { style: 'medium', color: { argb: SLATE_DARK } });
  const c = ws.getCell(row, 1);
  c.value = text;
  c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: WHITE } };
  c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(row).height = 20;
}

function writeTable(ws, startRow, header, data, opts = {}) {
  const textCols = new Set(opts.textCols || []);
  header.forEach((h, i) => {
    const cell = ws.getCell(startRow, i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: NAVY } };
    cell.fill = solid(HEAD_FILL);
    cell.alignment = { horizontal: i === 0 || textCols.has(i) ? 'left' : 'right', vertical: 'middle', indent: i === 0 ? 1 : 0 };
    cell.border = thinAll();
  });
  ws.getRow(startRow).height = 18;

  data.forEach((vals, ri) => {
    const r = startRow + 1 + ri;
    vals.forEach((v, i) => {
      const isText = i === 0 || textCols.has(i);
      const cell = ws.getCell(r, i + 1);
      if (v && typeof v === 'object' && v.formula) {
        cell.value = { formula: v.formula, result: v.result === undefined ? 0 : v.result };
      } else {
        cell.value = v;
      }
      cell.font = { name: 'Calibri', size: 10, bold: i === 0, color: { argb: isText ? NAVY : SLATE_TEXT } };
      cell.alignment = { horizontal: isText ? 'left' : 'right', vertical: 'middle', indent: i === 0 ? 1 : 0 };
      if (!isText && opts.formats && opts.formats[i]) cell.numFmt = opts.formats[i];
      cell.fill = solid(ri % 2 === 0 ? WHITE : ROW_ALT);
      cell.border = thinAll();
    });
  });
  return startRow + data.length; // last written row (header when data is empty)
}

function pct(v) {
  return Number((Number(v) || 0).toFixed(2));
}

function addFilterCell(ws, cellAddr, labelAddr, label, listRef, value) {
  const lc = ws.getCell(labelAddr);
  lc.value = label + ' \u25BE';
  lc.fill = solid(SLATE_DARK);
  lc.font = { name: 'Calibri', size: 10, bold: true, color: { argb: WHITE } };
  lc.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  lc.border = thinAll();

  const cell = ws.getCell(cellAddr);
  cell.value = value;
  cell.fill = solid(INPUT_FILL);
  cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: NAVY } };
  cell.alignment = { horizontal: 'center', vertical: 'middle' };
  cell.border = {
    top: thinSide(), bottom: thinSide(), left: thinSide(), right: thinSide(),
    // keep a visible edge so users see the cell is a dropdown
  };
  cell.border = {
    top: { style: 'medium', color: { argb: INPUT_BORDER } },
    bottom: { style: 'medium', color: { argb: INPUT_BORDER } },
    left: { style: 'medium', color: { argb: INPUT_BORDER } },
    right: { style: 'medium', color: { argb: INPUT_BORDER } },
  };
  cell.dataValidation = {
    type: 'list',
    allowBlank: false,
    showDropDown: false,
    formulae: [listRef],
    showErrorMessage: true,
    errorTitle: 'ค่าไม่ถูกต้อง',
    error: 'กรุณาเลือกค่าจากรายการด้านล่าง',
  };
}

// Workbook names used by the four filter dropdowns. Each name is a dynamic
// OFFSET over the hidden _lists sheet, so the ImportData macro only has to
// rewrite the list values and the dropdowns follow the new data size.
const DYNAMIC_NAMES = [
  ['pv_month', 'OFFSET(_lists!$A$2,0,0,COUNTA(_lists!$A:$A)-1,1)'],
  ['pv_day', 'OFFSET(_lists!$B$2,0,0,COUNTA(_lists!$B:$B)-1,1)'],
  ['pv_shift', 'OFFSET(_lists!$C$2,0,0,COUNTA(_lists!$C:$C)-1,1)'],
  ['pv_model', 'OFFSET(_lists!$D$2,0,0,COUNTA(_lists!$D:$D)-1,1)'],
];

async function addDynamicNames(buf) {
  const zip = await JSZip.loadAsync(buf);
  let xml = await zip.file('xl/workbook.xml').async('string');
  const block = '<definedNames>' + DYNAMIC_NAMES
    .map(([n, f]) => `<definedName name="${n}">${f}</definedName>`).join('') + '</definedNames>';
  if (/<definedNames\s*\/>/.test(xml)) xml = xml.replace(/<definedNames\s*\/>/, block);
  else if (/<definedNames>[\s\S]*?<\/definedNames>/.test(xml)) xml = xml.replace(/<definedNames>[\s\S]*?<\/definedNames>/, block);
  else xml = xml.replace('<calcPr', block + '<calcPr');
  zip.file('xl/workbook.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function buildReport({ rows, allRows, sum, analytics, filterText }) {
  const base = allRows && allRows.length ? allRows : rows;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PRODUCT03 Production Dashboard';
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  // ---------- Dropdown option lists (from the full dataset) ----------
  const uniq = (arr) => Array.from(new Set(arr.filter((v) => v !== '' && v !== null && v !== undefined)));
  const months = uniq(base.map((r) => r.month)).sort((a, b) => a - b);
  const days = uniq(base.map((r) => r.day)).sort((a, b) => a - b);
  const shiftOrder = { Day: 0, Night: 1 };
  const shifts = uniq(base.map((r) => r.shift)).sort((a, b) => (shiftOrder[a] ?? 9) - (shiftOrder[b] ?? 9) || String(a).localeCompare(String(b)));
  const baseModels = uniq(base.map((r) => r.model)).sort((a, b) => String(a).localeCompare(String(b)));
  const dates = uniq(base.map((r) => r.date)).sort();

  const listCol = (n) => colName(n);
  // lastRow is inclusive on the _lists sheet (row 1 is the header)
  const listRange = (col, lastRow) => `_lists!$${listCol(col)}$2:$${listCol(col)}$${Math.max(lastRow, 2)}`;

  // =====================================================================
  // Sheet 1: สรุป KPI (dashboard layout) — must stay the first sheet
  // =====================================================================
  const ws = wb.addWorksheet('สรุป KPI', { views: [{ showGridLines: false }] });
  const SUMMARY_COLS = 8;
  for (let i = 1; i <= SUMMARY_COLS; i++) ws.getColumn(i).width = 18;
  ws.getColumn(9).width = 2.5; // spacer before charts

  // Hidden helper sheet: dropdown option lists + Top 10 ranking scores
  const wsLists = wb.addWorksheet('_lists', { state: 'hidden', views: [{ showGridLines: false }] });
  const putList = (col, title, items) => {
    wsLists.getCell(1, col).value = title;
    items.forEach((v, i) => { wsLists.getCell(i + 2, col).value = v; });
  };
  putList(1, 'Month', ['All', ...months]);
  putList(2, 'Day', ['All', ...days]);
  putList(3, 'Shift', ['All', ...shifts]);
  putList(4, 'Model', ['All', ...baseModels]);
  // Section titles (column J) are read by the ImportData macro when it rebuilds the summary.
  wsLists.getCell(1, 10).value = 'สรุปตามวันที่ (By Date)';
  wsLists.getCell(2, 10).value = 'Top 10 Models by Panel Out';
  wsLists.getCell(3, 10).value = 'สรุปตามกะ (Shift)';
  wsLists.getCell(4, 10).value = 'สรุปตาม Model';
  // model names (col F) + ranking score (col G) for the dynamic Top 10 table
  const modelMetaAll = new Map();
  for (const r of base) {
    if (!modelMetaAll.has(r.model)) modelMetaAll.set(r.model, { partNo: r.partNo });
  }
  baseModels.forEach((m, i) => {
    wsLists.getCell(i + 2, 6).value = m;
    wsLists.getCell(i + 2, 8).value = (modelMetaAll.get(m) || {}).partNo || '';
  });

  // --- Title banner ---
  ws.mergeCells(1, 1, 2, SUMMARY_COLS);
  setFill(ws, 1, 1, 2, SUMMARY_COLS, NAVY);
  const title = ws.getCell(1, 1);
  title.value = 'PRODUCT03 PRODUCTION DASHBOARD';
  title.font = { name: 'Calibri', size: 20, bold: true, color: { argb: WHITE } };
  title.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 14;

  // --- Selectable filter bar (row 3) ---
  // B3 = Month, D3 = Day, F3 = Shift, H3 = Model. Helper formulas read these cells.
  addFilterCell(ws, 'B3', 'A3', 'Month', 'pv_month', 'All');
  addFilterCell(ws, 'D3', 'C3', 'Day', 'pv_day', 'All');
  addFilterCell(ws, 'F3', 'E3', 'Shift', 'pv_shift', 'All');
  addFilterCell(ws, 'H3', 'G3', 'Model', 'pv_model', 'All');
  ws.getRow(3).height = 24;

  // --- Note / timestamp bar (row 4) ---
  ws.mergeCells(4, 1, 4, SUMMARY_COLS);
  setFill(ws, 4, 1, 4, SUMMARY_COLS, SLATE_MID);
  const sub = ws.getCell(4, 1);
  sub.value = `ตัวกรองเริ่มต้น: ${filterText}   ·   เลือก Month / Day / Shift / Model ในช่องสีเหลืองด้านบนเพื่อดูเฉพาะข้อมูล ตัวเลขทั้งหมดเป็นสูตรจริง (SUMIFS/COUNTIFS) · สร้างเมื่อ ${new Date().toLocaleString('th-TH')}`;
  sub.font = { name: 'Calibri', size: 9, color: { argb: SUBTEXT } };
  sub.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  ws.getRow(4).height = 18;
  ws.getRow(5).height = 8;

  // --- Formula references to "ข้อมูล Lot" ---
  const lastRow = Math.max(base.length + 1, 2);
  const LOTS = "'ข้อมูล Lot'";
  const ref = (col, r) => `${LOTS}!$${col}$${r}`;
  const range = (col) => `${LOTS}!$${col}$2:$${col}$${lastRow}`;
  const MATCH_COL = 'AB';
  const matchRange = range(MATCH_COL);
  const FLT_M = "'สรุป KPI'!$B$3";
  const FLT_D = "'สรุป KPI'!$D$3";
  const FLT_S = "'สรุป KPI'!$F$3";
  const FLT_MOD = "'สรุป KPI'!$H$3";
  const A = LOTS;
  const R_IN = range('N');   // Panel-In
  const R_OUT = range('P');  // Panel-Out
  const R_NG = range('O');   // Panel-NG
  const R_SH = range('S');   // Sheet-Out
  const R_COST = range('V'); // CostM2-Out
  const R_DATE = range('B');
  const R_MONTH = range('C');
  const R_DAY = range('D');
  const R_MODEL = range('H');
  const R_SHIFT = range('J');

  // --- KPI cards (2 rows x 4 cards), values are live formulas ---
  const yieldTone = sum.panelYield >= 99 ? 'green' : (sum.panelYield >= 95 ? 'amber' : 'red');
  const ngTone = sum.ngRate === 0 ? 'green' : (sum.ngRate > 2 ? 'red' : 'amber');
  const sumBy = (col) => `SUMIFS(${col},${matchRange},1)`;
  const cards = [
    {
      label: 'TOTAL LOTS', value: sum.totalLots, numFmt: '#,##0', foot: 'จำนวนล็อตการผลิต (COUNTIFS)',
      formula: `COUNTIFS(${matchRange},1)`, ...ACCENTS.blue,
    },
    {
      label: 'PANEL IN', value: sum.panelIn, numFmt: '#,##0', foot: 'แผง واردกระบวนการ (SUMIFS)',
      formula: sumBy(R_IN), ...ACCENTS.slate,
    },
    {
      label: 'PANEL OUT', value: sum.panelOut, numFmt: '#,##0', foot: 'แผงผ่านกระบวนการ (SUMIFS)',
      formula: sumBy(R_OUT), ...ACCENTS.green,
    },
    {
      label: 'PANEL NG', value: sum.panelNG, numFmt: '#,##0', foot: 'แผงเสีย (SUMIFS)',
      formula: sumBy(R_NG), ...ACCENTS.red,
    },
    {
      label: 'YIELD %', value: pct(sum.panelYield), numFmt: '0.00"%"', foot: 'Panel Out ÷ Panel In (อ้างการ์ดด้านบน)',
      formula: 'IF(C7>0,E7/C7*100,0)',
      valueColor: ACCENTS[yieldTone].valueColor, accent: ACCENTS[yieldTone].accent, tint: ACCENTS[yieldTone].tint,
    },
    {
      label: 'NG RATE %', value: pct(sum.ngRate), numFmt: '0.00"%"', foot: 'Panel NG ÷ Panel In (อ้างการ์ดด้านบน)',
      formula: 'IF(C7>0,G7/C7*100,0)',
      valueColor: ACCENTS[ngTone].valueColor, accent: ACCENTS[ngTone].accent, tint: ACCENTS[ngTone].tint,
    },
    {
      label: 'COST M2 OUT (m²)', value: pct(sum.costM2Out), numFmt: '#,##0.00', foot: 'ต้นทุนรวมต่อตารางเมตร (SUMIFS)',
      formula: sumBy(R_COST), ...ACCENTS.violet,
    },
    {
      label: 'SHEET OUT', value: sum.sheetOut, numFmt: '#,##0', foot: 'จำนวน Sheet ผ่านกระบวนการ (SUMIFS)',
      formula: sumBy(R_SH), ...ACCENTS.teal,
    },
  ];
  const cardRow = (row, items) => {
    [17, 29, 16].forEach((h, i) => { ws.getRow(row + i).height = h; });
    items.forEach((card, i) => kpiCard(ws, row, 1 + i * 2, card));
  };
  cardRow(6, cards.slice(0, 4));   // labels row 6, values row 7
  ws.getRow(9).height = 8;
  cardRow(10, cards.slice(4, 8)); // labels row 10, values row 11
  ws.getRow(13).height = 10;

  // --- Data sections ---
  let row = 14;

  const byDateMap = new Map(analytics.byDate.map((d) => [d.key, d]));
  const byShiftMap = new Map(analytics.byShift.map((d) => [d.key, d]));
  const byModelMap = new Map(analytics.byModel.map((d) => [d.key, d]));

  // By Date (all dates in the dataset; values filter by the dropdowns)
  sectionBar(ws, row++, 'สรุปตามวันที่ (By Date)');
  const byDateHead = row;
  const byDateFirst = row + 1;
  const byDateData = dates.map((date, i) => {
    const r = byDateFirst + i;
    const d = byDateMap.get(date) || { panelIn: 0, panelOut: 0, panelNG: 0, yieldPct: 0, costM2Out: 0, sheetOut: 0 };
    return [
      date,
      { formula: `SUMIFS(${R_IN},${R_DATE},$A${r},${matchRange},1)`, result: d.panelIn },
      { formula: `SUMIFS(${R_OUT},${R_DATE},$A${r},${matchRange},1)`, result: d.panelOut },
      { formula: `SUMIFS(${R_NG},${R_DATE},$A${r},${matchRange},1)`, result: d.panelNG },
      { formula: `IF(B${r}>0,C${r}/B${r}*100,0)`, result: pct(d.yieldPct) },
      { formula: `SUMIFS(${R_COST},${R_DATE},$A${r},${matchRange},1)`, result: pct(d.costM2Out) },
      { formula: `SUMIFS(${R_SH},${R_DATE},$A${r},${matchRange},1)`, result: d.sheetOut },
    ];
  });
  row = writeTable(ws, row, ['Date', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %', 'CostM2-Out', 'Sheet-Out'], byDateData,
    { formats: [null, '#,##0', '#,##0', '#,##0', '0.00', '#,##0.00', '#,##0'] });
  const byDateLast = row;

  row += 2;

  // ---------- Top 10 Models (dynamic ranking with LARGE / INDEX / MATCH) ----------
  sectionBar(ws, row++, 'Top 10 Models by Panel Out');
  const topHead = row;
  const topFirst = row + 1;
  const topCount = Math.min(10, baseModels.length);
  const scoreRange = listRange(7, baseModels.length + 1);
  const modelNameRange = listRange(6, baseModels.length + 1);
  // cached ranking mirrors the formula: score = filtered Panel-Out * 1000 - row in _lists
  const ranked = baseModels.map((m, i) => {
    const d = byModelMap.get(m) || { panelOut: 0, panelNG: 0 };
    return { key: m, panelOut: d.panelOut, panelNG: d.panelNG, score: d.panelOut * 1000 - (i + 2) };
  }).sort((a, b) => b.score - a.score).slice(0, topCount);
  const topModels = ranked;
  const topData = ranked.map((d, i) => {
    const r = topFirst + i;
    return [
      { formula: `INDEX(${modelNameRange},MATCH(LARGE(${scoreRange},${i + 1}),${scoreRange},0))`, result: d.key },
      { formula: `SUMIFS(${R_OUT},${R_MODEL},$A${r},${matchRange},1)`, result: d.panelOut },
      { formula: `SUMIFS(${R_NG},${R_MODEL},$A${r},${matchRange},1)`, result: d.panelNG },
    ];
  });
  row = writeTable(ws, row, ['Model', 'Panel-Out', 'Panel-NG'], topData, { formats: [null, '#,##0', '#,##0'] });
  const topLast = row;

  row += 2;

  // By Shift (all shifts in the dataset)
  sectionBar(ws, row++, 'สรุปตามกะ (Shift)');
  const shiftData = shifts.map((sh, i) => {
    const r = row + 1 + i;
    const d = byShiftMap.get(sh) || { totalLots: 0, panelIn: 0, panelOut: 0, panelNG: 0, yieldPct: 0, costM2Out: 0, sheetOut: 0 };
    return [
      sh,
      { formula: `COUNTIFS(${R_SHIFT},$A${r},${matchRange},1)`, result: d.totalLots },
      { formula: `SUMIFS(${R_IN},${R_SHIFT},$A${r},${matchRange},1)`, result: d.panelIn },
      { formula: `SUMIFS(${R_OUT},${R_SHIFT},$A${r},${matchRange},1)`, result: d.panelOut },
      { formula: `SUMIFS(${R_NG},${R_SHIFT},$A${r},${matchRange},1)`, result: d.panelNG },
      { formula: `IF(C${r}>0,D${r}/C${r}*100,0)`, result: pct(d.yieldPct) },
      { formula: `SUMIFS(${R_COST},${R_SHIFT},$A${r},${matchRange},1)`, result: pct(d.costM2Out) },
      { formula: `SUMIFS(${R_SH},${R_SHIFT},$A${r},${matchRange},1)`, result: d.sheetOut },
    ];
  });
  row = writeTable(ws, row, ['Shift', 'Lots', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %', 'CostM2-Out', 'Sheet-Out'], shiftData,
    { formats: [null, '#,##0', '#,##0', '#,##0', '#,##0', '0.00', '#,##0.00', '#,##0'] });

  row += 2;

  // By Model (every model in the dataset; Model and Part No pull from _lists by formula)
  sectionBar(ws, row++, 'สรุปตาม Model');
  const partNoRange = listRange(8, baseModels.length + 1);
  const modelData = baseModels.map((m, i) => {
    const r = row + 1 + i;
    const d = byModelMap.get(m) || { totalLots: 0, panelIn: 0, panelOut: 0, panelNG: 0, yieldPct: 0, costM2Out: 0 };
    const meta = modelMetaAll.get(m) || {};
    return [
      { formula: `INDEX(${modelNameRange},${i + 1})`, result: m },
      { formula: `INDEX(${partNoRange},${i + 1})`, result: meta.partNo || '' },
      { formula: `COUNTIFS(${R_MODEL},$A${r},${matchRange},1)`, result: d.totalLots },
      { formula: `SUMIFS(${R_IN},${R_MODEL},$A${r},${matchRange},1)`, result: d.panelIn },
      { formula: `SUMIFS(${R_OUT},${R_MODEL},$A${r},${matchRange},1)`, result: d.panelOut },
      { formula: `SUMIFS(${R_NG},${R_MODEL},$A${r},${matchRange},1)`, result: d.panelNG },
      { formula: `IF(D${r}>0,E${r}/D${r}*100,0)`, result: pct(d.yieldPct) },
      { formula: `SUMIFS(${R_COST},${R_MODEL},$A${r},${matchRange},1)`, result: pct(d.costM2Out) },
    ];
  });
  row = writeTable(ws, row, ['Model', 'Part No', 'Lots', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %', 'CostM2-Out'], modelData,
    { textCols: [1], formats: [null, null, '#,##0', '#,##0', '#,##0', '#,##0', '0.00', '#,##0.00'] });

  if (analytics.ngPareto.length) {
    row += 2;
    sectionBar(ws, row++, 'สาเหตุ NG (NG Causes)');
    const ngData = analytics.ngPareto.map((n) => [n.code, n.qty]);
    row = writeTable(ws, row, ['สาเหตุ NG', 'จำนวน'], ngData, { formats: [null, '#,##0'] });
  }

  // --- Charts on the right side (columns J..T) ---
  const colLetter = (i) => String.fromCharCode(65 + i);
  const absRef = (r, c) => `'สรุป KPI'!$${colLetter(c)}$${r}`;
  const rangeRef = (r1, c1, r2, c2) => `'สรุป KPI'!$${colLetter(c1)}$${r1}:$${colLetter(c2)}$${r2}`;
  const charts = [];
  const chartToLast = Math.max(byDateLast, byDateFirst);
  if (dates.length) {
    charts.push({
      title: 'Panel In / Out / NG by Date',
      barDir: 'col',
      anchor: { from: { col: 9, row: 5 }, to: { col: 19, row: 27 } },
      categories: { ref: rangeRef(byDateFirst, 0, chartToLast, 0), values: dates },
      series: [
        { name: 'Panel-In', nameRef: absRef(byDateHead, 1), ref: rangeRef(byDateFirst, 1, chartToLast, 1), values: byDateData.map((d) => d[1].result), color: '38BDF8' },
        { name: 'Panel-Out', nameRef: absRef(byDateHead, 2), ref: rangeRef(byDateFirst, 2, chartToLast, 2), values: byDateData.map((d) => d[2].result), color: '34D399' },
        { name: 'Panel-NG', nameRef: absRef(byDateHead, 3), ref: rangeRef(byDateFirst, 3, chartToLast, 3), values: byDateData.map((d) => d[3].result), color: 'F87171' },
      ],
    });
  }
  if (topModels.length) {
    charts.push({
      title: 'Top 10 Models by Panel Out',
      barDir: 'bar',
      anchor: { from: { col: 9, row: 28 }, to: { col: 19, row: 50 } },
      categories: { ref: rangeRef(topFirst, 0, topLast, 0), values: topModels.map((d) => d.key) },
      series: [
        { name: 'Panel-Out', nameRef: absRef(topHead, 1), ref: rangeRef(topFirst, 1, topLast, 1), values: ranked.map((d) => d.panelOut), color: '38BDF8' },
        { name: 'Panel-NG', nameRef: absRef(topHead, 2), ref: rangeRef(topFirst, 2, topLast, 2), values: ranked.map((d) => d.panelNG), color: 'F87171' },
      ],
    });
  }

  // =====================================================================
  // Sheet 2: ข้อมูล Lot
  // =====================================================================
  const wsLots = wb.addWorksheet('ข้อมูล Lot', { views: [{ state: 'frozen', ySplit: 1 }] });
  const headers = ['Process', 'Date', 'Month', 'Day', 'Lot No', 'Class', 'Layer', 'Model', 'Part No', 'Shift',
    'Start', 'End', 'Time (Min)', 'Panel-In', 'Panel-NG', 'Panel-Out', 'Sheet-In', 'Sheet-NG', 'Sheet-Out',
    'CostM2-In', 'CostM2-NG', 'CostM2-Out', 'NG Detail', 'Tool1', 'Wait (Hour)', 'Pass1', 'Yield %', 'Filter Match'];
  const widths = [30, 11, 7, 6, 13, 7, 7, 14, 28, 8, 7, 7, 10, 10, 10, 10, 10, 10, 10, 11, 11, 11, 14, 8, 10, 10, 9, 12];
  const numFmtByCol = {
    3: '#,##0', 4: '#,##0', 6: '#,##0', 7: '#,##0',
    13: '#,##0', 14: '#,##0', 15: '#,##0', 16: '#,##0', 17: '#,##0', 18: '#,##0', 19: '#,##0',
    20: '0.000000', 21: '0.000000', 22: '0.000000',
    25: '0.00', 26: '#,##0', 27: '0.00', 28: '0',
  };

  headers.forEach((h, i) => {
    const cell = wsLots.getCell(1, i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: WHITE } };
    cell.fill = solid(NAVY);
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = { top: thinSide(), bottom: { style: 'medium', color: { argb: SLATE_DARK } }, left: thinSide(), right: thinSide() };
    wsLots.getColumn(i + 1).width = widths[i];
  });
  wsLots.getRow(1).height = 22;

  const includedKeys = new Set(rows.map((r) => r.key));
  base.forEach((r, ri) => {
    const rr = ri + 2;
    const vals = [
      r.process, r.date, r.month, r.day, r.lotNo, r.cls, r.layer, r.model, r.partNo, r.shift,
      r.start, r.end, r.time, r.panelIn, r.panelNG, r.panelOut, r.sheetIn, r.sheetNG, r.sheetOut,
      Number(r.costM2In.toFixed(6)), Number(r.costM2NG.toFixed(6)), Number(r.costM2Out.toFixed(6)),
      r.ngDetail, r.tool1, r.waitHour, r.pass1,
      null, // Yield % formula
      null, // Filter Match formula
    ];
    vals.forEach((v, i) => {
      const cell = wsLots.getCell(rr, i + 1);
      if (i === 26) {
        const result = r.panelIn > 0 ? pct((r.panelOut / r.panelIn) * 100) : 0;
        cell.value = { formula: `IF(N${rr}>0,P${rr}/N${rr}*100,0)`, result };
      } else if (i === 27) {
        cell.value = {
          formula: `IF(AND(OR(${FLT_M}="All",C${rr}&""=${FLT_M}&""),OR(${FLT_D}="All",D${rr}&""=${FLT_D}&""),OR(${FLT_S}="All",J${rr}&""=${FLT_S}&""),OR(${FLT_MOD}="All",H${rr}&""=${FLT_MOD}&"")),1,0)`,
          result: includedKeys.has(r.key) ? 1 : 0,
        };
      } else {
        cell.value = v === undefined ? null : v;
      }
      const numeric = !!numFmtByCol[i + 1];
      cell.font = { name: 'Calibri', size: 10, bold: i === 4, color: { argb: NAVY } };
      cell.alignment = { horizontal: numeric ? 'right' : 'left', vertical: 'middle' };
      if (numeric) cell.numFmt = numFmtByCol[i + 1];
      if (ri % 2 === 1) cell.fill = solid(ROW_ALT);
      cell.border = { top: thinSide(), bottom: thinSide(), left: thinSide(), right: thinSide() };
    });
  });
  wsLots.getColumn(28).hidden = true; // helper column "Filter Match"
  if (base.length) {
    wsLots.autoFilter = { from: { row: 1, column: 1 }, to: { row: base.length + 1, column: headers.length } };
  }

  // ---------- Hidden _lists: ranking score formulas ----------
  baseModels.forEach((m, i) => {
    const r = i + 2;
    const d = byModelMap.get(m) || { panelOut: 0 };
    wsLists.getCell(r, 7).value = {
      formula: `SUMIFS(${R_OUT},${R_MODEL},F${r},${matchRange},1)*1000-ROW()`,
      result: d.panelOut * 1000 - r,
    };
  });

  // =====================================================================
  // Write workbook and inject native charts on the summary sheet
  // =====================================================================
  let buf = Buffer.from(await wb.xlsx.writeBuffer());
  buf = await addDynamicNames(buf);
  if (charts.length) {
    try {
      buf = await injectCharts(buf, { sheetPath: 'xl/worksheets/sheet1.xml', charts });
    } catch (e) {
      console.error('Chart injection failed:', e);
    }
  }

  // Inject a VBA project + an "ImportData" macro and a button on the summary sheet.
  try {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-'));
    const inPath = path.join(tmpDir, 'report.xlsx');
    const outPath = path.join(tmpDir, 'report.xlsm');
    fs.writeFileSync(inPath, buf);
    const script = path.join(__dirname, '..', 'scripts', 'add_macro.py');
    execFileSync('python3', [script, inPath, outPath], { stdio: 'pipe' });
    buf = fs.readFileSync(outPath);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch (e) {
    console.error('Macro injection failed, returning xlsx without macro:', e && e.message);
  }
  return buf;
}

module.exports = { buildReport };
