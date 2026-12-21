'use strict';

(function () {
  const PAGE_SIZE = 20;
  const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    filters: { month: 'All', day: 'All', shift: 'All', model: 'All', search: '' },
    page: 1,
    data: null,
    charts: {},
    searchTimer: null,
    saved: [],
    view: 'dashboard',
  };

  const COLORS = {
    accent: '#38bdf8',
    green: '#34d399',
    red: '#f87171',
    amber: '#fbbf24',
    violet: '#a78bfa',
    grid: 'rgba(148, 163, 184, .14)',
    tick: '#94a3b8',
  };

  // ---------- Helpers ----------
  function toast(msg, type) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast ' + (type || '');
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function yieldClass(pct) {
    if (pct >= 99) return 'pct-good';
    if (pct >= 95) return 'pct-warn';
    return 'pct-bad';
  }

  function queryString() {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(state.filters)) {
      if (v && v !== 'All') p.set(k, v);
    }
    return p.toString();
  }

  const MONTH_TH = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

  function fillSelect(el, values, labelFn, current) {
    const keep = current !== undefined ? current : el.value;
    el.innerHTML = '<option value="All">All</option>' +
      values.map((v) => `<option value="${esc(v)}">${esc(labelFn(v))}</option>`).join('');
    el.value = values.some((v) => String(v) === String(keep)) ? keep : 'All';
  }

  // Day options follow the selected month, and show the full date(s)
  function renderDayOptions(o) {
    const selMonth = state.filters.month;
    const dates = (o.dates || []).filter((d) => selMonth === 'All' || String(Number(d.slice(5, 7))) === String(selMonth));
    const dayMap = new Map();
    for (const d of dates) {
      const day = Number(d.slice(8, 10));
      if (!dayMap.has(day)) dayMap.set(day, []);
      dayMap.get(day).push(d);
    }
    const days = [...dayMap.keys()].sort((a, b) => a - b);
    const el = $('fDay');
    const keep = state.filters.day;
    el.innerHTML = '<option value="All">All</option>' +
      days.map((d) => `<option value="${d}">วันที่ ${d} (${esc(dayMap.get(d).join(', '))})</option>`).join('');
    el.value = days.some((d) => String(d) === String(keep)) ? String(keep) : 'All';
    if (el.value !== String(keep)) state.filters.day = 'All';
  }

  // ---------- Fetch & render ----------

  // ---------- Client-side data logic (ported from server.js) ----------
  function uniqueSorted(values, cmp) {
    const out = Array.from(new Set(values.filter((v) => v !== '' && v !== null && v !== undefined)));
    if (cmp) out.sort(cmp);
    else out.sort();
    return out;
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
    const n = (v) => (typeof v === 'number' && isFinite(v)) ? v : (Number(v) || 0);
    const s = { totalLots: rows.length, panelIn: 0, panelNG: 0, panelOut: 0, sheetIn: 0, sheetNG: 0, sheetOut: 0, costM2In: 0, costM2NG: 0, costM2Out: 0, totalTime: 0, totalWait: 0 };
    for (const r of rows) {
      s.panelIn += n(r.panelIn); s.panelNG += n(r.panelNG); s.panelOut += n(r.panelOut);
      s.sheetIn += n(r.sheetIn); s.sheetNG += n(r.sheetNG); s.sheetOut += n(r.sheetOut);
      s.costM2In += n(r.costM2In); s.costM2NG += n(r.costM2NG); s.costM2Out += n(r.costM2Out);
      s.totalTime += n(r.time); s.totalWait += n(r.waitHour);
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
      if (!map.has(k)) map.set(k, { key: k, totalLots: 0, panelIn: 0, panelNG: 0, panelOut: 0, sheetIn: 0, sheetNG: 0, sheetOut: 0, costM2Out: 0, time: 0 });
      const g = map.get(k);
      g.totalLots += 1;
      g.panelIn += (r.panelIn || 0); g.panelNG += (r.panelNG || 0); g.panelOut += (r.panelOut || 0);
      g.sheetIn += (r.sheetIn || 0); g.sheetNG += (r.sheetNG || 0); g.sheetOut += (r.sheetOut || 0);
      g.costM2Out += (r.costM2Out || 0);
      g.time += (r.time || 0);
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
    const ngPareto = Object.entries(ngCauses).map(([code, qty]) => ({ code, qty })).sort((a, b) => b.qty - a.qty);
    return { byDate, byShift, byModel, byProcess, ngPareto };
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

  let requestSeq = 0;

  let allRowsCache = null;
  let allRowsLoadedAt = null;
  let allFiles = [];
  async function loadData() {
    const app = document.querySelector('.app');
    const seq = ++requestSeq;
    app.classList.add('loading');
    try {
      if (!allRowsCache) {
        const files = ['data_part1.json','data_part2.json','data_part3.json','data_part4.json'];
        const ress = await Promise.all(files.map(f => fetch(f)));
        if (ress.some(r => !r.ok)) throw new Error('โหลดข้อมูลไม่สำเร็จ');
        const js = await Promise.all(ress.map(r => r.json()));
        const cols = (js[0] && js[0].cols) || [];
        const rawRows = js.reduce((acc, j) => acc.concat(j.rows || []), []);
        allRowsCache = rawRows.map((arr) => {
          const o = {};
          cols.forEach((c, i) => { o[c] = arr[i]; });
          const ng = {};
          const det = String(o.ngDetail || '').trim();
          if (det) {
            for (const part of det.split(/\s+/)) {
              const m = part.match(/^(NG\d+):(\d+(?:\.\d+)?)$/i);
              if (m) ng[m[1].toUpperCase()] = Number(m[2]) || 0;
            }
          }
          o.ng = ng;
          for (const k of ['month','day','cls','layer','time','panelIn','panelNG','panelOut','sheetOut','costM2Out','waitHour']) {
            o[k] = (typeof o[k] === 'number') ? o[k] : (Number(o[k]) || 0);
          }
          return o;
        });
        allRowsLoadedAt = new Date().toISOString();
        allFiles = [{ name: 'Product03.xls', rows: allRowsCache.length }];
      }
      if (seq !== requestSeq) return;
      const all = allRowsCache;
      const filtered = applyFilters(all, state.filters);
      const data = {
        meta: { files: allFiles, loadedAt: allRowsLoadedAt, error: null, totalRows: all.length, filteredRows: filtered.length },
        options: buildOptions(all),
        summary: summarize(filtered),
        allSummary: summarize(all),
        analytics: buildAnalytics(filtered),
        rows: filtered,
      };
      state.data = data;
      render(data);
    } catch (e) {
      if (seq === requestSeq) toast(e.message || 'โหลดข้อมูลไม่สำเร็จ', 'err');
    } finally {
      if (seq === requestSeq) app.classList.remove('loading');
    }
  }

  function render(data) {
    renderStatus(data);
    renderOptions(data.options);
    renderKPIs(data);
    renderCharts(data);
    renderModelTable(data);
    renderLotTable();
  }

  function renderStatus(data) {
    const el = $('datasetStatus');
    const files = (data.meta.files || []).map((f) => f.name).join(', ');
    if (data.meta.error) {
      el.textContent = 'โหลดบางไฟล์ไม่สำเร็จ: ' + data.meta.error;
      el.className = 'status-chip warn';
      el.title = data.meta.error;
    } else if (!data.meta.totalRows) {
      el.textContent = 'ยังไม่มีข้อมูล — กดนำเข้าไฟล์ Excel';
      el.className = 'status-chip warn';
    } else {
      el.textContent = `${nf0.format(data.meta.totalRows)} รายการ · ${files || '-'}`;
      el.className = 'status-chip ok';
      el.title = `ไฟล์: ${files}\nโหลดล่าสุด: ${new Date(data.meta.loadedAt).toLocaleString('th-TH')}`;
    }
  }

  function renderOptions(o) {
    fillSelect($('fMonth'), o.months, (m) => `เดือน ${m} (${MONTH_TH[m] || m})`, state.filters.month);
    renderDayOptions(o);
    fillSelect($('fShift'), o.shifts, (s) => s, state.filters.shift);
    fillSelect($('fModel'), o.models, (m) => m, state.filters.model);
  }

  function renderKPIs(data) {
    const s = data.summary;
    const cards = [
      { label: 'TOTAL LOTS', value: nf0.format(s.totalLots), unit: 'Lots', foot: 'จำนวนล็อตการผลิต', cls: '' },
      { label: 'PANEL IN', value: nf0.format(s.panelIn), unit: 'Pcs', foot: 'แผงเข้ากระบวนการ', cls: '' },
      { label: 'PANEL OUT', value: nf0.format(s.panelOut), unit: 'Pcs', foot: 'แผงผ่านกระบวนการ', cls: 'green' },
      { label: 'PANEL NG', value: nf0.format(s.panelNG), unit: 'Pcs', foot: 'แผงเสีย', cls: s.panelNG > 0 ? 'red' : 'green' },
      { label: 'YIELD %', value: nf2.format(s.panelYield), unit: '%', foot: 'Panel Out ÷ Panel In', cls: s.panelYield >= 99 ? 'green' : (s.panelYield >= 95 ? 'amber' : 'red') },
      { label: 'NG RATE %', value: nf2.format(s.ngRate), unit: '%', foot: 'Panel NG ÷ Panel In', cls: s.ngRate === 0 ? 'green' : (s.ngRate > 2 ? 'red' : 'amber') },
      { label: 'COST M2 OUT', value: nf2.format(s.costM2Out), unit: 'm²', foot: 'ต้นทุนรวมต่อตารางเมตร', cls: 'violet' },
    ];
    $('kpiGrid').innerHTML = cards.map((c) => `
      <div class="card kpi ${c.cls}">
        <div class="kpi-label">${esc(c.label)}</div>
        <div class="kpi-value">${esc(c.value)}<small>${esc(c.unit)}</small></div>
        <div class="kpi-foot">${esc(c.foot)}</div>
      </div>`).join('');
  }

  // ---------- Charts ----------
  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      delete state.charts[key];
    }
  }

  const baseOptions = () => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 350 },
    plugins: {
      legend: { labels: { color: COLORS.tick, boxWidth: 12, boxHeight: 12, usePointStyle: true, pointStyle: 'rectRounded' } },
      tooltip: {
        backgroundColor: '#0b1222',
        borderColor: '#334155',
        borderWidth: 1,
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0',
        padding: 10,
      },
    },
    scales: {
      x: { ticks: { color: COLORS.tick, maxRotation: 45, autoSkip: true }, grid: { color: COLORS.grid } },
      y: { beginAtZero: true, ticks: { color: COLORS.tick }, grid: { color: COLORS.grid } },
    },
  });

  function renderCharts(data) {
    const a = data.analytics;

    // Chart 1: Panel In / Out / NG by Date
    destroyChart('byDate');
    state.charts.byDate = new Chart($('chartByDate'), {
      type: 'bar',
      data: {
        labels: a.byDate.map((d) => d.key),
        datasets: [
          { label: 'Panel-In', data: a.byDate.map((d) => d.panelIn), backgroundColor: COLORS.accent, borderRadius: 6, maxBarThickness: 46 },
          { label: 'Panel-Out', data: a.byDate.map((d) => d.panelOut), backgroundColor: COLORS.green, borderRadius: 6, maxBarThickness: 46 },
          { label: 'Panel-NG', data: a.byDate.map((d) => d.panelNG), backgroundColor: COLORS.red, borderRadius: 6, maxBarThickness: 46 },
        ],
      },
      options: baseOptions(),
    });

    // Chart 2: CostM2 Out / Sheet Out by Date (bar + line)
    destroyChart('costSheet');
    const opts2 = baseOptions();
    opts2.scales.y.title = { display: true, text: 'CostM2 Out', color: COLORS.tick };
    opts2.scales.y1 = {
      position: 'right',
      beginAtZero: true,
      title: { display: true, text: 'Sheet Out', color: COLORS.tick },
      ticks: { color: COLORS.tick },
      grid: { drawOnChartArea: false },
    };
    state.charts.costSheet = new Chart($('chartCostSheet'), {
      type: 'bar',
      data: {
        labels: a.byDate.map((d) => d.key),
        datasets: [
          { label: 'CostM2-Out', data: a.byDate.map((d) => +d.costM2Out.toFixed(2)), backgroundColor: COLORS.violet, borderRadius: 6, maxBarThickness: 46, yAxisID: 'y' },
          { label: 'Sheet-Out', data: a.byDate.map((d) => d.sheetOut), type: 'line', borderColor: COLORS.amber, backgroundColor: COLORS.amber, borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: COLORS.amber, tension: 0.3, yAxisID: 'y1' },
        ],
      },
      options: opts2,
    });

    // Chart 3: Top 10 Models by Panel Out
    destroyChart('topModels');
    const top = a.byModel.slice(0, 10);
    state.charts.topModels = new Chart($('chartTopModels'), {
      type: 'bar',
      data: {
        labels: top.map((m) => m.key),
        datasets: [
          { label: 'Panel-Out', data: top.map((m) => m.panelOut), backgroundColor: COLORS.accent, borderRadius: 5 },
          { label: 'Panel-NG', data: top.map((m) => m.panelNG), backgroundColor: COLORS.red, borderRadius: 5 },
        ],
      },
      options: Object.assign(baseOptions(), { indexAxis: 'y' }),
    });
    if (!top.length) $('chartTopModels').parentElement.dataset.empty = '1';

    // Chart 4: Panel Out by Shift (doughnut)
    destroyChart('shift');
    state.charts.shift = new Chart($('chartShift'), {
      type: 'doughnut',
      data: {
        labels: a.byShift.map((s) => s.key),
        datasets: [{
          data: a.byShift.map((s) => s.panelOut),
          backgroundColor: a.byShift.map((s) => (s.key === 'Night' ? COLORS.violet : (s.key === 'Day' ? COLORS.accent : COLORS.amber))),
          borderColor: '#1e293b',
          borderWidth: 3,
          hoverOffset: 6,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { color: COLORS.tick, boxWidth: 12, boxHeight: 12, usePointStyle: true, pointStyle: 'circle' } },
          tooltip: {
            backgroundColor: '#0b1222',
            borderColor: '#334155',
            borderWidth: 1,
            callbacks: {
              label: (ctx) => {
                const total = ctx.dataset.data.reduce((x, y) => x + y, 0) || 1;
                const pct = ((ctx.parsed / total) * 100).toFixed(1);
                return ` ${ctx.label}: ${nf0.format(ctx.parsed)} Pcs (${pct}%)`;
              },
            },
          },
        },
      },
    });

    // Chart 5: NG Causes (only when NG data exists)
    const ngCard = $('ngCard');
    if (a.ngPareto.length) {
      ngCard.hidden = false;
      destroyChart('ng');
      state.charts.ng = new Chart($('chartNG'), {
        type: 'bar',
        data: {
          labels: a.ngPareto.map((n) => n.code),
          datasets: [{ label: 'NG Quantity', data: a.ngPareto.map((n) => n.qty), backgroundColor: COLORS.red, borderRadius: 5, maxBarThickness: 40 }],
        },
        options: Object.assign(baseOptions(), {
          plugins: Object.assign(baseOptions().plugins, { legend: { display: false } }),
        }),
      });
    } else {
      ngCard.hidden = true;
      destroyChart('ng');
    }
  }

  // ---------- Model table ----------
  function renderModelTable(data) {
    const models = data.analytics.byModel;
    $('modelCount').textContent = `${models.length} Models`;
    const tbody = $('modelTable').querySelector('tbody');
    const tfoot = $('modelTable').querySelector('tfoot');
    if (!models.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="11">ไม่พบข้อมูลตามตัวกรองที่เลือก</td></tr>';
      tfoot.innerHTML = '';
      return;
    }
    tbody.innerHTML = models.map((m, i) => `
      <tr>
        <td class="muted">${i + 1}</td>
        <td class="strong">${esc(m.key)}</td>
        <td class="muted">${esc(m.partNo)}</td>
        <td class="num">${nf0.format(m.totalLots)}</td>
        <td class="num">${nf0.format(m.panelIn)}</td>
        <td class="num">${nf0.format(m.panelOut)}</td>
        <td class="num ${m.panelNG > 0 ? 'ng-pos' : ''}">${nf0.format(m.panelNG)}</td>
        <td class="num ${yieldClass(m.yieldPct)}">${nf2.format(m.yieldPct)}</td>
        <td class="num ${m.ngRate > 0 ? 'ng-pos' : ''}">${nf2.format(m.ngRate)}</td>
        <td class="num">${nf0.format(m.sheetOut)}</td>
        <td class="num">${nf2.format(m.costM2Out)}</td>
      </tr>`).join('');
    const s = data.summary;
    tfoot.innerHTML = `
      <tr>
        <td colspan="3">รวมทั้งหมด (${models.length} Models)</td>
        <td class="num">${nf0.format(s.totalLots)}</td>
        <td class="num">${nf0.format(s.panelIn)}</td>
        <td class="num">${nf0.format(s.panelOut)}</td>
        <td class="num">${nf0.format(s.panelNG)}</td>
        <td class="num ${yieldClass(s.panelYield)}">${nf2.format(s.panelYield)}</td>
        <td class="num">${nf2.format(s.ngRate)}</td>
        <td class="num">${nf0.format(s.sheetOut)}</td>
        <td class="num">${nf2.format(s.costM2Out)}</td>
      </tr>`;
  }

  // ---------- Lot table ----------
  function renderLotTable() {
    if (!state.data) return;
    const rows = state.data.rows;
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * PAGE_SIZE;
    const pageRows = rows.slice(start, start + PAGE_SIZE);
    const tbody = $('dataTable').querySelector('tbody');
    $('rowCount').textContent = `แสดง ${nf0.format(rows.length)} รายการ` +
      (state.data.meta.totalRows !== rows.length ? ` จากทั้งหมด ${nf0.format(state.data.meta.totalRows)} รายการ` : '');

    if (!pageRows.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="18">ไม่พบข้อมูลตามตัวกรองที่เลือก</td></tr>';
    } else {
      tbody.innerHTML = pageRows.map((r) => {
        const shiftCls = r.shift === 'Day' ? 'day' : (r.shift === 'Night' ? 'night' : 'other');
        const pct = r.panelIn > 0 ? (r.panelOut / r.panelIn) * 100 : 0;
        return `
        <tr>
          <td>${esc(r.date)}</td>
          <td><span class="badge ${shiftCls}">${esc(r.shift || '-')}</span></td>
          <td class="muted">${esc(r.start || '-')}–${esc(r.end || '-')}</td>
          <td class="strong">${esc(r.lotNo)}</td>
          <td>${esc(r.model)}</td>
          <td class="muted">${esc(r.partNo)}</td>
          <td class="num">${esc(r.cls || '-')}</td>
          <td class="num">${esc(r.layer || '-')}</td>
          <td class="muted">${esc(r.process)}</td>
          <td class="num">${nf0.format(r.panelIn)}</td>
          <td class="num">${nf0.format(r.panelOut)}</td>
          <td class="num ${r.panelNG > 0 ? 'ng-pos' : ''}">${nf0.format(r.panelNG)}</td>
          <td class="num">${nf0.format(r.sheetOut)}</td>
          <td class="num">${nf2.format(r.costM2Out)}</td>
          <td class="num">${nf0.format(r.time)}</td>
          <td class="num">${nf2.format(r.waitHour)}</td>
          <td class="muted">${esc(r.tool1 || '-')}</td>
          <td class="num ${yieldClass(pct)}">${nf2.format(pct)}</td>
        </tr>`;
      }).join('');
    }
    $('pageInfo').textContent = `หน้า ${state.page} / ${pages}`;
    $('btnPrev').disabled = state.page <= 1;
    $('btnNext').disabled = state.page >= pages;
  }

  // ---------- Events ----------
  function bindFilters() {
    const map = { fMonth: 'month', fDay: 'day', fShift: 'shift', fModel: 'model' };
    for (const [id, key] of Object.entries(map)) {
      $(id).addEventListener('change', (e) => {
        state.filters[key] = e.target.value;
        state.page = 1;
        loadData();
      });
    }
    $('btnReset').addEventListener('click', () => {
      state.filters = { month: 'All', day: 'All', shift: 'All', model: 'All', search: '' };
      state.page = 1;
      $('tSearch').value = '';
      for (const id of ['fMonth', 'fDay', 'fShift', 'fModel']) $(id).value = 'All';
      loadData();
    });
    $('tSearch').addEventListener('input', (e) => {
      clearTimeout(state.searchTimer);
      const v = e.target.value.trim();
      state.searchTimer = setTimeout(() => {
        state.filters.search = v;
        state.page = 1;
        loadData();
      }, 300);
    });
    $('btnPrev').addEventListener('click', () => { state.page -= 1; renderLotTable(); });
    $('btnNext').addEventListener('click', () => { state.page += 1; renderLotTable(); });
    const btnExport = $('btnExport');
    if (btnExport) {
      btnExport.addEventListener('click', () => {
        toast('ไฟล์รายงาน Excel ยังไม่ได้โฮสต์', 'err');
      });
    }
    $('btnRefresh').addEventListener('click', async () => {
      await loadData();
      toast('อัปเดตข้อมูลล่าสุดจากไฟล์ Excel แล้ว', 'ok');
    });
  }

  // ---------- Init ----------
  document.addEventListener('DOMContentLoaded', () => {
    bindFilters();
    loadData();
  });
})();
