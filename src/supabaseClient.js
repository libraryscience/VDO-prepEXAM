import { createClient } from '@supabase/supabase-js'

const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = key ? createClient('https://kbkgroctjjsetdfyaruv.supabase.co', key) : null
