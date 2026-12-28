import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { fetchAllProducts } from '../lib/data'
import { supabase } from '../lib/supabase'
import { formatMoney, formatNumber, type Product, type Role } from '../lib/types'
import { can } from '../lib/permissions'
import ImportModal from './ImportModal'

interface Props {
  role: Role
}

const PAGE_SIZE = 50

const emptyForm = {
  code: '',
  name: '',
  category: '',
  specification: '',
  unit: '',
  unit_price: '0',
  quantity: '0',
  min_stock: '0',
  supplier: '',
  location: '',
  note: '',
}

type ProductForm = typeof emptyForm

export default function Products({ role }: Props) {
  const canManageProducts = can(role, 'product.manage')
  const canCreateProduct = can(role, 'product.create') || canManageProducts
  const canTx = can(role, 'transaction.create')
  const canWithdraw = canTx || can(role, 'transaction.withdraw')
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('ALL')
  const [lowOnly, setLowOnly] = useState(false)
  const [page, setPage] = useState(1)

  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const [form, setForm] = useState<ProductForm>(emptyForm)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const [txTarget, setTxTarget] = useState<{ product: Product; type: 'IN' | 'OUT' } | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [txQty, setTxQty] = useState('')
  const [txNote, setTxNote] = useState('')
  const [txError, setTxError] = useState('')
  const [txSaving, setTxSaving] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    const { data, error } = await fetchAllProducts()
    if (error) setError(error)
    else setProducts(data)
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')),
    [products],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) => {
      if (category !== 'ALL' && p.category !== category) return false
      if (lowOnly && Number(p.quantity) > Number(p.min_stock)) return false
      if (!q) return true
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.specification.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q)
      )
    })
  }, [products, search, category, lowOnly])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [search, category, lowOnly])

  // ---------- ฟอร์มสินค้า ----------

  const openNew = () => {
    setForm(emptyForm)
    setFormError('')
    setEditing('new')
  }

  const openEdit = (p: Product) => {
    setForm({
      code: p.code,
      name: p.name,
      category: p.category,
      specification: p.specification,
      unit: p.unit,
      unit_price: String(p.unit_price),
      quantity: String(p.quantity),
      min_stock: String(p.min_stock),
      supplier: p.supplier,
      location: p.location,
      note: p.note,
    })
    setFormError('')
    setEditing(p)
  }

  const setField = (key: keyof ProductForm, value: string) => setForm((f) => ({ ...f, [key]: value }))

  const saveProduct = async (e: FormEvent) => {
    e.preventDefault()
    setFormError('')
    setSaving(true)

    const payload = {
      code: form.code.trim(),
      name: form.name.trim(),
      category: form.category.trim(),
      specification: form.specification.trim(),
      unit: form.unit.trim(),
      unit_price: Number(form.unit_price) || 0,
      quantity: Number(form.quantity) || 0,
      min_stock: Number(form.min_stock) || 0,
      supplier: form.supplier.trim(),
      location: form.location.trim(),
      note: form.note.trim(),
    }

    let result: { error: { code?: string; message: string } | null } = { error: null }
    if (editing === 'new') {
      // Create the product at zero stock first, then record opening stock through the audited transaction RPC.
      const openingQty = payload.quantity
      const { data: created, error: insertError } = await supabase
        .from('products')
        .insert({ ...payload, quantity: 0 })
        .select('id')
        .single()
      result = { error: insertError }
      if (!insertError && openingQty > 0) {
        const { error: openingError } = await supabase.rpc('record_transaction', {
          p_product_id: created.id,
          p_tx_type: 'IN',
          p_qty: openingQty,
          p_note: 'ยอดยกมาตอนเพิ่มสินค้า',
        })
        result = { error: openingError }
      }
    } else if (editing) {
      result = await supabase.from('products').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', editing.id)
    } else {
      result = { error: null }
    }

    setSaving(false)
    if (result.error) {
      setFormError(
        result.error.code === '23505' ? 'รหัสสินค้านี้มีอยู่แล้ว' : 'บันทึกไม่สำเร็จ: ' + result.error.message,
      )
      return
    }
    setEditing(null)
    load()
  }

  const deleteProduct = async (p: Product) => {
    if (!confirm(`ลบสินค้า ${p.code} ${p.name} ใช่ไหม? ประวัติการเคลื่อนไหวของสินค้านี้จะยังอยู่`)) return
    setError('')
    const { error } = await supabase.from('products').delete().eq('id', p.id)
    if (error) setError('ลบไม่สำเร็จ: ' + error.message)
    else load()
  }

  // ---------- รับเข้า / เบิกออก ----------

  const openTx = (product: Product, type: 'IN' | 'OUT') => {
    setTxTarget({ product, type })
    setTxQty('')
    setTxNote('')
    setTxError('')
  }

  const saveTx = async (e: FormEvent) => {
    e.preventDefault()
    if (!txTarget) return
    setTxError('')
    setTxSaving(true)
    const { error } = await supabase.rpc('record_transaction', {
      p_product_id: txTarget.product.id,
      p_tx_type: txTarget.type,
      p_qty: Number(txQty),
      p_note: txNote.trim(),
    })
    setTxSaving(false)
    if (error) {
      setTxError(error.message)
      return
    }
    setTxTarget(null)
    load()
  }

  return (
    <div className="stack">
      <div className="section-head">
        <h2>สินค้า / สต็อก ({formatNumber(products.length)} รายการ)</h2>
        <div className="row-actions">
          <button className="btn" onClick={load}>
            รีเฟรช
          </button>
          {canManageProducts && (
            <button className="btn" onClick={() => setImportOpen(true)}>
              📥 นำเข้าจากไฟล์
            </button>
          )}
          {canCreateProduct && (
            <button className="btn btn-primary" onClick={openNew}>
              + เพิ่มสินค้า
            </button>
          )}
        </div>
      </div>

      <div className="toolbar">
        <input
          className="search"
          placeholder="ค้นหารหัส ชื่อ สเปก ผู้ขาย ที่เก็บ"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="ALL">ทุกประเภทสินค้า</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
          <span>เฉพาะต่ำกว่าขั้นต่ำ</span>
        </label>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="panel">กำลังโหลด...</div>
      ) : (
        <div className="panel">
          <div className="table-wrap table-nowrap">
            <table>
              <thead>
                <tr>
                  <th>รหัส</th>
                  <th>ชื่อสินค้า</th>
                  <th>ประเภท</th>
                  <th>สเปก</th>
                  <th>ที่เก็บ</th>
                  <th className="num">คงเหลือ</th>
                  <th className="num">ขั้นต่ำ</th>
                  <th>หน่วย</th>
                  <th className="num">ราคา/หน่วย</th>
                  <th className="num">มูลค่าคงเหลือ</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((p) => {
                  const qty = Number(p.quantity); const min = Number(p.min_stock); const low = qty <= min; const critical = qty < min
                  return (
                    <tr key={p.id}>
                      <td className="mono">{p.code}</td>
                      <td className="nowrap">
                        {p.name}
                        {p.supplier && <span className="muted small"> · ผู้ขาย: {p.supplier}</span>}
                      </td>
                      <td>{p.category}</td>
                      <td className="spec" title={p.specification}>
                        {p.specification}
                      </td>
                      <td className="long-cell" title={p.location}>{p.location}</td>
                      <td className={`num ${critical ? 'stock-critical' : low ? 'stock-low' : 'stock-good'}`}>{formatNumber(Number(p.quantity))}</td>
                      <td className="num">{formatNumber(Number(p.min_stock))}</td>
                      <td>{p.unit}</td>
                      <td className="num">{formatMoney(Number(p.unit_price))}</td>
                      <td className="num value-high">{formatMoney(Number(p.quantity) * Number(p.unit_price))}</td>
                      <td>
                        <div className="row-actions" style={{ flexWrap: 'nowrap' }}>
                          {canTx && (
                            <button className="btn btn-sm btn-in" onClick={() => openTx(p, 'IN')}>
                              รับเข้า
                            </button>
                          )}
                          {canWithdraw && (
                            <button className="btn btn-sm btn-out" onClick={() => openTx(p, 'OUT')}>
                              เบิกออก
                            </button>
                          )}
                          {canManageProducts && (
                            <>
                              <button className="btn btn-sm" onClick={() => openEdit(p)}>
                                แก้ไข
                              </button>
                              <button className="btn btn-sm btn-danger" onClick={() => deleteProduct(p)}>
                                ลบ
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {pageRows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="muted center">
                      ไม่พบสินค้า
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="pager">
            <span className="muted small">
              แสดง {filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, filtered.length)} จาก {formatNumber(filtered.length)} รายการ
            </span>
            <div className="row-actions">
              <button className="btn btn-sm" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                ก่อนหน้า
              </button>
              <span className="small">
                หน้า {currentPage} / {totalPages}
              </span>
              <button className="btn btn-sm" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}>
                ถัดไป
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal ฟอร์มสินค้า */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveProduct}>
            <div className="modal-head">
              <h3>{editing === 'new' ? 'เพิ่มสินค้า' : `แก้ไขสินค้า ${editing.code}`}</h3>
              <button type="button" className="icon-btn" onClick={() => setEditing(null)}>
                ✕
              </button>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>รหัสสินค้า *</span>
                <input value={form.code} onChange={(e) => setField('code', e.target.value)} required />
              </label>
              <label className="field">
                <span>ชื่อสินค้า *</span>
                <input value={form.name} onChange={(e) => setField('name', e.target.value)} required />
              </label>
              <label className="field">
                <span>ประเภทสินค้า</span>
                <input value={form.category} onChange={(e) => setField('category', e.target.value)} list="category-list" />
                <datalist id="category-list">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>หน่วย</span>
                <input value={form.unit} onChange={(e) => setField('unit', e.target.value)} placeholder="ชิ้น / ตัว / กล่อง" />
              </label>
              <label className="field field-wide">
                <span>สเปก</span>
                <input value={form.specification} onChange={(e) => setField('specification', e.target.value)} />
              </label>
              <label className="field">
                <span>ราคาต่อหน่วย (บาท)</span>
                <input type="number" step="0.0001" min="0" value={form.unit_price} onChange={(e) => setField('unit_price', e.target.value)} required />
              </label>
              <label className="field">
                <span>จำนวนคงเหลือ</span>
                <input type="number" step="0.01" value={form.quantity} onChange={(e) => setField('quantity', e.target.value)} required />
              </label>
              <label className="field">
                <span>สต็อกขั้นต่ำ</span>
                <input type="number" step="0.01" min="0" value={form.min_stock} onChange={(e) => setField('min_stock', e.target.value)} required />
              </label>
              <label className="field">
                <span>ผู้ขาย</span>
                <input value={form.supplier} onChange={(e) => setField('supplier', e.target.value)} />
              </label>
              <label className="field">
                <span>ที่เก็บ</span>
                <input value={form.location} onChange={(e) => setField('location', e.target.value)} placeholder="เช่น คลัง-A-12" />
              </label>
              <label className="field field-wide">
                <span>หมายเหตุ</span>
                <input value={form.note} onChange={(e) => setField('note', e.target.value)} />
              </label>
            </div>
            {formError && <div className="alert alert-error">{formError}</div>}
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                ยกเลิก
              </button>
              <button className="btn btn-primary" disabled={saving}>
                {saving ? 'กำลังบันทึก...' : 'บันทึก'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal รับเข้า / เบิกออก */}
      {txTarget && (
        <div className="modal-backdrop" onClick={() => setTxTarget(null)}>
          <form className="modal modal-sm" onClick={(e) => e.stopPropagation()} onSubmit={saveTx}>
            <div className="modal-head">
              <h3>{txTarget.type === 'IN' ? 'รับเข้าคลัง' : 'เบิกออก'}</h3>
              <button type="button" className="icon-btn" onClick={() => setTxTarget(null)}>
                ✕
              </button>
            </div>
            <div className="tx-product">
              <div>
                <strong className="mono">{txTarget.product.code}</strong> {txTarget.product.name}
              </div>
              <div className="muted small">
                คงเหลือปัจจุบัน {formatNumber(Number(txTarget.product.quantity))} {txTarget.product.unit}
              </div>
            </div>
            <label className="field">
              <span>จำนวน ({txTarget.product.unit || 'หน่วย'}) *</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={txQty}
                onChange={(e) => setTxQty(e.target.value)}
                required
                autoFocus
              />
            </label>
            <label className="field">
              <span>หมายเหตุ</span>
              <input value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="เช่น ใบสั่งซื้อ, งานผลิต, ผู้เบิก" />
            </label>
            {txError && <div className="alert alert-error">{txError}</div>}
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setTxTarget(null)}>
                ยกเลิก
              </button>
              <button
                className={txTarget.type === 'IN' ? 'btn btn-in' : 'btn btn-out'}
                disabled={txSaving}
              >
                {txSaving ? 'กำลังบันทึก...' : txTarget.type === 'IN' ? 'ยืนยันรับเข้า' : 'ยืนยันเบิกออก'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal นำเข้าจากไฟล์ */}
      {importOpen && (
        <ImportModal
          onClose={() => setImportOpen(false)}
          onDone={() => { setImportOpen(false); load() }}
        />
      )}
    </div>
  )
}
