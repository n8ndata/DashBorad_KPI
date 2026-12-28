import { useEffect, useMemo, useState } from 'react'
import { fetchAllProducts, fetchAllTxStats } from '../lib/data'
import { formatMoney, formatNumber, type Product } from '../lib/types'

interface Props {
  onOpenProducts: () => void
}

export default function Dashboard({ onOpenProducts }: Props) {
  const [products, setProducts] = useState<Product[]>([])
  const [txStats, setTxStats] = useState({ count: 0, inQty: 0, outQty: 0, inValue: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    const [p, t] = await Promise.all([fetchAllProducts(), fetchAllTxStats()])
    if (p.error || t.error) {
      setError(p.error || t.error || 'โหลดข้อมูลไม่สำเร็จ')
    } else {
      setProducts(p.data)
      let inQty = 0
      let outQty = 0
      let inValue = 0
      for (const row of t.data) {
        if (row.tx_type === 'IN') {
          inQty += Number(row.qty_change)
          inValue += Number(row.total_value)
        } else {
          outQty += Math.abs(Number(row.qty_change))
        }
      }
      setTxStats({ count: t.data.length, inQty, outQty, inValue })
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const summary = useMemo(() => {
    const totalQty = products.reduce((s, p) => s + Number(p.quantity), 0)
    const totalValue = products.reduce((s, p) => s + Number(p.quantity) * Number(p.unit_price), 0)
    const low = products.filter((p) => Number(p.quantity) <= Number(p.min_stock))

    const byCategory = new Map<string, { count: number; qty: number; value: number }>()
    for (const p of products) {
      const key = p.category || 'ไม่ระบุ'
      const cur = byCategory.get(key) ?? { count: 0, qty: 0, value: 0 }
      cur.count += 1
      cur.qty += Number(p.quantity)
      cur.value += Number(p.quantity) * Number(p.unit_price)
      byCategory.set(key, cur)
    }
    const categories = [...byCategory.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.value - a.value)

    return { totalQty, totalValue, low, categories }
  }, [products])

  if (loading) return <div className="panel">กำลังโหลดข้อมูล...</div>
  if (error) return <div className="alert alert-error">โหลดข้อมูลไม่สำเร็จ: {error}</div>

  return (
    <div className="stack">
      <div className="section-head">
        <h2>ภาพรวมคลังพัสดุ</h2>
        <button className="btn" onClick={load}>
          รีเฟรช
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">จำนวนรหัสสินค้าทั้งหมด</span>
          <strong>{formatNumber(products.length)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">จำนวนสินค้าคงเหลือรวม</span>
          <strong>{formatNumber(summary.totalQty)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">มูลค่าสต็อกรวม (บาท)</span>
          <strong>{formatMoney(summary.totalValue)}</strong>
        </div>
        <div className="stat stat-warn">
          <span className="stat-label">รายการต่ำกว่าหรือเท่าสต็อกขั้นต่ำ</span>
          <strong>{formatNumber(summary.low.length)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">รายการเคลื่อนไหวทั้งหมด</span>
          <strong>{formatNumber(txStats.count)}</strong>
        </div>
        <div className="stat">
          <span className="stat-label">เพิ่มเข้าคลัง / เบิกออก (หน่วย)</span>
          <strong>
            {formatNumber(txStats.inQty)} / {formatNumber(txStats.outQty)}
          </strong>
        </div>
        <div className="stat">
          <span className="stat-label">มูลค่าการเพิ่มเข้าคลังรวม (บาท)</span>
          <strong>{formatMoney(txStats.inValue)}</strong>
        </div>
      </div>

      <div className="panel">
        <h3>แยกตามประเภทสินค้า</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ประเภทสินค้า</th>
                <th className="num">จำนวนรหัส</th>
                <th className="num">จำนวนคงเหลือ</th>
                <th className="num">มูลค่าคงเหลือ (บาท)</th>
              </tr>
            </thead>
            <tbody>
              {summary.categories.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td className="num">{formatNumber(c.count)}</td>
                  <td className="num">{formatNumber(c.qty)}</td>
                  <td className="num">{formatMoney(c.value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>รวมทั้งหมด</td>
                <td className="num">{formatNumber(products.length)}</td>
                <td className="num">{formatNumber(summary.totalQty)}</td>
                <td className="num">{formatMoney(summary.totalValue)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="section-head">
          <h3>รายการต่ำกว่าหรือเท่าสต็อกขั้นต่ำ ({summary.low.length})</h3>
          <button className="btn" onClick={onOpenProducts}>
            ไปที่หน้าสินค้า
          </button>
        </div>
        {summary.low.length === 0 ? (
          <p className="muted">ไม่มีรายการที่ต่ำกว่าสต็อกขั้นต่ำ</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>รหัส</th>
                  <th>ชื่อสินค้า</th>
                  <th className="num">คงเหลือ</th>
                  <th className="num">ขั้นต่ำ</th>
                  <th>หน่วย</th>
                  <th>ที่เก็บ</th>
                </tr>
              </thead>
              <tbody>
                {summary.low.slice(0, 15).map((p) => (
                  <tr key={p.id}>
                    <td className="mono">{p.code}</td>
                    <td>{p.name}</td>
                    <td className="num danger">{formatNumber(Number(p.quantity))}</td>
                    <td className="num">{formatNumber(Number(p.min_stock))}</td>
                    <td>{p.unit}</td>
                    <td>{p.location}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
