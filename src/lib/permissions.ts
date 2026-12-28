import type { Role } from './types'

// ขอบเขตสิทธิ์: แยก admin (ผู้ดูแลคลัง) กับ staff (พนักงาน) ให้ชัดเจน
export type Capability =
  | 'dashboard.view'
  | 'product.view'
  | 'product.create' // เพิ่มรายการสินค้าใหม่
  | 'product.manage' // แก้ไข/ลบ/นำเข้าสินค้า
  | 'transaction.create' // รับเข้า/เบิกออกสำหรับ Admin และผู้ดูแลคลัง
  | 'transaction.withdraw' // เบิกออกสำหรับพนักงาน
  | 'transaction.view'
  | 'user.manage'
  | 'kpi.view' // สรุปรายงาน KPI สำหรับผู้บริหาร

const MATRIX: Record<Role, Capability[]> = {
  // Admin และผู้ดูแลคลังใช้ระบบได้ทุกส่วน ยกเว้นสิทธิ์จัดการผู้ใช้ที่เป็นของ Admin เท่านั้น
  admin: [
    'dashboard.view', 'product.view', 'product.create', 'product.manage',
    'transaction.create', 'transaction.view', 'user.manage', 'kpi.view',
  ],
  keeper: [
    'dashboard.view', 'product.view', 'product.create', 'product.manage',
    'transaction.create', 'transaction.view', 'kpi.view',
  ],
  // พนักงานดูข้อมูลและเบิกสินค้าออกได้เท่านั้น
  staff: ['dashboard.view', 'product.view', 'transaction.view', 'transaction.withdraw'],
  pending: [],
}

export function can(role: Role | undefined | null, cap: Capability): boolean {
  if (!role) return false
  return MATRIX[role]?.includes(cap) ?? false
}

export function isAdmin(role: Role | undefined | null): boolean {
  return role === 'admin'
}

// Admin และผู้ดูแลคลังจัดการข้อมูลสินค้าได้
export function canManageProducts(role: Role | undefined | null): boolean {
  return role === 'admin' || role === 'keeper'
}