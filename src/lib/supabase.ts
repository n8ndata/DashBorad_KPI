import { createClient } from '@supabase/supabase-js'

// Public Supabase project config: Vite .env overrides these for local/custom builds.
// Publishable/anon keys are intended for browser clients; protect all data with RLS.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || 'https://cmgzedsxsfsmnvikdviq.supabase.co'
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || 'sb_publishable_uaMxHEEaqosdQ7PTzch9Ug_4OEgeqNv'

export const isConfigured = Boolean(url && anonKey)

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
})
