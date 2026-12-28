import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { formatDateTime, roleLabel, type Profile, type Role } from '../lib/types'
import {
  adminApiReady,
  deleteAdminUser,
  listAdminUsers,
  resetPasswordEmail,
  updateAdminUser,
  type AuthUser,
} from '../lib/users'

interface Props {
  currentUserId: string
}

interface Row {
  id: string
  email: string
  name: string
  role: Role
  hasPassword: boolean
  emailConfirmed: string | null
  lastSignInAt: string | null
  createdAt: string | null
}

const emptyPassword = { next: '', again: '' }

export default function Users({ currentUserId }: Props) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [passwordFor, setPasswordFor] = useState<Row | null>(null)
  const [passwordForm, setPasswordForm] = useState(emptyPassword)
  const [savingPassword, setSavingPassword] = useState(false)
  const [roleFor, setRoleFor] = useState<Row | null>(null)
  const [selectedRole, setSelectedRole] = useState<Role>('staff')
  const [savingRole, setSavingRole] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [directAdminApi, setDirectAdminApi] = useState(false)

  const load = async () => {
    setLoading(true)
    setError('')
    setInfo('')

    // Try the admin edge function first (has full auth.users info)
    const { data: users, error: usersError } = await listAdminUsers()
    setDirectAdminApi(adminApiReady)

    if (!usersError && users.length > 0) {
      const merged: Row[] = users.map((u: AuthUser) => ({
        id: u.id,
        email: u.email || u.profile_email || '(ไม่มีอีเมล)',
        name: u.full_name || '',
        role: (u.role as Role) ?? 'pending',
        // Supabase GoTrue v2 ไม่ส่ง encrypted_password กลับมา จึงอนุมานจากสถานะบัญชีที่ยืนยัน/เคยเข้าใช้แล้ว
        hasPassword: Boolean(u.encrypted_password || u.email_confirmed_at || u.last_sign_in_at),
        emailConfirmed: u.email_confirmed_at ?? null,
        lastSignInAt: u.last_sign_in_at ?? null,
        createdAt: u.created_at ?? null,
      }))
      setRows(merged)
      setLoading(false)
      return
    }

    // Fallback: load from profiles table directly (works with anon key + RLS)
    const { data: profiles, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at')

    if (profileError) {
      console.error('profiles error', profileError)
      setError('โหลดรายชื่อผู้ใช้ไม่สำเร็จ: ' + profileError.message)
      if (usersError) setInfo('หมายเหตุ: โหลดข้อมูลผ่าน Admin API ไม่สำเร็จด้วย: ' + usersError)
      setRows([])
      setLoading(false)
      return
    }

    const mapped = (profiles ?? []).map((p: Profile) => ({
      id: p.user_id,
      email: p.email || '(ไม่มีอีเมล)',
      name: p.full_name || '(ไม่มีชื่อ)',
      role: p.role,
      hasPassword: false,
      emailConfirmed: null,
      lastSignInAt: null,
      createdAt: p.created_at || null,
    }))
    setRows(mapped)

    if (usersError) {
      setInfo(
        'แสดงรายชื่อจากตาราง profiles (ยังไม่ได้ deploy Edge Function `admin-users` จึงยังไม่แสดงสถานะรหัสผ่าน/ลบบัญชีโดยตรง — ใช้ "ส่งลิงก์รีเซ็ต" เพื่อให้ผู้ใช้ตั้งรหัสผ่านใหม่ได้ทันที)',
      )
    } else if (mapped.length === 0) {
      setInfo('ยังไม่มีบัญชีในระบบ ตรวจสอบว่ามีการสมัครเข้าระบบหรือไม่')
    }

    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  const openPassword = (r: Row) => {
    setError('')
    setInfo('')
    setPasswordFor(r)
    setPasswordForm(emptyPassword)
  }

  const closePassword = () => {
    setPasswordFor(null)
    setPasswordForm(emptyPassword)
  }

  const savePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!passwordFor) return
    setError('')
    setInfo('')
    if (passwordForm.next.length < 6) {
      setError('รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร')
      return
    }
    if (passwordForm.next !== passwordForm.again) {
      setError('รหัสผ่านใหม่และยืนยันไม่ตรงกัน')
      return
    }
    setSavingPassword(true)
    const { error: saveError } = await updateAdminUser(passwordFor.id, { password: passwordForm.next })
    setSavingPassword(false)
    if (saveError) {
      setError('เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + saveError)
      return
    }
    setInfo('เปลี่ยนรหัสผ่านแล้ว ผู้ใช้คนนี้ต้องเข้าระบบใหม่')
    closePassword()
    load()
  }

  const sendReset = async (r: Row) => {
    setError('')
    setInfo('')
    if (!r.email.includes('@')) {
      setError('บัญชีนี้ไม่มีอีเมลที่ใช้ได้')
      return
    }
    setSavingPassword(true)
    const { error: resetError } = await resetPasswordEmail(r.email)
    setSavingPassword(false)
    if (resetError) setError('ส่งลิงก์รีเซ็ตไม่สำเร็จ: ' + resetError)
    else {
      setInfo(`ส่งลิงก์ตั้งรหัสผ่านใหม่ไปยัง ${r.email} แล้ว (ผู้ใช้ต้องกดลิงก์ในอีเมลเพื่อตั้งรหัสผ่าน)`)
      closePassword()
    }
  }

  const openRole = (r: Row) => {
    setError('')
    setInfo('')
    setRoleFor(r)
    setSelectedRole(r.role === 'pending' ? 'staff' : r.role)
  }

  const closeRole = () => {
    setRoleFor(null)
  }

  const saveRole = async (e: FormEvent) => {
    e.preventDefault()
    if (!roleFor || roleFor.id === currentUserId) return
    setError('')
    setInfo('')
    setSavingRole(true)
    if (!directAdminApi) {
      setSavingRole(false)
      setError('เปลี่ยนสิทธิ์ไม่ได้: ต้องเชื่อมต่อ Supabase Edge Function `admin-users` เวอร์ชันที่รองรับ update_role ก่อน กรุณาติดต่อผู้ดูแลระบบ')
      return
    }
    const { error: roleError } = await updateAdminUser(roleFor.id, { role: selectedRole })
    setSavingRole(false)
    if (roleError) {
      setError('อนุมัติ/เปลี่ยนสิทธิ์ไม่สำเร็จ: ' + roleError)
      return
    }
    const target = roleFor
    const newRole = selectedRole
    setRows((prev) => prev.map((x) => (x.id === target.id ? { ...x, role: newRole } : x)))
    setInfo(
      `${target.role === 'pending' ? 'อนุมัติสิทธิ์' : 'เปลี่ยนสิทธิ์'}ให้ ${target.name || target.email} เป็น "${roleLabel[newRole]}" แล้ว (ผู้ใช้ควรรีเฟรชหน้าเว็บเพื่อรับสิทธิ์ใหม่)`,
    )
    closeRole()
  }

  const remove = async (r: Row) => {
    if (r.id === currentUserId) {
      setError('คุณไม่สามารถลบบัญชีของตัวเองได้')
      return
    }
    if (!confirm(`ลบบัญชี ${r.email} ออกจากระบบหรือไม่? ประวัติการเคลื่อนไหวยังอยู่`)) return
    setDeletingId(r.id)
    setError('')
    setInfo('')
    const { error: deleteError } = await deleteAdminUser(r.id)
    setDeletingId(null)
    if (deleteError) {
      setError('ลบบัญชีไม่สำเร็จ: ' + deleteError)
      return
    }
    setRows((prev) => prev.filter((x) => x.id !== r.id))
    setInfo(`ลบบัญชี ${r.email} แล้ว`)
  }

  return (
    <div className="stack">
      <div className="section-head">
        <h2>ผู้ใช้งานและรหัสผ่าน</h2>
        <button className="btn" onClick={load} disabled={loading}>
          รีเฟรช
        </button>
      </div>

      <div className="alert alert-info">
        หน้านี้สำหรับ <strong>ผู้ดูแลระบบ</strong> เท่านั้น แสดงชื่อ-นามสกุล อีเมล สิทธิ์ และสถานะรหัสผ่าน
        (ระบบไม่แสดงรหัสผ่านจริง) ใช้ <strong>อนุมัติ/เปลี่ยนสิทธิ์</strong> เพื่อกำหนดบทบาทผู้ใช้, <strong>เปลี่ยนรหัสผ่าน</strong> หรือ{' '}
        <strong>ส่งลิงก์รีเซ็ต</strong> เพื่อให้ผู้ใช้ตั้งรหัสผ่านใหม่
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-info">{info}</div>}

      {loading ? (
        <div className="panel">กำลังโหลด...</div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ชื่อ-นามสกุล</th>
                  <th>อีเมล</th>
                  <th>สิทธิ์</th>
                  <th>รหัสผ่าน</th>
                  <th>เข้าระบบล่าสุด</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.name || '(ไม่มีชื่อ)'}
                      {r.id === currentUserId && <span className="muted small"> (คุณ)</span>}
                    </td>
                    <td className="mono">{r.email}</td>
                    <td>
                      <span className={`badge badge-${r.role}`}>{roleLabel[r.role]}</span>
                    </td>
                    <td>{r.hasPassword ? 'มี' : 'ไม่ทราบ'}</td>
                    <td className="nowrap">
                      {r.lastSignInAt ? formatDateTime(r.lastSignInAt) : 'ยังไม่เคยเข้า / ไม่ทราบ'}
                    </td>
                    <td>
                      <div className="row-actions">
                        {r.id !== currentUserId && (
                          <button
                            className={`btn btn-sm ${r.role === 'pending' ? 'btn-primary' : ''}`}
                            onClick={() => openRole(r)}
                            disabled={savingRole}
                          >
                            {r.role === 'pending' ? 'อนุมัติสิทธิ์' : 'เปลี่ยนสิทธิ์'}
                          </button>
                        )}
                        <button className="btn btn-sm" onClick={() => openPassword(r)}>
                          เปลี่ยนรหัสผ่าน
                        </button>
                        <button className="btn btn-sm" onClick={() => sendReset(r)} disabled={savingPassword}>
                          ส่งลิงก์รีเซ็ต
                        </button>
                        {r.id !== currentUserId && (
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={() => remove(r)}
                            disabled={deletingId === r.id || !directAdminApi}
                            title={!directAdminApi ? 'ต้อง deploy Edge Function `admin-users` ก่อน' : undefined}
                          >
                            ลบบัญชี
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted center">
                      ไม่พบบัญชีใด ๆ — ตรวจสอบว่าตาราง profiles มีข้อมูล และบัญชีที่ล็อกอินเป็น admin
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: 10 }}>
            {directAdminApi
              ? 'เชื่อมต่อ Edge Function `admin-users` แล้ว: แสดงสถานะรหัสผ่าน และเปลี่ยน/ลบบัญชีได้โดยตรง'
              : 'โหมดพื้นฐาน (ไม่ต้อง deploy backend): แสดงรายชื่อจากตาราง profiles และส่งลิงก์ตั้งรหัสผ่านทางอีเมลได้ หากต้องการตั้งรหัสผ่าน/ลบบัญชีโดยตรง ให้ deploy Supabase Edge Function `admin-users` พร้อมตั้ง SUPABASE_SERVICE_ROLE_KEY ฝั่งเซิร์ฟเวอร์เท่านั้น'}
          </p>
        </div>
      )}

      {passwordFor && (
        <div className="modal-backdrop" onClick={closePassword}>
          <form className="modal modal-sm" onClick={(e) => e.stopPropagation()} onSubmit={savePassword}>
            <div className="modal-head">
              <h3>{directAdminApi ? 'เปลี่ยนรหัสผ่าน' : 'ตั้งรหัสผ่านใหม่'}</h3>
              <button type="button" className="icon-btn" onClick={closePassword}>
                ✕
              </button>
            </div>

            {directAdminApi ? (
              <>
                <p className="muted small">กำหนดรหัสผ่านใหม่ให้บัญชีนี้ได้ทันที โดยไม่ต้องใช้อีเมล</p>
                <label className="field">
                  <span>รหัสผ่านใหม่ *</span>
                  <input
                    type="password"
                    value={passwordForm.next}
                    onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
                    minLength={6}
                    autoFocus
                    required
                  />
                </label>
                <label className="field">
                  <span>ยืนยันรหัสผ่านใหม่ *</span>
                  <input
                    type="password"
                    value={passwordForm.again}
                    onChange={(e) => setPasswordForm({ ...passwordForm, again: e.target.value })}
                    minLength={6}
                    required
                  />
                </label>
                {savingPassword && <p className="muted small">กำลังบันทึก...</p>}
                <div className="modal-foot">
                  <button type="button" className="btn" onClick={closePassword}>
                    ยกเลิก
                  </button>
                  <button className="btn btn-primary" disabled={savingPassword}>
                    {savingPassword ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่าน'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="muted small">
                  ยังไม่ได้ deploy Edge Function <code>admin-users</code> จึงยังตั้งรหัสผ่านแทนผู้ใช้โดยตรงไม่ได้
                  ให้ส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลของบัญชีนี้แทนได้เลย
                </p>
                <p className="mono">{passwordFor.email}</p>
                {savingPassword && <p className="muted small">กำลังส่งลิงก์...</p>}
                <div className="modal-foot">
                  <button type="button" className="btn" onClick={closePassword}>
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={savingPassword || !passwordFor.email.includes('@')}
                    onClick={() => sendReset(passwordFor)}
                  >
                    {savingPassword ? 'กำลังส่ง...' : 'ส่งลิงก์รีเซ็ตทางอีเมล'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {roleFor && (
        <div className="modal-backdrop" onClick={closeRole}>
          <form className="modal modal-sm" onClick={(e) => e.stopPropagation()} onSubmit={saveRole}>
            <div className="modal-head">
              <h3>{roleFor.role === 'pending' ? 'อนุมัติสิทธิ์ผู้ใช้' : 'เปลี่ยนสิทธิ์ผู้ใช้'}</h3>
              <button type="button" className="icon-btn" onClick={closeRole}>
                ✕
              </button>
            </div>
            <p className="muted small">
              บัญชี <strong>{roleFor.name || roleFor.email}</strong> ({roleFor.email})
            </p>
            <label className="field">
              <span>กำหนดบทบาท *</span>
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value as Role)}
                autoFocus
              >
                <option value="staff">พนักงาน — ดูข้อมูลได้อย่างเดียว</option>
                <option value="keeper">ผู้ดูแลคลัง — รับเข้า/เบิกออกได้</option>
                <option value="admin">ผู้ดูแลระบบ — จัดการได้ทุกอย่าง รวมถึงอนุมัติผู้ใช้</option>
              </select>
            </label>
            {savingRole && <p className="muted small">กำลังบันทึก...</p>}
            <div className="modal-foot">
              <button type="button" className="btn" onClick={closeRole}>
                ยกเลิก
              </button>
              <button className="btn btn-primary" disabled={savingRole}>
                {savingRole ? 'กำลังบันทึก...' : roleFor.role === 'pending' ? 'อนุมัติสิทธิ์' : 'บันทึกสิทธิ์'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
