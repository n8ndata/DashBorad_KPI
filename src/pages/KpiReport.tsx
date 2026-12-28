import { useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { fetchAllProducts, fetchAllTransactions } from '../lib/data'
import { formatDateTime, formatMoney, formatNumber, type Product, type Transaction } from '../lib/types'

type Period = 'ALL' | 'MONTH' | 'QUARTER' | 'YEAR' | 'CUSTOM'

const dateISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const parseDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  if (!y || !m || !d) return null
  return new Date(y, m - 1, d)
}

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })

interface KpiCardProps {
  label: string
  value: string
  note: string
  tone?: 'good' | 'warn' | 'danger'
}

function KpiCard({ label, value, note, tone }: KpiCardProps) {
  return (
    <div className={`stat kpi-card ${tone ? `kpi-${tone}` : ''}`}>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      <span className="kpi-note">{note}</span>
    </div>
  )
}

export default function KpiReport() {
  const [products, setProducts] = useState<Product[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<Period>('ALL')
  const [dateFrom, setDateFrom] = useState(() => dateISO(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [dateTo, setDateTo] = useState(() => dateISO(new Date()))
  const [generatedAt, setGeneratedAt] = useState(() => new Date())

  const load = async () => {
    setLoading(true)
    setError('')
    const [p, t] = await Promise.all([fetchAllProducts(), fetchAllTransactions()])
    if (p.error || t.error) {
      setError(p.error || t.error || 'โหลดข้อมูลไม่สำเร็จ')
    } else {
      setProducts(p.data)
      setTransactions(t.data)
      setGeneratedAt(new Date())
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const range = useMemo(() => {
    const now = Date.now()
    const today = new Date()
    let start: number | null = null
    let end: number = now
    let label = 'ข้อมูลทั้งหมด'

    if (period === 'MONTH' || period === 'QUARTER' || period === 'YEAR') {
      const m = today.getMonth()
      const y = today.getFullYear()
      const startMonth = period === 'MONTH' ? m : period === 'QUARTER' ? Math.floor(m / 3) * 3 : 0
      start = new Date(y, startMonth, 1).getTime()
      label =
        period === 'MONTH'
          ? 'เดือนนี้'
          : period === 'QUARTER'
            ? `ไตรมาสที่ ${Math.floor(m / 3) + 1}`
            : `ปี พ.ศ. ${y + 543}`
    } else if (period === 'CUSTOM') {
      const from = parseDate(dateFrom)
      const to = parseDate(dateTo)
      if (from) start = from.getTime()
      if (to) end = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999).getTime()
      label = 'ช่วงที่กำหนดเอง'
    } else {
      const firstTx = transactions.reduce<number | null>((min, t) => {
        const ms = new Date(t.tx_datetime).getTime()
        return Number.isNaN(ms) ? min : min === null ? ms : Math.min(min, ms)
      }, null)
      if (firstTx !== null) start = firstTx
    }

    const fromMs = start ?? Math.min(end, now)
    const days = Math.max(1, Math.floor((end - fromMs) / 86400000) + 1)
    return { start, end, days, label: `${label} (${fmtDate(fromMs)} – ${fmtDate(end)})` }
  }, [period, dateFrom, dateTo, transactions])

  const txInRange = useMemo(
    () =>
      transactions.filter((t) => {
        const ms = new Date(t.tx_datetime).getTime()
        if (Number.isNaN(ms)) return true
        if (range.start !== null && ms < range.start) return false
        if (ms > range.end) return false
        return true
      }),
    [transactions, range],
  )

  const kpi = useMemo(() => {
    const stockQty = products.reduce((s, p) => s + Number(p.quantity), 0)
    const stockValue = products.reduce((s, p) => s + Number(p.quantity) * Number(p.unit_price), 0)
    const low = products
      .filter((p) => Number(p.quantity) <= Number(p.min_stock))
      .sort((a, b) => (Number(b.min_stock) - Number(b.quantity)) - (Number(a.min_stock) - Number(a.quantity)))
    const reorderQty = low.reduce((s, p) => s + Math.max(0, Number(p.min_stock) - Number(p.quantity)), 0)
    const reorderValue = low.reduce(
      (s, p) => s + Math.max(0, Number(p.min_stock) - Number(p.quantity)) * Number(p.unit_price),
      0,
    )

    let inQty = 0
    let outQty = 0
    let inValue = 0
    let outValue = 0
    let inCount = 0
    let outCount = 0
    for (const t of txInRange) {
      const qty = Math.abs(Number(t.qty_change))
      const val = Number(t.total_value)
      if (t.tx_type === 'IN') {
        inQty += qty
        inValue += val
        inCount += 1
      } else {
        outQty += qty
        outValue += val
        outCount += 1
      }
    }

    const turnover = stockValue > 0 ? outValue / stockValue : null
    const daysOfInventory = outValue > 0 ? stockValue / (outValue / Math.max(1, range.days)) : null
    const outToInPct = inValue > 0 ? (outValue / inValue) * 100 : null

    return {
      stockQty,
      stockValue,
      low,
      reorderQty,
      reorderValue,
      inQty,
      outQty,
      inValue,
      outValue,
      inCount,
      outCount,
      turnover,
      daysOfInventory,
      outToInPct,
      txCount: txInRange.length,
    }
  }, [products, txInRange, range.days])

  const monthly = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; count: number; inQty: number; outQty: number; inValue: number; outValue: number }
    >()
    for (const t of txInRange) {
      const d = new Date(t.tx_datetime)
      if (Number.isNaN(d.getTime())) continue
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const cur = map.get(key) ?? {
        key,
        label: d.toLocaleDateString('th-TH', { month: 'short', year: 'numeric' }),
        count: 0,
        inQty: 0,
        outQty: 0,
        inValue: 0,
        outValue: 0,
      }
      cur.count += 1
      const qty = Math.abs(Number(t.qty_change))
      const val = Number(t.total_value)
      if (t.tx_type === 'IN') {
        cur.inQty += qty
        cur.inValue += val
      } else {
        cur.outQty += qty
        cur.outValue += val
      }
      map.set(key, cur)
    }
    return [...map.values()].sort((a, b) => a.key.localeCompare(b.key))
  }, [txInRange])

  const maxMonthValue = Math.max(1, ...monthly.map((m) => Math.max(m.inValue, m.outValue)))

  const categories = useMemo(() => {
    const map = new Map<string, { name: string; count: number; qty: number; value: number }>()
    for (const p of products) {
      const name = p.category || 'ไม่ระบุ'
      const cur = map.get(name) ?? { name, count: 0, qty: 0, value: 0 }
      cur.count += 1
      cur.qty += Number(p.quantity)
      cur.value += Number(p.quantity) * Number(p.unit_price)
      map.set(name, cur)
    }
    return [...map.values()]
      .map((c) => ({ ...c, share: kpi.stockValue > 0 ? (c.value / kpi.stockValue) * 100 : 0 }))
      .sort((a, b) => b.value - a.value)
  }, [products, kpi.stockValue])

  const topProducts = useMemo(
    () =>
      [...products]
        .map((p) => ({ ...p, value: Number(p.quantity) * Number(p.unit_price) }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
    [products],
  )

  const recommendations = useMemo(() => {
    const items: string[] = []
    if (products.length === 0) {
      items.push('ยังไม่มีข้อมูลสินค้าในระบบ ควรเพิ่มหรือนำเข้ารายการสินค้าและกำหนดระดับสต็อกขั้นต่ำก่อนใช้ข้อมูลประกอบการตัดสินใจ')
    }
    if (kpi.low.length > 0) {
      const names = kpi.low
        .slice(0, 3)
        .map((p) => `${p.code} (${p.name})`)
        .join(', ')
      items.push(
        `มี ${kpi.low.length} รหัสที่คงเหลือไม่เกินสต็อกขั้นต่ำ ควรเร่งสั่งเติมโดยประมาณ ${formatMoney(kpi.reorderValue)} บาท (${formatNumber(kpi.reorderQty)} หน่วย) รายการเร่งด่วน: ${names}${kpi.low.length > 3 ? ' และอื่น ๆ' : ''}`,
      )
    }
    if (kpi.daysOfInventory !== null) {
      if (kpi.daysOfInventory > 60) {
        items.push(
          `สต็อกคงคลังเพียงพอประมาณ ${formatNumber(kpi.daysOfInventory, 1)} วัน (ระดับสูง) ควรทบทวนแผนสั่งซื้อและติดตามสินค้าเคลื่อนช้าเพื่อลดเงินผูกพันในสต็อก`,
        )
      } else if (kpi.daysOfInventory < 15) {
        items.push(
          `สต็อกคงคลังเพียงพอประมาณ ${formatNumber(kpi.daysOfInventory, 1)} วัน (ระดับต่ำ) เสี่ยงขาดสต็อก ควรเร่งวางแผนรับเข้าให้สอดคล้องกับอัตราการเบิก`,
        )
      }
    }
    if (kpi.turnover !== null && kpi.turnover < 0.1 && kpi.outValue > 0) {
      items.push(
        `อัตราหมุนเวียนสต็อก ${kpi.turnover.toFixed(2)} เท่าในช่วงที่เลือก อาจสะท้อนการเคลื่อนไหวที่ช้าเมื่อเทียบกับมูลค่าสต็อกรวม ควรพิจารณาทบทวนระดับสต็อกคงคลัง`,
      )
    }
    if (categories[0] && categories[0].share >= 50) {
      items.push(
        `ประเภท "${categories[0].name}" คิดเป็น ${formatNumber(categories[0].share, 1)}% ของมูลค่าสต็อกรวม ควรติดตามและบริหารความเสี่ยงของกลุ่มสินค้านี้เป็นพิเศษ`,
      )
    }
    if (kpi.outToInPct !== null && kpi.outToInPct > 100) {
      items.push(
        `มูลค่าเบิกออกสูงกว่ารับเข้าในช่วงที่เลือก (${formatNumber(kpi.outToInPct, 1)}%) สต็อกมีแนวโน้มลดลง ควรเตรียมแผนเติมสต็อกล่วงหน้า`,
      )
    }
    if (kpi.txCount === 0) {
      items.push('ไม่พบรายการรับเข้า/เบิกออกในช่วงที่เลือก ควรตรวจสอบความครบถ้วนของการบันทึกธุรกรรมก่อนใช้ข้อมูลประกอบการตัดสินใจ')
    }
    if (items.length === 0) {
      items.push('ไม่พบความเสี่ยงเร่งด่วนจากข้อมูลปัจจุบัน ควรติดตามระดับสต็อกและอัตราการเบิกออกอย่างสม่ำเสมอเพื่อวางแผนสั่งซื้อให้เหมาะสม')
    }
    return items
  }, [products, kpi, categories])

  const exportExcel = () => {
    const wb = XLSX.utils.book_new()
    const addSheet = (name: string, rows: (string | number | null)[][], widths: number[]) => {
      const ws = XLSX.utils.aoa_to_sheet(rows)
      ws['!cols'] = widths.map((wch) => ({ wch }))
      XLSX.utils.book_append_sheet(wb, ws, name)
    }

    addSheet(
      'สรุป KPI',
      [
        ['สรุปรายงาน KPI สำหรับผู้บริหาร', 'ระบบคลังพัสดุโรงงาน'],
        ['ช่วงเวลา', range.label],
        ['จำนวนวันในช่วง', range.days],
        ['จัดทำเมื่อ', formatDateTime(generatedAt.toISOString())],
        [],
        ['ตัวชี้วัด', 'ค่า', 'หน่วย / รายละเอียด'],
        ['มูลค่าสินค้าคงเหลือ', kpi.stockValue, 'บาท'],
        ['จำนวนรหัสสินค้า', products.length, 'รหัส'],
        ['จำนวนสินค้าคงเหลือรวม', kpi.stockQty, 'หน่วย'],
        ['มูลค่ารับเข้าช่วงที่เลือก', kpi.inValue, `บาท (${kpi.inCount} รายการ / ${kpi.inQty} หน่วย)`],
        ['มูลค่าเบิกออกช่วงที่เลือก', kpi.outValue, `บาท (${kpi.outCount} รายการ / ${kpi.outQty} หน่วย)`],
        ['อัตราหมุนเวียนสต็อก', kpi.turnover, 'เท่า (เบิกออก ÷ สต็อกคงเหลือ)'],
        ['วันคงคลัง', kpi.daysOfInventory, 'วัน (สต็อกคงเหลือ ÷ เบิกออกเฉลี่ยต่อวัน)'],
        ['สัดส่วนเบิกออกต่อรับเข้า', kpi.outToInPct, '%'],
        ['รายการสต็อกต่ำกว่าขั้นต่ำ', kpi.low.length, 'รหัส'],
        ['มูลค่าที่ต้องสั่งเติมโดยประมาณ', kpi.reorderValue, `บาท (${kpi.reorderQty} หน่วย)`],
        ['รายการเคลื่อนไหวทั้งหมดในช่วง', kpi.txCount, 'รายการ'],
      ],
      [40, 22, 55],
    )

    addSheet(
      'แนวโน้มรายเดือน',
      [
        ['เดือน', 'รายการ', 'รับเข้า (หน่วย)', 'รับเข้า (บาท)', 'เบิกออก (หน่วย)', 'เบิกออก (บาท)', 'สุทธิ (บาท)'],
        ...monthly.map((m) => [
          m.label,
          m.count,
          m.inQty,
          m.inValue,
          m.outQty,
          m.outValue,
          m.inValue - m.outValue,
        ]),
      ],
      [18, 12, 18, 20, 18, 20, 20],
    )

    addSheet(
      'ประเภทสินค้า',
      [
        ['ประเภทสินค้า', 'จำนวนรหัส', 'คงเหลือ (หน่วย)', 'มูลค่า (บาท)', 'สัดส่วนมูลค่า (%)'],
        ...categories.map((c) => [c.name, c.count, c.qty, c.value, Math.round(c.share * 100) / 100]),
      ],
      [28, 14, 18, 22, 20],
    )

    addSheet(
      'สินค้าเสี่ยงสต็อกต่ำ',
      [
        ['รหัส', 'ชื่อสินค้า', 'ประเภท', 'คงเหลือ', 'ขั้นต่ำ', 'ที่ต้องเติม', 'หน่วย', 'ราคา/หน่วย', 'มูลค่าที่ต้องเติม'],
        ...kpi.low.map((p) => [
          p.code,
          p.name,
          p.category,
          Number(p.quantity),
          Number(p.min_stock),
          Math.max(0, Number(p.min_stock) - Number(p.quantity)),
          p.unit,
          Number(p.unit_price),
          Math.max(0, Number(p.min_stock) - Number(p.quantity)) * Number(p.unit_price),
        ]),
      ],
      [16, 32, 20, 12, 12, 14, 12, 16, 20],
    )

    addSheet(
      'รายละเอียดและข้อเสนอแนะ',
      [
        ['รายละเอียดรายงานและข้อเสนอแนะ', 'ระบบคลังพัสดุโรงงาน'],
        ['ช่วงเวลา', range.label],
        ['จำนวนวันในช่วง', range.days],
        ['จัดทำเมื่อ', formatDateTime(generatedAt.toISOString())],
        ['แหล่งข้อมูล', 'ตาราง products (สถานะปัจจุบัน) และ transactions (เคลื่อนไหวในช่วงที่เลือก)'],
        ['ขอบเขตข้อมูล', `${products.length} รหัสสินค้า · ${kpi.txCount} รายการเคลื่อนไหว · ${categories.length} ประเภทสินค้า`],
        [],
        ['ข้อเสนอแนะจากข้อมูล'],
        ...recommendations.map((text, i) => [`${i + 1}. ${text}`]),
      ],
      [28, 110],
    )

    XLSX.writeFile(wb, `KPI_ผู้บริหาร_${dateISO(new Date())}.xlsx`)
  }

  if (loading) return <div className="panel">กำลังคำนวณข้อมูล KPI...</div>
  if (error) return <div className="alert alert-error">โหลดข้อมูลไม่สำเร็จ: {error}</div>

  return (
    <div className="stack kpi-report">
      <div className="panel report-banner">
        <div>
          <div className="report-eyebrow">รายงานสำหรับผู้บริหาร · ระบบคลังพัสดุโรงงาน</div>
          <h2>สรุปรายงาน KPI</h2>
          <div className="muted small">
            ช่วงเวลา: <strong>{range.label}</strong> · จำนวน {formatNumber(range.days)} วัน · ข้อมูล ณ{' '}
            {formatDateTime(generatedAt.toISOString())}
          </div>
        </div>
        <div className="report-actions no-print">
          <button className="btn" onClick={load}>
            รีเฟรช
          </button>
          <button className="btn" onClick={() => window.print()}>
            พิมพ์รายงาน
          </button>
          <button className="btn btn-primary" onClick={exportExcel}>
            ส่งออก Excel
          </button>
        </div>
      </div>

      <div className="toolbar no-print">
        <label className="field-inline">
          <span>ช่วงเวลา</span>
          <select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            <option value="ALL">ข้อมูลทั้งหมด</option>
            <option value="MONTH">เดือนนี้</option>
            <option value="QUARTER">ไตรมาสนี้</option>
            <option value="YEAR">ปีนี้</option>
            <option value="CUSTOM">กำหนดเอง</option>
          </select>
        </label>
        {period === 'CUSTOM' && (
          <>
            <label className="field-inline">
              <span>ตั้งแต่</span>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </label>
            <label className="field-inline">
              <span>ถึง</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </label>
          </>
        )}
      </div>

      <div className="stat-grid">
        <KpiCard
          label="มูลค่าสินค้าคงเหลือ"
          value={formatMoney(kpi.stockValue)}
          note="บาท · ณ วันที่จัดทำรายงาน"
          tone="good"
        />
        <KpiCard
          label="รหัสสินค้า / จำนวนคงเหลือ"
          value={formatNumber(products.length)}
          note={`รหัส · ${formatNumber(kpi.stockQty)} หน่วย`}
        />
        <KpiCard
          label="มูลค่ารับเข้าช่วงที่เลือก"
          value={formatMoney(kpi.inValue)}
          note={`บาท · ${formatNumber(kpi.inCount)} รายการ / ${formatNumber(kpi.inQty)} หน่วย`}
        />
        <KpiCard
          label="มูลค่าเบิกออกช่วงที่เลือก"
          value={formatMoney(kpi.outValue)}
          note={`บาท · ${formatNumber(kpi.outCount)} รายการ / ${formatNumber(kpi.outQty)} หน่วย`}
        />
        <KpiCard
          label="อัตราหมุนเวียนสต็อก"
          value={kpi.turnover === null ? '—' : `${kpi.turnover.toFixed(2)} เท่า`}
          note="มูลค่าเบิกออก ÷ มูลค่าสต็อกรวม · ต่ำมากควรตรวจสอบ"
          tone={kpi.turnover === null ? undefined : kpi.turnover < 0.1 ? 'warn' : 'good'}
        />
        <KpiCard
          label="วันคงคลัง (Days of Inventory)"
          value={kpi.daysOfInventory === null ? '—' : `${formatNumber(kpi.daysOfInventory, 1)} วัน`}
          note="ต่ำกว่า 15 วัน = เสี่ยง · มากกว่า 60 วัน = สต็อกสูง"
          tone={kpi.daysOfInventory === null ? undefined : kpi.daysOfInventory < 15 ? 'danger' : kpi.daysOfInventory > 60 ? 'warn' : 'good'}
        />
        <KpiCard
          label="รายการสต็อกต่ำกว่าขั้นต่ำ"
          value={formatNumber(kpi.low.length)}
          note={`รหัส · เติมประมาณ ${formatMoney(kpi.reorderValue)} บาท (${formatNumber(kpi.reorderQty)} หน่วย)`}
          tone={kpi.low.length > 0 ? 'warn' : 'good'}
        />
        <KpiCard
          label="สัดส่วนเบิกออกต่อรับเข้า"
          value={kpi.outToInPct === null ? '—' : `${formatNumber(kpi.outToInPct, 1)}%`}
          note={`มากกว่า 100% = เบิกออกสูงกว่ารับเข้า · ${formatNumber(kpi.txCount)} รายการ`}
          tone={kpi.outToInPct === null ? undefined : kpi.outToInPct > 100 ? 'warn' : 'good'}
        />
      </div>

      <div className="panel">
        <h3>แนวโน้มการรับเข้า / เบิกออกรายเดือน</h3>
        {monthly.length === 0 ? (
          <p className="muted">ไม่มีรายการเคลื่อนไหวในช่วงที่เลือก</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>เดือน</th>
                  <th className="num">รายการ</th>
                  <th className="num">รับเข้า (หน่วย)</th>
                  <th className="num">รับเข้า (บาท)</th>
                  <th className="num">เบิกออก (หน่วย)</th>
                  <th className="num">เบิกออก (บาท)</th>
                  <th className="num">สุทธิ (บาท)</th>
                  <th style={{ minWidth: 160 }}>เปรียบเทียบมูลค่า</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((m) => (
                  <tr key={m.key}>
                    <td className="nowrap">{m.label}</td>
                    <td className="num">{formatNumber(m.count)}</td>
                    <td className="num">{formatNumber(m.inQty)}</td>
                    <td className="num in">{formatMoney(m.inValue)}</td>
                    <td className="num">{formatNumber(m.outQty)}</td>
                    <td className="num out">{formatMoney(m.outValue)}</td>
                    <td className="num">{formatMoney(m.inValue - m.outValue)}</td>
                    <td>
                      <div className="bar-pair">
                        <div className="bar-track" title={`รับเข้า ${formatMoney(m.inValue)} บาท`}>
                          <div className="bar-fill bar-in" style={{ width: `${(m.inValue / maxMonthValue) * 100}%` }} />
                        </div>
                        <div className="bar-track" title={`เบิกออก ${formatMoney(m.outValue)} บาท`}>
                          <div className="bar-fill bar-out" style={{ width: `${(m.outValue / maxMonthValue) * 100}%` }} />
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>รวมช่วงที่เลือก</td>
                  <td className="num">{formatNumber(kpi.txCount)}</td>
                  <td className="num">{formatNumber(kpi.inQty)}</td>
                  <td className="num in">{formatMoney(kpi.inValue)}</td>
                  <td className="num">{formatNumber(kpi.outQty)}</td>
                  <td className="num out">{formatMoney(kpi.outValue)}</td>
                  <td className="num">{formatMoney(kpi.inValue - kpi.outValue)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <div className="report-grid">
        <div className="panel">
          <h3>สัดส่วนมูลค่าสต็อกตามประเภทสินค้า</h3>
          {categories.length === 0 ? (
            <p className="muted">ยังไม่มีข้อมูลสินค้า</p>
          ) : (
            <div className="table-wrap category-share-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ประเภท</th>
                    <th className="num">รหัส</th>
                    <th className="num">คงเหลือ</th>
                    <th className="num">มูลค่า (บาท)</th>
                    <th className="num">สัดส่วน</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td className="num">{formatNumber(c.count)}</td>
                      <td className="num">{formatNumber(c.qty)}</td>
                      <td className="num">{formatMoney(c.value)}</td>
                      <td className="num">
                        <div className="share-cell">
                          <span>{formatNumber(c.share, 1)}%</span>
                          <div className="bar-track bar-thin">
                            <div className="bar-fill bar-brand" style={{ width: `${c.share}%` }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="panel">
          <div className="section-head">
            <h3>สินค้าเสี่ยงสต็อกต่ำ ({kpi.low.length})</h3>
            {kpi.low.length > 0 && <span className="badge badge-pending">ต้องสั่งเติม</span>}
          </div>
          {kpi.low.length === 0 ? (
            <p className="muted">ไม่มีรายการที่ต่ำกว่าหรือเท่าสต็อกขั้นต่ำ</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>รหัส / ชื่อสินค้า</th>
                    <th className="num">คงเหลือ</th>
                    <th className="num">ขั้นต่ำ</th>
                    <th className="num">ต้องเติม</th>
                    <th className="num">มูลค่า (บาท)</th>
                  </tr>
                </thead>
                <tbody>
                  {kpi.low.map((p) => {
                    const need = Math.max(0, Number(p.min_stock) - Number(p.quantity))
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="mono">{p.code}</div>
                          <div className="small">{p.name}</div>
                        </td>
                        <td className="num danger">{formatNumber(Number(p.quantity))}</td>
                        <td className="num">{formatNumber(Number(p.min_stock))}</td>
                        <td className="num">{formatNumber(need)}</td>
                        <td className="num">{formatMoney(need * Number(p.unit_price))}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="panel">
        <h3>Top 10 สินค้ามูลค่าสต็อกสูงสุด</h3>
        {topProducts.length === 0 ? (
          <p className="muted">ยังไม่มีข้อมูลสินค้า</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>รหัส / ชื่อสินค้า</th>
                  <th className="num">คงเหลือ</th>
                  <th className="num">มูลค่า (บาท)</th>
                  <th className="num">สัดส่วน</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.map((p) => {
                  const share = kpi.stockValue > 0 ? (p.value / kpi.stockValue) * 100 : 0
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="mono">{p.code}</div>
                        <div className="small">{p.name}</div>
                      </td>
                      <td className="num">{formatNumber(Number(p.quantity))}</td>
                      <td className="num">{formatMoney(p.value)}</td>
                      <td className="num">{formatNumber(share, 1)}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h3>รายละเอียดรายงานและข้อเสนอแนะเกี่ยวกับข้อมูล</h3>
        <div className="report-grid">
          <div>
            <h4 className="report-subhead">รายละเอียดรายงาน</h4>
            <dl className="report-detail-list">
              <div>
                <dt>ช่วงเวลาที่รายงาน</dt>
                <dd>{range.label}</dd>
              </div>
              <div>
                <dt>จำนวนวันในช่วง</dt>
                <dd>{formatNumber(range.days)} วัน</dd>
              </div>
              <div>
                <dt>จัดทำเมื่อ</dt>
                <dd>{formatDateTime(generatedAt.toISOString())}</dd>
              </div>
              <div>
                <dt>แหล่งข้อมูล</dt>
                <dd>ตาราง products (สถานะสต็อกปัจจุบัน) และ transactions (รายการเคลื่อนไหวในช่วงที่เลือก)</dd>
              </div>
              <div>
                <dt>ขอบเขตข้อมูล</dt>
                <dd>
                  {formatNumber(products.length)} รหัสสินค้า · {formatNumber(kpi.txCount)} รายการเคลื่อนไหว ·{' '}
                  {formatNumber(categories.length)} ประเภทสินค้า
                </dd>
              </div>
            </dl>
          </div>
          <div>
            <h4 className="report-subhead">ข้อเสนอแนะจากข้อมูล</h4>
            <ul className="report-advice-list">
              {recommendations.map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
