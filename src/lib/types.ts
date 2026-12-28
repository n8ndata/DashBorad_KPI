export type Role = 'admin' | 'keeper' | 'staff' | 'pending'

export interface Profile {
  user_id: string
  full_name: string
  email?: string
  role: Role
  created_at: string
}

export interface Product {
  id: string
  code: string
  name: string
  category: string
  specification: string
  unit: string
  unit_price: number
  quantity: number
  min_stock: number
  supplier: string
  location: string
  updated_at: string
  note: string
}

export interface Transaction {
  id: number
  tx_no: string
  tx_datetime: string
  product_id: string
  code: string
  name: string
  tx_type: 'IN' | 'OUT'
  qty_before: number
  qty_change: number
  qty_after: number
  unit_price: number
  total_value: number
  staff: string
  note: string
}

export const roleLabel: Record<Role, string> = {
  admin: 'ผู้ดูแลระบบ',
  keeper: 'ผู้ดูแลคลัง (สินค้า/รายรับ-รายจ่าย)',
  staff: 'พนักงาน',
  pending: 'รออนุมัติ',
}

export const txTypeLabel: Record<'IN' | 'OUT', string> = {
  IN: 'เพิ่มเข้าคลัง',
  OUT: 'เบิกออก',
}

export const formatNumber = (n: number, digits = 0) =>
  n.toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export const formatMoney = (n: number) =>
  n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
