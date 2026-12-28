import { useState, type ChangeEvent } from 'react'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { formatNumber, type Product } from '../lib/types'

interface Props {
  onClose: () => void
  onDone: () => void
}

type Field = keyof typeof FIELD_LABELS

const FIELD_LABELS: Record<string, string> = {
  code: 'รหัสสินค้า (จำเป็น)',
  name: 'ชื่อสินค้า (จำเป็น)',
  category: 'ประเภทสินค้า',
  specification: 'สเปก',
  unit: 'หน่วย',
  unit_price: 'ราคา/หน่วย',
  quantity: 'จำนวนคงเหลือ',
  min_stock: 'สต็อกขั้นต่ำ',
  supplier: 'ผู้ขาย',
  location: 'ที่เก็บ',
  note: 'หมายเหตุ',
}

const FIELDS = Object.keys(FIELD_LABELS) as Field[]

// ชื่อคอลัมน์ที่พบบ่อย → ฟิลด์ระบบ
const ALIASES: Record<string, Field> = {
  code: 'code', 'รหัส': 'code', 'รหัสสินค้า': 'code', 'item code': 'code', 'part no': 'code', 'partno': 'code',
  name: 'name', 'ชื่อ': 'name', 'ชื่อสินค้า': 'name', 'item name': 'name', 'description': 'name',
  category: 'category', 'ประเภท': 'category', 'ประเภทสินค้า': 'category',
  specification: 'specification', 'สเปก': 'specification', 'spec': 'specification',
  unit: 'unit', 'หน่วย': 'unit',
  unit_price: 'unit_price', 'ราคา': 'unit_price', 'ราคา/หน่วย': 'unit_price', 'price': 'unit_price', 'unit price': 'unit_price',
  quantity: 'quantity', 'จำนวน': 'quantity', 'คงเหลือ': 'quantity', 'qty': 'quantity', 'stock': 'quantity',
  min_stock: 'min_stock', 'ขั้นต่ำ': 'min_stock', 'min': 'min_stock', 'min stock': 'min_stock', 'reorder': 'min_stock',
  supplier: 'supplier', 'ผู้ขาย': 'supplier', 'vendor': 'supplier',
  location: 'location', 'ที่เก็บ': 'location',
  note: 'note', 'หมายเหตุ': 'note', 'remark': 'note',
}

function normHeader(h: string): string {
  return String(h ?? '').replace(/^\uFEFF/, '').trim().toLowerCase()
}

function autoMap(headers: string[]): Record<string, Field | ''> {
  const m: Record<string, Field | ''> = {}
  for (const h of headers) {
    const key = normHeader(h)
    m[h] = ALIASES[key] ?? ''
  }
  return m
}

function toNumber(v: unknown): number {
  if (v === null || v === undefined || v === '') return 0
  const n = Number(String(v).replace(/,/g, '').trim())
  return isNaN(n) ? 0 : n
}

export default function ImportModal({ onClose, onDone }: Props) {
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [mapping, setMapping] = useState<Record<string, Field | ''>>({})
  const [fileName, setFileName] = useState('')
  const [parseError, setParseError] = useState('')
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState('')
  const [result, setResult] = useState('')

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setParseError('')
    setResult('')
    setRows([])
    setHeaders([])
    setFileName(file.name)
    try {
      const buf = await file.arrayBuffer()
      const name = file.name.toLowerCase()
      let wb: XLSX.WorkBook
      if (name.endsWith('.csv') || name.endsWith('.txt')) {
        // รองรับทั้ง UTF-8 (มี/ไม่มี BOM) และ Windows-874/TIS-620 ของไฟล์เก่า
        let text = ''
        const bytes = new Uint8Array(buf)
        if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
          text = new TextDecoder('utf-8').decode(buf.slice(3))
        } else {
          try {
            text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
          } catch {
            text = new TextDecoder('windows-874').decode(buf)
          }
        }
        wb = XLSX.read(text, { type: 'string' })
      } else {
        wb = XLSX.read(buf, { type: 'array' })
      }
      const sheetName = wb.SheetNames[0]
      const sheet = wb.Sheets[sheetName]
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
      if (json.length === 0) {
        setParseError('ไม่พบข้อมูลในไฟล์')
        return
      }
      // ลบ BOM / ช่องว่างหัวตาราง (Excel CSV มักมี BOM ทำให้ map ไม่ตรง)
      const cleaned = json.map((row) => {
        const out: Record<string, unknown> = {}
        for (const k of Object.keys(row)) {
          out[k.replace(/^\uFEFF/, '').trim()] = row[k]
        }
        return out
      })
      const hs = Object.keys(cleaned[0])
      setHeaders(hs)
      setRows(cleaned)
      setMapping(autoMap(hs))
    } catch (err) {
      setParseError('อ่านไฟล์ไม่สำเร็จ: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  const setMap = (header: string, field: Field | '') => {
    setMapping((prev) => ({ ...prev, [header]: field }))
  }

  const usedFields = new Set(Object.values(mapping).filter(Boolean))

  const importData = async () => {
    setParseError('')
    setResult('')
    // ตรวจสอบ mapping จำเป็น
    const codeHeader = Object.keys(mapping).find((h) => mapping[h] === 'code')
    const nameHeader = Object.keys(mapping).find((h) => mapping[h] === 'name')
    if (!codeHeader || !nameHeader) {
      setParseError('ต้อง map คอลัมน์ "รหัสสินค้า" และ "ชื่อสินค้า" อย่างน้อย')
      return
    }

    setImporting(true)
    setProgress('กำลังเตรียมข้อมูล...')

    // แปลงแถว → product payload
    const payloads: Record<string, unknown>[] = []
    const skipped: string[] = []
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const code = String(r[codeHeader] ?? '').trim()
      const name = String(r[nameHeader] ?? '').trim()
      if (!code || !name) {
        skipped.push(`แถว ${i + 2}: ไม่มีรหัสหรือชื่อ`)
        continue
      }
      const p: Record<string, unknown> = { code, name }
      for (const h of headers) {
        const f = mapping[h]
        if (!f || f === 'code' || f === 'name') continue
        const v = r[h]
        if (f === 'unit_price' || f === 'quantity' || f === 'min_stock') {
          p[f] = toNumber(v)
        } else {
          p[f] = String(v ?? '').trim()
        }
      }
      // default ถ้าไม่ map
      if (p.category === undefined) p.category = ''
      if (p.unit_price === undefined) p.unit_price = 0
      if (p.quantity === undefined) p.quantity = 0
      if (p.min_stock === undefined) p.min_stock = 0
      payloads.push(p)
    }

    setProgress(`กำลังนำเข้า ${payloads.length} รายการ (ข้าม ${skipped.length})...`)

    let inserted = 0
    let updated = 0
    const errors: string[] = []
    const BATCH = 500
    for (let i = 0; i < payloads.length; i += BATCH) {
      const batch = payloads.slice(i, i + BATCH)
      const { error } = await supabase
        .from('products')
        .upsert(batch, { onConflict: 'code' })
      if (error) {
        errors.push(`ชุด ${i + 1}–${i + batch.length}: ${error.message}`)
      } else {
        // ไม่รู้แน่ชัดว่า insert หรือ update; นับเป็นประมวลผล
        inserted += batch.length
      }
      setProgress(`ประมวลผล ${Math.min(i + BATCH, payloads.length)} / ${payloads.length}`)
    }

    setImporting(false)
    const parts = [`ประมวลผล ${inserted} รายการสำเร็จ`]
    if (skipped.length) parts.push(`ข้าม ${skipped.length} รายการ`)
    if (errors.length) parts.push(`ข้อผิดพลาด ${errors.length} ชุด: ${errors.join('; ')}`)
    if (skipped.length) parts.push(`(ตัวอย่างข้าม: ${skipped.slice(0, 5).join(', ')})`)
    setResult(parts.join('\n'))
    if (errors.length === 0 && payloads.length > 0) {
      onDone()
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 760 }}>
        <div className="modal-head">
          <h3>นำเข้าข้อมูลสินค้าจากไฟล์</h3>
          <button type="button" className="icon-btn" onClick={onClose}>✕</button>
        </div>

        <p className="muted small">
          รองรับ .csv, .xlsx, .xls, .xlsb ต้องมีแถวหัวตาราง (header) ระบบจะอัพเดทสินค้าตามรหัส (ถ้ามีอยู่แล้วจะอัพเดท ถ้ายังไม่มีจะเพิ่มใหม่)
        </p>

        <label className="field">
          <span>เลือกไฟล์</span>
          <input type="file" accept=".csv,.xlsx,.xls,.xlsb,.txt" onChange={handleFile} />
        </label>

        {fileName && <p className="small">ไฟล์: {fileName} — {formatNumber(rows.length)} แถว</p>}

        {parseError && <div className="alert alert-error">{parseError}</div>}

        {rows.length > 0 && (
          <>
            <div className="panel" style={{ padding: 10 }}>
              <h4 className="small" style={{ marginBottom: 6 }}>จับคู่คอลัมน์</h4>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>คอลัมน์ในไฟล์</th>
                      <th>ตัวอย่างค่า</th>
                      <th>ฟิลด์ระบบ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {headers.map((h) => (
                      <tr key={h}>
                        <td className="mono small">{h}</td>
                        <td className="small muted" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {String(rows[0]?.[h] ?? '')}
                        </td>
                        <td>
                          <select
                            value={mapping[h] ?? ''}
                            onChange={(e) => setMap(h, e.target.value as Field | '')}
                          >
                            <option value="">— ไม่ใช้ —</option>
                            {FIELDS.map((f) => (
                              <option key={f} value={f} disabled={usedFields.has(f) && mapping[h] !== f}>
                                {FIELD_LABELS[f]}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel" style={{ padding: 10 }}>
              <h4 className="small" style={{ marginBottom: 6 }}>ตัวอย่าง 5 แถวแรก</h4>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {headers.map((h) => <th key={h} className="small">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((r, i) => (
                      <tr key={i}>
                        {headers.map((h) => (
                          <td key={h} className="small" style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {String(r[h] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {progress && <div className="alert alert-info">{progress}</div>}
        {result && <div className="alert alert-info" style={{ whiteSpace: 'pre-line' }}>{result}</div>}

        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose} disabled={importing}>
            ปิด
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={importData}
            disabled={importing || rows.length === 0}
          >
            {importing ? 'กำลังนำเข้า...' : 'นำเข้าข้อมูล'}
          </button>
        </div>
      </div>
    </div>
  )
}