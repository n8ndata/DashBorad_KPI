import type { Role } from './types'

// ขอบเขตสิทธิ์: แยก admin (ผู้ดูแลคลัง) กับ staff (พนักงาน) ให้ชัดเจน
export type Capability =
  | 'dashboard.view'
  | 'product.view'
  | 'product.create' // เพิ่มรายการสินค้าใหม่
  | 'product.manage' // แก้ไข/ลบ/นำเข้าสินค้า
  | 'transaction.create' // รับเข้า/เบิกออก
  | 'transaction.view'
  | 'user.manage'
  | 'kpi.view' // สรุปรายงาน KPI สำหรับผู้บริหาร

const MATRIX: Record<Role, Capability[]> = {
  // 1) ผู้ดูแลระบบ: ทำได้ทุกอย่าง (สินค้า รายรับ-รายจ่าย ผู้ใช้ รายงานผู้บริหาร)
  admin: [
    'dashboard.view',
    'product.view',
    'product.manage',
    'transaction.create',
    'transaction.view',
    'user.manage',
    'kpi.view',
  ],
  // 2) ผู้ดูแลคลัง: เพิ่มสินค้าใหม่และรับเข้า/เบิกออกได้ แต่แก้ไข/ลบ/นำเข้าและจัดการผู้ใช้ไม่ได้
  keeper: ['dashboard.view', 'product.view', 'product.create', 'transaction.create', 'transaction.view'],
  // 3) พนักงาน: ดูได้อย่างเดียว
  staff: ['dashboard.view', 'product.view', 'transaction.view'],
  pending: [],
}

export function can(role: Role | undefined | null, cap: Capability): boolean {
  if (!role) return false
  return MATRIX[role]?.includes(cap) ?? false
}

export function isAdmin(role: Role | undefined | null): boolean {
  return role === 'admin'
}

// ผู้ดูแลระบบเท่านั้นที่จัดการสินค้าได้ (ผู้ดูแลคลังและพนักงานดูได้อย่างเดียว)
export function canManageProducts(role: Role | undefined | null): boolean {
  return role === 'admin'
}