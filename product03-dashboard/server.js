'use strict';

try { process.loadEnvFile(); } catch (_) { /* no .env file */ }

const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { parseWorkbook } = require('./lib/excel');
const { buildReport } = require('./lib/export-report');
const reportStore = require('./lib/report-store');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const EXCEL_EXT = ['.xlsx', '.xls'];

fs.mkdirSync(DATA_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!EXCEL_EXT.includes(ext)) {
      return cb(new Error('รับเฉพาะไฟล์ .xlsx หรือ .xls เท่านั้น'));
    }
    cb(null, true);
  },
});

let dataset = { rows: [], files: [], loadedAt: null, error: null };

function loadData() {
  const files = fs.existsSync(DATA_DIR)
    ? fs.readdirSync(DATA_DIR).filter((f) => EXCEL_EXT.includes(path.extname(f).toLowerCase()))
    : [];
  const seen = new Set();
  const rows = [];
  const errors = [];
  const usedFiles = [];
  for (const f of files) {
    try {
      const parsed = parseWorkbook(path.join(DATA_DIR, f));
      for (const r of parsed) {
        if (seen.has(r.key)) continue;
        seen.add(r.key);
        rows.push(r);
      }
      usedFiles.push({ name: f, rows: parsed.length });
    } catch (e) {
      errors.push(`${f}: ${e.message}`);
    }
  }
  const shiftRank = (s) => (s === 'Day' ? 0 : (s === 'Night' ? 1 : 2));
  rows.sort((a, b) =>
    a.date.localeCompare(b.date) ||
    shiftRank(a.shift) - shiftRank(b.shift) ||
    a.start.localeCompare(b.start) ||
    a.lotNo.localeCompare(b.lotNo));
  dataset = {
    rows,
    files: usedFiles,
    loadedAt: new Date().toISOString(),
    error: errors.length ? errors.join('; ') : null,
  };
  dataSignature = computeSignature();
  return dataset;
}

function computeSignature() {
  if (!fs.existsSync(DATA_DIR)) return '';
  return fs.readdirSync(DATA_DIR)
    .filter((f) => EXCEL_EXT.includes(path.extname(f).toLowerCase()))
    .sort()
    .map((f) => {
      try {
        const st = fs.statSync(path.join(DATA_DIR, f));
        return `${f}:${st.size}:${st.mtimeMs}`;
      } catch (_) {
        return f;
      }
    })
    .join('|');
}

let dataSignature = '';
const sseClients = new Set();

function broadcastUpdate(reason) {
  const payload = JSON.stringify({ reason, loadedAt: dataset.loadedAt, totalRows: dataset.rows.length });
  for (const client of sseClients) {
    try { client.write(`event: update\ndata: ${payload}\n\n`); } catch (_) { /* ignore */ }
  }
}

function startDataWatcher() {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    const sig = computeSignature();
    if (sig === dataSignature) return;
    busy = true;
    try {
      loadData();
      broadcastUpdate('files-changed');
    } catch (e) {
      console.error('Data reload failed:', e);
    } finally {
      busy = false;
    }
  }, 3000);
  if (timer.unref) timer.unref();
}

function uniqueSorted(values, cmp) {
  return Array.from(new Set(values.filter((v) => v !== '' && v !== null && v !== undefined))).sort(cmp);
}

function buildOptions(rows) {
  return {
    months: uniqueSorted(rows.map((r) => r.month), (a, b) => a - b),
    days: uniqueSorted(rows.map((r) => r.day), (a, b) => a - b),
    dates: uniqueSorted(rows.map((r) => r.date)),
    shifts: uniqueSorted(rows.map((r) => r.shift), (a, b) => {
      const order = { Day: 0, Night: 1 };
      return (order[a] ?? 9) - (order[b] ?? 9) || a.localeCompare(b);
    }),
    models: uniqueSorted(rows.map((r) => r.model)),
    processes: uniqueSorted(rows.map((r) => r.process)),
  };
}

const norm = (v) => String(v ?? '').trim().toLowerCase();

function applyFilters(rows, q) {
  return rows.filter((r) => {
    if (q.month && q.month !== 'All' && String(r.month) !== String(q.month)) return false;
    if (q.day && q.day !== 'All' && String(r.day) !== String(q.day)) return false;
    if (q.shift && q.shift !== 'All' && r.shift !== q.shift) return false;
    if (q.model && q.model !== 'All' && r.model !== q.model) return false;
    if (q.search && !norm([
      r.lotNo, r.model, r.partNo, r.process, r.shift, r.date, r.ngDetail, r.tool1,
    ].join(' ')).includes(norm(q.search))) return false;
    return true;
  });
}

function summarize(rows) {
  const s = {
    totalLots: rows.length,
    panelIn: 0, panelNG: 0, panelOut: 0,
    sheetIn: 0, sheetNG: 0, sheetOut: 0,
    costM2In: 0, costM2NG: 0, costM2Out: 0,
    totalTime: 0, totalWait: 0,
  };
  for (const r of rows) {
    s.panelIn += r.panelIn; s.panelNG += r.panelNG; s.panelOut += r.panelOut;
    s.sheetIn += r.sheetIn; s.sheetNG += r.sheetNG; s.sheetOut += r.sheetOut;
    s.costM2In += r.costM2In; s.costM2NG += r.costM2NG; s.costM2Out += r.costM2Out;
    s.totalTime += r.time; s.totalWait += r.waitHour;
  }
  s.panelYield = s.panelIn > 0 ? (s.panelOut / s.panelIn) * 100 : 0;
  s.ngRate = s.panelIn > 0 ? (s.panelNG / s.panelIn) * 100 : 0;
  s.sheetYield = s.sheetIn > 0 ? (s.sheetOut / s.sheetIn) * 100 : 0;
  return s;
}

function groupSum(rows, keyFn) {
  const map = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!map.has(k)) {
      map.set(k, { key: k, totalLots: 0, panelIn: 0, panelNG: 0, panelOut: 0, sheetIn: 0, sheetNG: 0, sheetOut: 0, costM2Out: 0, time: 0 });
    }
    const g = map.get(k);
    g.totalLots += 1;
    g.panelIn += r.panelIn; g.panelNG += r.panelNG; g.panelOut += r.panelOut;
    g.sheetIn += r.sheetIn; g.sheetNG += r.sheetNG; g.sheetOut += r.sheetOut;
    g.costM2Out += r.costM2Out;
    g.time += r.time;
  }
  return Array.from(map.values()).map((g) => ({
    ...g,
    yieldPct: g.panelIn > 0 ? (g.panelOut / g.panelIn) * 100 : 0,
    ngRate: g.panelIn > 0 ? (g.panelNG / g.panelIn) * 100 : 0,
  }));
}

function buildAnalytics(rows) {
  const byDate = groupSum(rows, (r) => r.date).sort((a, b) => a.key.localeCompare(b.key));
  const byShift = groupSum(rows, (r) => r.shift || '-');
  const shiftOrder = { Day: 0, Night: 1 };
  byShift.sort((a, b) => (shiftOrder[a.key] ?? 9) - (shiftOrder[b.key] ?? 9) || a.key.localeCompare(b.key));
  const byModel = groupSum(rows, (r) => r.model).sort((a, b) => b.panelOut - a.panelOut || a.key.localeCompare(b.key));
  const modelMeta = new Map();
  for (const r of rows) {
    if (!modelMeta.has(r.model)) modelMeta.set(r.model, { partNo: r.partNo, cls: r.cls, layer: r.layer });
  }
  for (const m of byModel) {
    const meta = modelMeta.get(m.key) || {};
    m.partNo = meta.partNo || '';
    m.cls = meta.cls || 0;
    m.layer = meta.layer || 0;
  }
  const byProcess = groupSum(rows, (r) => r.process).sort((a, b) => b.panelOut - a.panelOut);
  const ngCauses = {};
  for (const r of rows) {
    for (const [code, qty] of Object.entries(r.ng || {})) {
      ngCauses[code] = (ngCauses[code] || 0) + qty;
    }
  }
  const ngPareto = Object.entries(ngCauses)
    .map(([code, qty]) => ({ code, qty }))
    .sort((a, b) => b.qty - a.qty);
  return { byDate, byShift, byModel, byProcess, ngPareto };
}

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

app.get('/api/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, rows: dataset.rows.length, loadedAt: dataset.loadedAt });
});

// Server-sent events: the dashboard listens here and refreshes when the data changes
app.get('/api/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();
  res.write(`event: hello\ndata: ${JSON.stringify({ loadedAt: dataset.loadedAt, totalRows: dataset.rows.length })}\n\n`);
  sseClients.add(res);
  const ping = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (_) { /* ignore */ }
  }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    sseClients.delete(res);
  });
});

app.get('/api/data', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const all = dataset.rows;
  const filtered = applyFilters(all, req.query);
  res.json({
    meta: {
      files: dataset.files,
      loadedAt: dataset.loadedAt,
      error: dataset.error,
      totalRows: all.length,
      filteredRows: filtered.length,
    },
    options: buildOptions(all),
    summary: summarize(filtered),
    allSummary: summarize(all),
    analytics: buildAnalytics(filtered),
    rows: filtered,
  });
});

app.post('/api/upload', (req, res) => {
  upload.array('files', 200)(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    if (!req.files || !req.files.length) return res.status(400).json({ ok: false, error: 'ไม่พบไฟล์ที่อัปโหลด' });
    const tmpDir = path.join(require('os').tmpdir(), `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const items = [];
    try {
      // Validate every uploaded Excel file first (before touching data/)
      for (const f of req.files) {
        const ext = path.extname(f.originalname || '').toLowerCase();
        if (!EXCEL_EXT.includes(ext)) throw new Error(`รับเฉพาะไฟล์ .xlsx หรือ .xls เท่านั้น: ${f.originalname}`);
        const tmp = path.join(tmpDir, path.basename(f.originalname).replace(/[^\w.\-ก-๙]/g, '_') || `file${items.length}${ext}`);
        fs.writeFileSync(tmp, f.buffer);
        const parsed = parseWorkbook(tmp);
        if (!parsed.length) throw new Error(`ไม่พบข้อมูลในไฟล์: ${f.originalname}`);
        items.push({ file: f, tmp, rows: parsed.length });
      }
      // Replace all existing data files with the new upload set
      for (const f of fs.readdirSync(DATA_DIR)) {
        if (EXCEL_EXT.includes(path.extname(f).toLowerCase())) fs.unlinkSync(path.join(DATA_DIR, f));
      }
      const usedNames = new Set();
      for (const it of items) {
        let safeName = path.basename(it.file.originalname).replace(/[^\w.\-ก-๙]/g, '_');
        if (!safeName) safeName = `upload-${items.indexOf(it)}.xlsx`;
        if (usedNames.has(safeName)) {
          const ext = path.extname(safeName);
          const base = path.basename(safeName, ext);
          let i = 2;
          while (usedNames.has(`${base}_${i}${ext}`)) i++;
          safeName = `${base}_${i}${ext}`;
        }
        usedNames.add(safeName);
        fs.copyFileSync(it.tmp, path.join(DATA_DIR, safeName));
      }
      loadData();
      broadcastUpdate('upload');
      res.json({ ok: true, files: dataset.files, rows: dataset.rows.length, fileCount: items.length });
    } catch (e) {
      res.status(400).json({ ok: false, error: e.message || 'อ่านไฟล์ไม่สำเร็จ' });
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
    }
  });
});

async function buildReportFor(q) {
  const rows = applyFilters(dataset.rows, q);
  const sum = summarize(rows);
  const analytics = buildAnalytics(rows);
  const label = filterLabel(q);
  const buf = await buildReport({
    rows,
    allRows: dataset.rows,
    sum,
    analytics,
    filterText: label,
  });
  return { rows, sum, analytics, label, buf };
}

app.get('/api/export', async (req, res, next) => {
  try {
    const { buf } = await buildReportFor(req.query);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/vnd.ms-excel.sheet.macroEnabled.12');
    res.setHeader('Content-Disposition', `attachment; filename="product03-report-${stamp}.xlsm"`);
    res.setHeader('Content-Length', buf.length);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});

// ---------- Saved reports (KPI snapshot + Excel file kept in storage/) ----------
app.get('/api/saved', async (req, res, next) => {
  try {
    const reports = await reportStore.listReports();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, reports });
  } catch (e) {
    next(e);
  }
});

app.get('/api/saved/:id', async (req, res, next) => {
  try {
    const rec = await reportStore.getReport(req.params.id);
    if (!rec) return res.status(404).json({ ok: false, error: 'ไม่พบรายงานที่บันทึกไว้' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, report: rec });
  } catch (e) {
    next(e);
  }
});

app.post('/api/saved', async (req, res, next) => {
  try {
    const body = req.body || {};
    const q = {
      month: body.month || 'All',
      day: body.day || 'All',
      shift: body.shift || 'All',
      model: body.model || 'All',
      search: body.search || '',
    };
    const { rows, sum, analytics, label, buf } = await buildReportFor(q);
    if (!rows.length) {
      return res.status(400).json({ ok: false, error: 'ไม่พบข้อมูลตามตัวกรองที่เลือก จึงยังบันทึกไม่ได้' });
    }
    const meta = {
      files: dataset.files,
      loadedAt: dataset.loadedAt,
      totalRows: dataset.rows.length,
      filteredRows: rows.length,
    };
    const record = await reportStore.saveReport({
      name: body.name,
      filters: q,
      filterLabel: label,
      meta,
      summary: sum,
      analytics,
      buffer: buf,
    });
    const { analytics: _omit, ...light } = record;
    res.status(201).json({ ok: true, report: light });
  } catch (e) {
    next(e);
  }
});

app.get('/api/saved/:id/download', async (req, res, next) => {
  try {
    const rec = await reportStore.getReport(req.params.id);
    const file = reportStore.reportFilePath(req.params.id);
    if (!rec || !file || !fs.existsSync(file)) {
      return res.status(404).json({ ok: false, error: 'ไม่พบไฟล์รายงานที่บันทึกไว้' });
    }
    res.setHeader('Content-Type', 'application/vnd.ms-excel.sheet.macroEnabled.12');
    res.setHeader('Content-Disposition', `attachment; filename="${rec.file.name}"`);
    res.setHeader('Content-Length', fs.statSync(file).size);
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    next(e);
  }
});

app.delete('/api/saved/:id', async (req, res, next) => {
  try {
    const ok = await reportStore.deleteReport(req.params.id);
    if (!ok) return res.status(404).json({ ok: false, error: 'ไม่พบรายงานที่บันทึกไว้' });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

function filterLabel(q) {
  const parts = [];
  parts.push('Month: ' + (q.month && q.month !== 'All' ? q.month : 'All'));
  parts.push('Day: ' + (q.day && q.day !== 'All' ? q.day : 'All'));
  parts.push('Shift: ' + (q.shift && q.shift !== 'All' ? q.shift : 'All'));
  parts.push('Model: ' + (q.model && q.model !== 'All' ? q.model : 'All'));
  if (q.search) parts.push('ค้นหา: ' + q.search);
  return parts.join(' | ');
}

app.use((err, req, res, next) => {
  res.status(500).json({ ok: false, error: err.message || 'เกิดข้อผิดพลาดในเซิร์ฟเวอร์' });
});

loadData();

if (require.main === module) {
  startDataWatcher();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRODUCT03 dashboard running at http://localhost:${PORT}`);
    console.log(`Loaded ${dataset.rows.length} rows from: ${dataset.files.map((f) => f.name).join(', ') || '(none)'}`);
    if (dataset.error) console.warn('Load warnings:', dataset.error);
  });
}

module.exports = app;
