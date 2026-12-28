import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDateTime, formatMoney, formatNumber, txTypeLabel, type Transaction } from '../lib/types'

export default function Transactions() {
  const [rows, setRows] = useState<Transaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [type, setType] = useState<'ALL' | 'IN' | 'OUT'>('ALL')

  const load = async () => {
    setLoading(true)
    setError('')
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .order('tx_datetime', { ascending: false })
      .limit(500)
    if (error) setError(error.message)
    else setRows((data as Transaction[]) ?? [])
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (type !== 'ALL' && r.tx_type !== type) return false
      if (!q) return true
      return (
        r.code.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.tx_no.toLowerCase().includes(q) ||
        r.staff.toLowerCase().includes(q) ||
        (r.note ?? '').toLowerCase().includes(q)
      )
    })
  }, [rows, search, type])

  return (
    <div className="stack">
      <div className="section-head">
        <h2>ประวัติการเคลื่อนไหว</h2>
        <button className="btn" onClick={load}>
          รีเฟรช
        </button>
      </div>

      <div className="toolbar">
        <input
          className="search"
          placeholder="ค้นหารหัส ชื่อสินค้า เลขที่เอกสาร ผู้บันทึก หมายเหตุ"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={type} onChange={(e) => setType(e.target.value as 'ALL' | 'IN' | 'OUT')}>
          <option value="ALL">ทุกประเภทรายการ</option>
          <option value="IN">เพิ่มเข้าคลัง</option>
          <option value="OUT">เบิกออก</option>
        </select>
      </div>

      {error && <div className="alert alert-error">โหลดข้อมูลไม่สำเร็จ: {error}</div>}
      {loading ? (
        <div className="panel">กำลังโหลด...</div>
      ) : (
        <div className="panel">
          <p className="muted small">แสดง {filtered.length} รายการล่าสุด (สูงสุด 500 รายการ)</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>เลขที่</th>
                  <th>วันเวลา</th>
                  <th>รหัส</th>
                  <th>ชื่อสินค้า</th>
                  <th>ประเภท</th>
                  <th className="num">ก่อน</th>
                  <th className="num">เปลี่ยนแปลง</th>
                  <th className="num">หลัง</th>
                  <th className="num">มูลค่า (บาท)</th>
                  <th>ผู้บันทึก</th>
                  <th>หมายเหตุ</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.tx_no}</td>
                    <td className="nowrap">{formatDateTime(r.tx_datetime)}</td>
                    <td className="mono">{r.code}</td>
                    <td>{r.name}</td>
                    <td>
                      <span className={r.tx_type === 'IN' ? 'pill pill-in' : 'pill pill-out'}>
                        {txTypeLabel[r.tx_type]}
                      </span>
                    </td>
                    <td className="num">{formatNumber(Number(r.qty_before))}</td>
                    <td className={Number(r.qty_change) >= 0 ? 'num in' : 'num out'}>
                      {Number(r.qty_change) > 0 ? '+' : ''}
                      {formatNumber(Number(r.qty_change))}
                    </td>
                    <td className="num">{formatNumber(Number(r.qty_after))}</td>
                    <td className="num">{formatMoney(Number(r.total_value))}</td>
                    <td>{r.staff}</td>
                    <td className="note-cell" title={r.note ?? ''}>{r.note}</td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={11} className="muted center">
                      ไม่พบรายการ
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
