import { supabase } from './supabase'

export interface AuthUser {
  id: string
  email?: string
  encrypted_password?: string | null
  email_confirmed_at?: string | null
  last_sign_in_at?: string | null
  created_at?: string | null
  full_name?: string
  role?: string
  profile_email?: string
}

export type AdminResult<T> = { data: T; error: string }

/** True เมื่อ Edge Function `admin-users` ถูก deploy และตอบกลับสำเร็จ */
export let adminApiReady = false
let adminApiUnavailable = false

const NOT_DEPLOYED_MSG =
  'ยังไม่ได้ deploy Supabase Edge Function `admin-users` (ตรวจสอบการ deploy และ SUPABASE_SERVICE_ROLE_KEY ฝั่งเซิร์ฟเวอร์)'

export function setAdminApiReady(value: boolean) {
  adminApiReady = value
}

async function invokeAdmin(body: Record<string, unknown>): Promise<{ data: any; error: string }> {
  if (adminApiUnavailable) return { data: null, error: NOT_DEPLOYED_MSG }

  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    const ctx = (error as any)?.context
    if (ctx && typeof ctx.json === 'function') {
      try {
        const j = await ctx.json()
        if (j?.error) return { data: null, error: String(j.error) }
      } catch {
        /* ignore */
      }
    }
    const raw = error.message || String(error)
    if (/Failed to send a request|NOT_FOUND|404|FunctionsHttpError|CORS|ERR_FAILED/i.test(raw)) {
      adminApiUnavailable = true
      return { data: null, error: NOT_DEPLOYED_MSG }
    }
    return { data: null, error: raw }
  }
  if (data?.error) return { data: null, error: String(data.error) }
  setAdminApiReady(true)
  return { data, error: '' }
}

export async function listAdminUsers(): Promise<AdminResult<AuthUser[]>> {
  const { data, error } = await invokeAdmin({ action: 'list' })
  if (error) {
    setAdminApiReady(false)
    return { data: [], error }
  }
  const users = Array.isArray(data?.data) ? (data.data as AuthUser[]) : []
  return { data: users, error: '' }
}

export async function updateAdminUser(
  id: string,
  patch: { email?: string; password?: string; role?: 'admin' | 'keeper' | 'staff' | 'pending' },
): Promise<AdminResult<AuthUser>> {
  if (patch.password) {
    const { error } = await invokeAdmin({ action: 'update_password', id, password: patch.password })
    if (error) return { data: {} as AuthUser, error }
  }
  if (patch.role) {
    const { error } = await invokeAdmin({ action: 'update_role', id, role: patch.role })
    if (error) return { data: {} as AuthUser, error }
  }
  return { data: {} as AuthUser, error: '' }
}

export async function deleteAdminUser(id: string): Promise<AdminResult<boolean>> {
  const { error } = await invokeAdmin({ action: 'delete_user', id })
  if (error) return { data: false, error }
  return { data: true, error: '' }
}

export async function resetPasswordEmail(email: string): Promise<AdminResult<boolean>> {
  const { error } = await supabase.auth.resetPasswordForEmail(email)
  if (error) return { data: false, error: error.message }
  return { data: true, error: '' }
}
