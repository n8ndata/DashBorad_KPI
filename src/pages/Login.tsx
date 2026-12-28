import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

const ADMIN_EMAIL = 'sarawut193543@gmail.com'

// Change this one line to switch the admin account

export default function Login() {
  const [mode, setMode] = useState<'login' | 'register' | 'admin'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setInfo('')
    setBusy(true)
    try {
      if (mode === 'admin') {
        const { error } = await supabase.auth.signInWithPassword({ email: ADMIN_EMAIL, password })
        if (error) throw error
      } else if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } },
        })
        if (error) throw error
        if (!data.session) {
          setInfo('สมัครแล้ว กรุณายืนยันอีเมลผ่านลิงก์ที่ส่งไป จากนั้นรอผู้ดูแลอนุมัติ')
        } else {
          setInfo('สมัครแล้ว รอผู้ดูแลอนุมัติ')
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center-page">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-head">
          <span className="brand-mark">สต็อก</span>
          <h1>ระบบคลังพัสดุโรงงาน</h1>
          <p className="muted">เข้าสู่ระบบเพื่อบันทึกรับเข้า เบิกออก และดูสต็อก</p>
        </div>

        <div className="row-actions" style={{ justifyContent: 'center', marginBottom: 12 }}>
          <button type="button" className={`btn ${mode === 'login' ? 'btn-primary' : ''}`} onClick={() => setMode('login')}>
            เข้าสู่ระบบปกติ
          </button>
          <button type="button" className={`btn ${mode === 'admin' ? 'btn-primary' : ''}`} onClick={() => setMode('admin')}>
            Admin
          </button>
        </div>

        {mode === 'admin' && (
          <div className="alert alert-info">
            โหมด Admin ชื่อผู้ใช้: <code>{ADMIN_EMAIL}</code>
          </div>
        )}

        {mode === 'admin' ? (
          <label className="field">
            <span>รหัสผ่าน (Admin)</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              autoFocus
              required
            />
          </label>
        ) : (
          <>
            {mode === 'register' && (
              <label className="field">
                <span>ชื่อ-นามสกุล</span>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="เช่น สมชาย ใจดี" required />
              </label>
            )}
            <label className="field">
              <span>อีเมล</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field">
              <span>รหัสผ่าน</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
            </label>
          </>
        )}

        {error && <div className="alert alert-error">{error}</div>}
        {info && <div className="alert alert-info">{info}</div>}

        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'กำลังทำงาน...' : mode === 'admin' ? 'เข้าสู่ระบบ Admin' : mode === 'login' ? 'เข้าสู่ระบบ' : 'สมัครสมาชิก'}
        </button>

        <p className="switch-line">
          {mode === 'login' ? (
            <>
              ยังไม่มีบัญชี?{' '}
              <button type="button" className="link" onClick={() => setMode('register')}>
                สมัครสมาชิก
              </button>
            </>
          ) : mode === 'register' ? (
            <>
              มีบัญชีแล้ว?{' '}
              <button type="button" className="link" onClick={() => setMode('login')}>
                เข้าสู่ระบบ
              </button>
            </>
          ) : (
            <button type="button" className="link" onClick={() => setMode('login')}>
              เข้าสู่ระบบปกติ
            </button>
          )}
        </p>
        {mode === 'register' && (
          <p className="muted small">คนแรกที่สมัครได้เป็นผู้ดูแลคลังทันที คนถัดไปรอผู้ดูแลอนุมัติ</p>
        )}
      </form>
    </div>
  )
}