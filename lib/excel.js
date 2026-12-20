'use strict';

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const NG_CODES = Array.from({ length: 24 }, (_, i) => `NG${i + 1}`);

// ---------- Header aliasing (auto-detect columns even if order/names differ) ----------
function normHeader(v) {
  return String(v ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9\u0e00-\u0e7f]/g, '');
}

const ALIAS_GROUPS = {
  'Date': ['date', 'วันที่', 'date value', 'transaction date', 'transactiondate', 'doc date', 'document date'],
  'Date_Text': ['date_text', 'datetext', 'date text'],
  'Month': ['month', 'เดือน'],
  'Day': ['day', 'วัน'],
  'Lot No': ['lot no', 'lotno', 'lot_no', 'lot number', 'lot', 'lotno.'],
  'Process': ['process', 'กระบวนการ', 'proc'],
  'Shift': ['shift', 'กะ', 'shift code', 'shiftcode', 'shift no', 'shiftno'],
  'Model': ['model', 'โมเดล', 'model name', 'modelname', 'model no', 'modelno', 'product model'],
  'Part No': ['part no', 'partno', 'part_no', 'part', 'part number', 'partno.'],
  'Class': ['class', 'cls', 'class no'],
  'Layer': ['layer'],
  'Start': ['start', 'start time', 'time start', 'เวลาเริ่ม'],
  'End': ['end', 'end time', 'time end', 'เวลาสิ้นสุด'],
  'Time': ['time', 'total time', 'เวลา'],
  'Panel-In': ['panel-in', 'panel in', 'panelin', 'panel_in', 'panelin.'],
  'Panel-NG': ['panel-ng', 'panel ng', 'panelng', 'panel_ng'],
  'Panel-Out': ['panel-out', 'panel out', 'panelout', 'panel_out'],
  'Sheet-In': ['sheet-in', 'sheet in', 'sheetin', 'sheet_in'],
  'Sheet-NG': ['sheet-ng', 'sheet ng', 'sheetng', 'sheet_ng'],
  'Sheet-Out': ['sheet-out', 'sheet out', 'sheetout', 'sheet_out'],
  'CostM2-In': ['costm2-in', 'costm2 in', 'costm2in', 'cost m2 in', 'cost m2-in', 'costm2_in'],
  'CostM2-NG': ['costm2-ng', 'costm2 ng', 'costm2ng', 'cost m2 ng', 'cost m2-ng'],
  'CostM2-Out': ['costm2-out', 'costm2 out', 'costm2out', 'cost m2 out', 'cost m2-out'],
  'Special': ['special', 'spec'],
  'Tool1': ['tool1', 'tool 1', 'tool_1'],
  'Tool2': ['tool2', 'tool 2', 'tool_2'],
  'Wait(Hour)': ['wait(hour)', 'wait hour', 'waithour', 'wait (hour)', 'wait_hour', 'wait'],
  'Pass1': ['pass1', 'pass 1', 'pass_1'],
  'Pass2': ['pass2', 'pass 2', 'pass_2'],
  'Person': ['person', 'operator', 'worker', 'people'],
  'Copper': ['copper'],
  'Core1': ['core1', 'core 1', 'core_1'],
  'Core2': ['core2', 'core 2', 'core_2'],
  'Core3': ['core3', 'core 3', 'core_3'],
  'Board1': ['board1', 'board 1', 'board_1'],
  'Board2': ['board2', 'board 2', 'board_2'],
  'Panel1': ['panel1', 'panel 1', 'panel_1'],
  'Panel2': ['panel2', 'panel 2', 'panel_2'],
  'Sheet1': ['sheet1', 'sheet 1', 'sheet_1'],
  'Sheet2': ['sheet2', 'sheet 2', 'sheet_2'],
  'Board/Panel': ['board/panel', 'board per panel', 'boardpanel', 'board_panel'],
  'Panel/Sheet': ['panel/sheet', 'panel per sheet', 'panelsheet', 'panel_sheet'],
  'Sheet/Pcs': ['sheet/pcs', 'sheet pcs', 'sheet per pcs', 'sheetl/pcs', 'sheetl pcs', 'sheet per pc'],
};

const HEADER_ALIAS = {};
function registerAlias(canonical, variants) {
  const set = new Set([canonical, ...variants]);
  for (const v of set) {
    HEADER_ALIAS[normHeader(v)] = canonical;
  }
}
for (const [canonical, variants] of Object.entries(ALIAS_GROUPS)) {
  registerAlias(canonical, variants);
}
for (let i = 1; i <= 24; i++) {
  registerAlias(`NG${i}`, [`ng${i}`, `ng ${i}`, `ng_${i}`, `ng${i}.`]);
}

function pick(obj, names) {
  for (const n of names) {
    if (obj[n] !== undefined && obj[n] !== null && obj[n] !== '') return obj[n];
  }
  // fallback: match by normalized header name
  const targets = new Set(names.map(normHeader));
  for (const k of Object.keys(obj || {})) {
    if (targets.has(normHeader(k)) && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k];
    }
  }
  return null;
}

function toNum(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const s = String(v).replace(/,/g, '').trim();
  if (!s || s === '#Name?' || s.startsWith('#')) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function toISODate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v);
    if (p) return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  }
  const s = String(v).trim();
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  const d = new Date(s);
  if (!isNaN(d)) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return null;
}

// Excel time cell -> "HH:MM"
function toClock(v) {
  if (v === null || v === undefined || v === '') return '';
  let frac = null;
  if (v instanceof Date && !isNaN(v)) {
    return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  }
  if (typeof v === 'number') {
    frac = v - Math.floor(v);
  } else {
    const s = String(v).trim();
    const m = s.match(/(\d{1,2}):(\d{2})/);
    if (m) return `${pad(+m[1])}:${m[2]}`;
    const n = Number(s);
    if (Number.isFinite(n)) frac = n - Math.floor(n);
  }
  if (frac === null) return '';
  let mins = Math.round(frac * 24 * 60) % (24 * 60);
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

function readSheetRows(filePath) {
  const wb = XLSX.readFile(filePath, { cellDates: true, cellNF: false, cellText: false });
  // Choose the sheet with the most recognized headers (prefer "data"/"product" on ties)
  let best = null;
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true, blankrows: false });
    let score = 0;
    for (const r of aoa) {
      if (!Array.isArray(r)) continue;
      for (const c of r) {
        if (HEADER_ALIAS[normHeader(c)]) score++;
      }
    }
    const pref = /^data$/i.test(name) ? 100000 : (/product/i.test(name) ? 1000 : 0);
    const total = score + pref;
    if (!best || total > best.total) best = { name, ws, aoa, total, score };
  }
  if (!best) return { sheetName: wb.SheetNames[0] || '', header: [], rows: [] };
  const sheetName = best.name;
  const aoa = best.aoa;
  if (!aoa.length) return { sheetName, header: [], rows: [] };

  // Find the header row = row with most recognized headers
  let headerIdx = 0;
  let bestRowScore = 0;
  aoa.forEach((r, i) => {
    if (!Array.isArray(r)) return;
    const sc = r.reduce((a, c) => a + (HEADER_ALIAS[normHeader(c)] ? 1 : 0), 0);
    if (sc > bestRowScore) {
      bestRowScore = sc;
      headerIdx = i;
    }
  });
  if (bestRowScore < 2) headerIdx = 0;

  const header = aoa[headerIdx].map((c) => {
    const raw = c === null || c === undefined ? '' : String(c).trim();
    return HEADER_ALIAS[normHeader(raw)] || raw;
  });

  const rows = [];
  for (let i = headerIdx + 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!Array.isArray(r)) continue;
    const obj = {};
    header.forEach((h, j) => { if (h) obj[h] = r[j] === undefined ? null : r[j]; });
    if (!obj['Lot No'] && !obj['Model'] && !obj['Process']) continue;
    rows.push(obj);
  }
  return { sheetName, header, rows };
}

function normalizeRow(obj, origin) {
  const iso = toISODate(pick(obj, ['Date', 'Date_Text', 'วันที่']));
  const dateText = iso || toISODate(pick(obj, ['Date_Text'])) || '';
  const dateObj = dateText ? new Date(dateText + 'T00:00:00') : null;
  const month = dateObj ? dateObj.getMonth() + 1 : toNum(pick(obj, ['Month']));
  const day = dateObj ? dateObj.getDate() : toNum(pick(obj, ['Day']));
  const ng = {};
  NG_CODES.forEach((c) => {
    const v = toNum(obj[c]);
    if (v) ng[c] = v;
  });
  const process = String(pick(obj, ['Process']) ?? '').trim();
  const lotNo = String(pick(obj, ['Lot No', 'Lot']) ?? '').trim();
  const shift = String(pick(obj, ['Shift']) ?? '').trim();
  const model = String(pick(obj, ['Model']) ?? '').trim();
  const partNo = String(pick(obj, ['Part No']) ?? '').trim();
  const start = toClock(pick(obj, ['Start']));
  const end = toClock(pick(obj, ['End']));
  const panelIn = toNum(pick(obj, ['Panel-In']));
  const panelNG = toNum(pick(obj, ['Panel-NG']));
  const panelOut = toNum(pick(obj, ['Panel-Out']));
  const sheetIn = toNum(pick(obj, ['Sheet-In']));
  const sheetNG = toNum(pick(obj, ['Sheet-NG']));
  const sheetOut = toNum(pick(obj, ['Sheet-Out']));
  const costM2In = toNum(pick(obj, ['CostM2-In']));
  const costM2NG = toNum(pick(obj, ['CostM2-NG']));
  const costM2Out = toNum(pick(obj, ['CostM2-Out']));
  const cls = toNum(pick(obj, ['Class']));
  const layer = toNum(pick(obj, ['Layer']));
  const raw = (v) => {
    const s = v === null || v === undefined ? '' : String(v).trim();
    return s.startsWith('#') ? '' : s;
  };
  return {
    key: [iso, process, lotNo, shift, start, model, partNo, panelIn].join('|'),
    source: origin,
    process,
    date: dateText,
    month,
    day,
    lotNo,
    cls,
    layer,
    model,
    partNo,
    shift,
    start,
    end,
    time: toNum(pick(obj, ['Time'])) || timeDiff(start, end),
    panelIn,
    panelNG,
    panelOut,
    sheetIn,
    sheetNG,
    sheetOut,
    costM2In,
    costM2NG,
    costM2Out,
    ng,
    ngDetail: Object.keys(ng).map((c) => `${c}:${ng[c]}`).join(' '),
    special: raw(pick(obj, ['Special'])),
    tool1: raw(pick(obj, ['Tool1'])),
    tool2: raw(pick(obj, ['Tool2'])),
    waitHour: toNum(pick(obj, ['Wait(Hour)'])),
    pass1: toNum(pick(obj, ['Pass1'])),
    pass2: toNum(pick(obj, ['Pass2'])),
    person: raw(pick(obj, ['Person'])),
    copper: raw(pick(obj, ['Copper'])),
    core1: toNum(pick(obj, ['Core1'])),
    core2: toNum(pick(obj, ['Core2'])),
    core3: toNum(pick(obj, ['Core3'])),
    board1: toNum(pick(obj, ['Board1'])),
    board2: toNum(pick(obj, ['Board2'])),
    panel1: toNum(pick(obj, ['Panel1'])),
    panel2: toNum(pick(obj, ['Panel2'])),
    sheet1: toNum(pick(obj, ['Sheet1'])),
    sheet2: toNum(pick(obj, ['Sheet2'])),
    boardPerPanel: toNum(pick(obj, ['Board/Panel'])),
    panelPerSheet: toNum(pick(obj, ['Panel/Sheet'])),
    sheetPerPcs: toNum(pick(obj, ['Sheetl/Pcs', 'Sheet/Pcs'])),
  };
}

function timeDiff(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  let d = (eh * 60 + em) - (sh * 60 + sm);
  if (d < 0) d += 24 * 60;
  return d;
}

function parseWorkbook(filePath) {
  const { sheetName, header, rows } = readSheetRows(filePath);
  if (!header.length) throw new Error('ไม่พบหัวตารางในไฟล์');
  const origin = path.basename(filePath);
  return rows.map((o) => normalizeRow(o, origin));
}

function parseBuffer(buffer, filename) {
  const tmp = path.join(require('os').tmpdir(), `upload-${Date.now()}-${Math.random().toString(36).slice(2)}-${path.basename(filename)}`);
  fs.writeFileSync(tmp, buffer);
  try {
    return parseWorkbook(tmp);
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ }
  }
}

module.exports = { parseWorkbook, parseBuffer, NG_CODES };
