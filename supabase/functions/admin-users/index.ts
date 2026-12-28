import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { persistSession: false },
})

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

interface AdminActionRequest {
  action: 'list' | 'update_password' | 'update_role' | 'delete_user'
  id?: string
  password?: string
  role?: 'admin' | 'keeper' | 'staff' | 'pending'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ error: 'missing or invalid authorization header' }, 401)
    }

    const token = authHeader.replace('Bearer ', '')
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !user) {
      return json({ error: 'invalid authentication token' }, 401)
    }

    const { data: callerProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('user_id', user.id)
      .single()

    if (profileError || callerProfile?.role !== 'admin') {
      return json({ error: 'unauthorized: admin privileges required' }, 403)
    }

    const body: AdminActionRequest = await req.json()

    switch (body.action) {
      case 'list': {
        const { data, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
        if (error) return json({ error: 'list users failed: ' + error.message }, 500)

        const { data: profiles, error: pError } = await supabaseAdmin
          .from('profiles')
          .select('user_id, full_name, role, email, created_at')
        if (pError) return json({ error: 'profiles query failed: ' + pError.message }, 500)

        const profileMap = new Map(
          (profiles ?? []).map((p: any) => [p.user_id, p]),
        )

        const merged = (data?.users ?? []).map((u: any) => {
          const p = profileMap.get(u.id)
          return {
            id: u.id,
            email: u.email ?? p?.email ?? '',
            encrypted_password: u.encrypted_password ?? null,
            email_confirmed_at: u.email_confirmed_at ?? null,
            last_sign_in_at: u.last_sign_in_at ?? null,
            created_at: u.created_at ?? p?.created_at ?? null,
            full_name: p?.full_name ?? '',
            role: p?.role ?? 'pending',
            profile_email: p?.email ?? '',
          }
        })

        // Include profiles that exist without an auth user record (orphans)
        for (const p of profiles ?? []) {
          if (!(data?.users ?? []).some((u: any) => u.id === p.user_id)) {
            merged.push({
              id: p.user_id,
              email: p.email ?? '',
              encrypted_password: null,
              email_confirmed_at: null,
              last_sign_in_at: null,
              created_at: p.created_at ?? null,
              full_name: p.full_name ?? '',
              role: p.role ?? 'pending',
              profile_email: p.email ?? '',
            })
          }
        }

        return json({ data: merged })
      }

      case 'update_role': {
        const { id, role } = body
        const allowedRoles = ['admin', 'keeper', 'staff', 'pending']
        if (!id || !role || !allowedRoles.includes(role)) {
          return json({ error: 'id and a valid role are required' }, 400)
        }
        if (id === user.id && role !== 'admin') {
          return json({ error: 'cannot remove your own admin privileges' }, 400)
        }

        const { data: target, error: targetError } = await supabaseAdmin
          .from('profiles')
          .select('user_id, role')
          .eq('user_id', id)
          .maybeSingle()
        if (targetError) return json({ error: 'load target profile failed: ' + targetError.message }, 500)
        if (!target) return json({ error: 'target profile not found' }, 404)

        if (target.role === 'admin' && role !== 'admin') {
          const { count, error: countError } = await supabaseAdmin
            .from('profiles')
            .select('user_id', { count: 'exact', head: true })
            .eq('role', 'admin')
          if (countError) return json({ error: 'check admin count failed: ' + countError.message }, 500)
          if ((count ?? 0) <= 1) return json({ error: 'cannot demote the last administrator' }, 409)
        }

        const { error: updateError } = await supabaseAdmin
          .from('profiles')
          .update({ role })
          .eq('user_id', id)
        if (updateError) return json({ error: 'update role failed: ' + updateError.message }, 500)
        return json({ success: true, id, role })
      }

      case 'update_password': {
        const { id, password } = body
        if (!id || !password) return json({ error: 'id and password are required' }, 400)
        if (password.length < 6) return json({ error: 'password must be at least 6 characters' }, 400)

        const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password })
        if (error) return json({ error: 'update password failed: ' + error.message }, 500)
        return json({ success: true })
      }

      case 'delete_user': {
        const { id } = body
        if (!id) return json({ error: 'id is required' }, 400)
        if (id === user.id) return json({ error: 'cannot delete your own account' }, 400)

        const { error } = await supabaseAdmin.auth.admin.deleteUser(id)
        if (error) return json({ error: 'delete user failed: ' + error.message }, 500)

        // Also remove profile row (cascade may handle it, but be safe)
        await supabaseAdmin.from('profiles').delete().eq('user_id', id)
        return json({ success: true })
      }

      default:
        return json({ error: 'unknown action' }, 400)
    }
  } catch (e) {
    console.error('admin-users function error:', e)
    return json({ error: 'internal server error' }, 500)
  }
})
