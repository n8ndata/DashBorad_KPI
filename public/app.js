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
  let requestSeq = 0;

  async function loadData() {
    const app = document.querySelector('.app');
    const seq = ++requestSeq;
    app.classList.add('loading');
    try {
      const qs = queryString();
      const res = await fetch('/api/data' + (qs ? '?' + qs : ''));
      if (!res.ok) throw new Error('โหลดข้อมูลไม่สำเร็จ (' + res.status + ')');
      const data = await res.json();
      if (seq !== requestSeq) return; // stale response, a newer request is in flight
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
      { label: 'PANEL IN', value: nf0.format(s.panelIn), unit: 'Pcs', foot: 'แผง واردกระบวนการ', cls: '' },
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

  // ---------- Saved reports (KPI snapshot + Excel file in the system) ----------
  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function filterTextNow() {
    const f = state.filters;
    const parts = [
      'Month: ' + (f.month && f.month !== 'All' ? f.month : 'All'),
      'Day: ' + (f.day && f.day !== 'All' ? f.day : 'All'),
      'Shift: ' + (f.shift && f.shift !== 'All' ? f.shift : 'All'),
      'Model: ' + (f.model && f.model !== 'All' ? f.model : 'All'),
    ];
    if (f.search) parts.push('ค้นหา: ' + f.search);
    return parts.join(' | ');
  }

  function shortFilter(f) {
    if (!f) return 'All';
    const parts = [];
    if (f.month && f.month !== 'All') parts.push('เดือน ' + f.month);
    if (f.day && f.day !== 'All') parts.push('วันที่ ' + f.day);
    if (f.shift && f.shift !== 'All') parts.push('กะ ' + f.shift);
    if (f.model && f.model !== 'All') parts.push('Model ' + f.model);
    if (f.search) parts.push('ค้นหา "' + f.search + '"');
    return parts.length ? parts.join(' · ') : 'ทั้งหมด';
  }

  async function loadSaved() {
    try {
      const res = await fetch('/api/saved');
      const out = await res.json();
      if (!res.ok || !out.ok) throw new Error(out.error || 'โหลดรายงานที่บันทึกไว้ไม่สำเร็จ');
      state.saved = out.reports || [];
      renderSaved();
    } catch (e) {
      toast(e.message || 'โหลดรายงานที่บันทึกไว้ไม่สำเร็จ', 'err');
    }
  }

  function renderSaved() {
    const list = state.saved;
    $('savedCount').textContent = String(list.length);
    $('savedPill').textContent = `${list.length} รายงาน`;
    const tbody = $('savedTable').querySelector('tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr class="empty-row"><td colspan="11">ยังไม่มีรายงานที่บันทึกไว้ — เลือกตัวกรองบนแดชบอร์ดแล้วกด "บันทึกรายงาน"</td></tr>';
      return;
    }
    tbody.innerHTML = list.map((r) => {
      const s = r.summary || {};
      return `
      <tr>
        <td class="strong">${esc(r.name)}</td>
        <td class="muted">${esc(new Date(r.createdAt).toLocaleString('th-TH'))}</td>
        <td class="muted">${esc(shortFilter(r.filters))}</td>
        <td class="num">${nf0.format(s.totalLots || 0)}</td>
        <td class="num">${nf0.format(s.panelIn || 0)}</td>
        <td class="num">${nf0.format(s.panelOut || 0)}</td>
        <td class="num ${s.panelNG > 0 ? 'ng-pos' : ''}">${nf0.format(s.panelNG || 0)}</td>
        <td class="num ${yieldClass(s.panelYield || 0)}">${nf2.format(s.panelYield || 0)}</td>
        <td class="num ${s.ngRate > 0 ? 'ng-pos' : ''}">${nf2.format(s.ngRate || 0)}</td>
        <td class="num">${fmtBytes(r.file && r.file.size)}</td>
        <td class="row-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-action="view" data-id="${esc(r.id)}">ดู KPI</button>
          <a class="btn btn-ghost btn-sm" href="/api/saved/${esc(r.id)}/download" download>ดาวน์โหลด</a>
          <button class="btn btn-danger btn-sm" type="button" data-action="delete" data-id="${esc(r.id)}">ลบ</button>
        </td>
      </tr>`;
    }).join('');
  }

  function switchView(view) {
    state.view = view;
    $('viewDashboard').hidden = view !== 'dashboard';
    $('viewSaved').hidden = view !== 'saved';
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
    if (view === 'saved') loadSaved();
  }

  function kpiTile(label, value, cls) {
    return `<div class="card kpi ${cls || ''}"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${esc(value)}</div></div>`;
  }

  function detailTable(title, headers, rows, formats) {
    if (!rows.length) return '';
    const headCells = headers.map((h, i) => `<th class="${i === 0 ? '' : 'num'}">${esc(h)}</th>`).join('');
    const body = rows.map((vals) => `<tr>${vals.map((v, i) => {
      const text = typeof v === 'number' ? (formats[i] === '0.00' ? nf2.format(v) : nf0.format(v)) : String(v ?? '');
      return `<td class="${i === 0 ? 'strong' : 'num'}">${esc(text)}</td>`;
    }).join('')}</tr>`).join('');
    return `<h3 class="detail-h">${esc(title)}</h3><div class="table-wrap detail-table"><table><thead><tr>${headCells}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  async function openSavedDetail(id) {
    try {
      const res = await fetch('/api/saved/' + encodeURIComponent(id));
      const out = await res.json();
      if (!res.ok || !out.ok) throw new Error(out.error || 'โหลดรายละเอียดไม่สำเร็จ');
      const r = out.report;
      const s = r.summary || {};
      const a = r.analytics || {};
      $('savedDetailTitle').textContent = r.name;
      $('savedDetailMeta').textContent = `บันทึกเมื่อ ${new Date(r.createdAt).toLocaleString('th-TH')} · ตัวกรอง: ${shortFilter(r.filters)} · ${nf0.format(r.meta && r.meta.filteredRows || 0)} จาก ${nf0.format(r.meta && r.meta.totalRows || 0)} รายการ`;
      const tiles = [
        kpiTile('TOTAL LOTS', nf0.format(s.totalLots || 0)),
        kpiTile('PANEL IN', nf0.format(s.panelIn || 0)),
        kpiTile('PANEL OUT', nf0.format(s.panelOut || 0), 'green'),
        kpiTile('PANEL NG', nf0.format(s.panelNG || 0), s.panelNG > 0 ? 'red' : 'green'),
        kpiTile('YIELD %', nf2.format(s.panelYield || 0), (s.panelYield || 0) >= 99 ? 'green' : ((s.panelYield || 0) >= 95 ? 'amber' : 'red')),
        kpiTile('NG RATE %', nf2.format(s.ngRate || 0), (s.ngRate || 0) === 0 ? 'green' : ((s.ngRate || 0) > 2 ? 'red' : 'amber')),
        kpiTile('COST M2 OUT', nf2.format(s.costM2Out || 0), 'violet'),
        kpiTile('SHEET OUT', nf0.format(s.sheetOut || 0)),
      ].join('');
      const byDate = detailTable('สรุปตามวันที่ (By Date)',
        ['Date', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %', 'CostM2-Out'],
        (a.byDate || []).map((d) => [d.key, d.panelIn, d.panelOut, d.panelNG, +Number(d.yieldPct || 0).toFixed(2), +Number(d.costM2Out || 0).toFixed(2)]),
        [null, '#,##0', '#,##0', '#,##0', '0.00', '#,##0.00']);
      const byShift = detailTable('สรุปตามกะ (Shift)',
        ['Shift', 'Lots', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %'],
        (a.byShift || []).map((d) => [d.key, d.totalLots, d.panelIn, d.panelOut, d.panelNG, +Number(d.yieldPct || 0).toFixed(2)]),
        [null, '#,##0', '#,##0', '#,##0', '#,##0', '0.00']);
      const byModel = detailTable('สรุปตาม Model',
        ['Model', 'Part No', 'Lots', 'Panel-In', 'Panel-Out', 'Panel-NG', 'Yield %', 'CostM2-Out'],
        (a.byModel || []).map((d) => [d.key, d.partNo || '', d.totalLots, d.panelIn, d.panelOut, d.panelNG, +Number(d.yieldPct || 0).toFixed(2), +Number(d.costM2Out || 0).toFixed(2)]),
        [null, null, '#,##0', '#,##0', '#,##0', '#,##0', '0.00', '#,##0.00']);
      $('savedDetailBody').innerHTML = `
        <div class="detail-kpis">${tiles}</div>
        <div class="detail-actions">
          <a class="btn btn-primary" href="/api/saved/${esc(r.id)}/download" download>ดาวน์โหลดไฟล์ Excel</a>
          <span class="muted small">ไฟล์: ${esc((r.file && r.file.name) || '-')} · ${fmtBytes(r.file && r.file.size)}</span>
        </div>
        ${byModel}${byDate}${byShift}`;
      $('savedDetailModal').hidden = false;
    } catch (e) {
      toast(e.message || 'โหลดรายละเอียดไม่สำเร็จ', 'err');
    }
  }

  async function deleteSaved(id) {
    const rec = state.saved.find((r) => r.id === id);
    if (!window.confirm(`ลบรายงาน "${rec ? rec.name : id}" ออกจากระบบ?`)) return;
    try {
      const res = await fetch('/api/saved/' + encodeURIComponent(id), { method: 'DELETE' });
      const out = await res.json();
      if (!res.ok || !out.ok) throw new Error(out.error || 'ลบรายงานไม่สำเร็จ');
      toast('ลบรายงานแล้ว', 'ok');
      await loadSaved();
    } catch (e) {
      toast(e.message || 'ลบรายงานไม่สำเร็จ', 'err');
    }
  }

  function bindSaved() {
    document.querySelectorAll('.tab').forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
    });

    const saveModal = $('saveModal');
    const detailModal = $('savedDetailModal');
    const nameInput = $('saveName');
    const msg = $('saveMsg');

    function openSaveModal() {
      const now = new Date();
      nameInput.value = `รายงานผลิต ${now.toLocaleDateString('th-TH')} ${now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`;
      $('savePreview').textContent = 'ตัวกรอง: ' + filterTextNow();
      msg.hidden = true;
      saveModal.hidden = false;
      nameInput.focus();
      nameInput.select();
    }

    $('btnSaveReport').addEventListener('click', openSaveModal);
    saveModal.addEventListener('click', (e) => { if (e.target.dataset.close) saveModal.hidden = true; });
    detailModal.addEventListener('click', (e) => { if (e.target.dataset.close) detailModal.hidden = true; });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!saveModal.hidden) saveModal.hidden = true;
        if (!detailModal.hidden) detailModal.hidden = true;
      }
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $('btnSaveConfirm').click(); }
    });

    $('btnSaveConfirm').addEventListener('click', async () => {
      const btn = $('btnSaveConfirm');
      btn.disabled = true;
      msg.hidden = true;
      try {
        const f = state.filters;
        const res = await fetch('/api/saved', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: nameInput.value.trim(),
            month: f.month, day: f.day, shift: f.shift, model: f.model, search: f.search,
          }),
        });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || 'บันทึกรายงานไม่สำเร็จ');
        saveModal.hidden = true;
        toast('บันทึกรายงานและไฟล์ Excel ไว้ในระบบแล้ว', 'ok');
        await loadSaved();
        switchView('saved');
      } catch (e) {
        msg.hidden = false;
        msg.className = 'upload-msg err';
        msg.textContent = e.message || 'บันทึกรายงานไม่สำเร็จ';
      } finally {
        btn.disabled = false;
      }
    });

    $('savedTable').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.action === 'view') openSavedDetail(id);
      else if (btn.dataset.action === 'delete') deleteSaved(id);
    });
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
    $('btnExport').addEventListener('click', () => {
      const qs = queryString();
      window.location.href = '/api/export' + (qs ? '?' + qs : '');
      toast('กำลังสร้างไฟล์ Excel ตามตัวกรองปัจจุบัน', 'ok');
    });
    $('btnRefresh').addEventListener('click', async () => {
      await loadData();
      toast('อัปเดตข้อมูลล่าสุดจากไฟล์ Excel แล้ว', 'ok');
    });
  }

  // Live update: server sends an event when the Excel data in data/ changes
  function connectStream() {
    if (!window.EventSource) return;
    let es;
    try {
      es = new EventSource('/api/stream');
    } catch (_) {
      return;
    }
    es.addEventListener('update', (ev) => {
      let info = {};
      try { info = JSON.parse(ev.data); } catch (_) { /* ignore */ }
      loadData().then(() => {
        const when = new Date().toLocaleTimeString('th-TH');
        toast(`ข้อมูลอัปเดตอัตโนมัติแล้ว (${when}) · ${nf0.format(info.totalRows || 0)} รายการ`, 'ok');
      });
    });
    // EventSource reconnects by itself on network errors; nothing else to do here.
    es.onerror = () => {};
  }

  function bindUpload() {
    const modal = $('uploadModal');
    const drop = $('dropZone');
    const input = $('fileInput');
    const msg = $('uploadMsg');

    const open = () => { modal.hidden = false; msg.hidden = true; msg.textContent = ''; };
    const close = () => { modal.hidden = true; };
    $('btnImport').addEventListener('click', open);
    modal.addEventListener('click', (e) => { if (e.target.dataset.close) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });

    const folderInput = $('folderInput');
    const btnFiles = $('btnPickFiles');
    const btnFolder = $('btnPickFolder');
    if (btnFiles) btnFiles.addEventListener('click', (e) => { e.stopPropagation(); input.click(); });
    if (btnFolder) btnFolder.addEventListener('click', (e) => { e.stopPropagation(); folderInput.click(); });

    drop.addEventListener('click', (e) => {
      if (e.target === btnFiles || e.target === btnFolder) return;
      input.click();
    });
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('dragover'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
    drop.addEventListener('drop', async (e) => {
      e.preventDefault();
      drop.classList.remove('dragover');
      let files = [];
      if (e.dataTransfer.items && e.dataTransfer.items.length) {
        files = await collectDroppedFiles(e.dataTransfer.items);
      } else if (e.dataTransfer.files && e.dataTransfer.files.length) {
        files = Array.from(e.dataTransfer.files);
      }
      if (files.length) uploadFiles(files);
    });
    input.addEventListener('change', () => {
      if (input.files && input.files.length) uploadFiles(Array.from(input.files));
      input.value = '';
    });
    folderInput.addEventListener('change', () => {
      if (folderInput.files && folderInput.files.length) uploadFiles(Array.from(folderInput.files));
      folderInput.value = '';
    });

    async function collectDroppedFiles(items) {
      const out = [];
      const traverse = (entry) => new Promise((resolve) => {
        if (!entry) return resolve();
        if (entry.isFile) {
          entry.file((f) => { out.push(f); resolve(); }, () => resolve());
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          const readBatch = () => {
            reader.readEntries(async (entries) => {
              if (!entries.length) return resolve();
              await Promise.all(entries.map(traverse));
              readBatch();
            }, () => resolve());
          };
          readBatch();
        } else {
          resolve();
        }
      });
      await Promise.all(Array.from(items).map((it) => {
        const entry = (typeof it.webkitGetAsEntry === 'function') ? it.webkitGetAsEntry() : null;
        return entry ? traverse(entry) : (it.getAsFile ? Promise.resolve(out.push(it.getAsFile())) : Promise.resolve());
      }));
      return out;
    }

    async function uploadFiles(files) {
      const excelFiles = files.filter((f) => ['xlsx', 'xls'].includes((f.name.split('.').pop() || '').toLowerCase()));
      if (!excelFiles.length) {
        showMsg('รับเฉพาะไฟล์ .xlsx หรือ .xls เท่านั้น', 'err');
        return;
      }
      showMsg(`กำลังอ่าน ${excelFiles.length} ไฟล์ ...`, '');
      const fd = new FormData();
      for (const f of excelFiles) fd.append('files', f, f.webkitRelativePath || f.name);
      try {
        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        const out = await res.json();
        if (!res.ok || !out.ok) throw new Error(out.error || 'อัปโหลดไม่สำเร็จ');
        state.filters = { month: 'All', day: 'All', shift: 'All', model: 'All', search: '' };
        state.page = 1;
        for (const id of ['fMonth', 'fDay', 'fShift', 'fModel']) $(id).value = 'All';
        $('tSearch').value = '';
        showMsg(`นำเข้าสำเร็จ: ${out.fileCount} ไฟล์ · ${nf0.format(out.rows)} รายการ`, 'ok');
        await loadData();
        toast('อัปเดตข้อมูลและแดชบอร์ดเรียบร้อย', 'ok');
        setTimeout(close, 1200);
      } catch (e) {
        showMsg(e.message || 'อัปโหลดไม่สำเร็จ', 'err');
      }
    }

    function showMsg(text, type) {
      msg.hidden = false;
      msg.className = 'upload-msg ' + (type || '');
      msg.textContent = text;
    }
  }

  // ---------- Init ----------
  document.addEventListener('DOMContentLoaded', () => {
    bindFilters();
    bindUpload();
    bindSaved();
    loadData();
    loadSaved();
    connectStream();
  });
})();
