

import { createClient } from '@supabase/supabase-js';

// Get Supabase credentials from the .env file
const url = import.meta.env.VITE_SUPABASE_URL || 'https://bymbakniohsfkpcwaxcq.supabase.co';
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_zvMeqdjHgk---qnnsD7dNg_f9eVcgXQ';

// Check Supabase configuration
export const isSupabaseConfigured = Boolean(
  url &&
  key &&
  url.startsWith('https://')
);

// Initialize Supabase client
export const supabase = isSupabaseConfigured
  ? createClient(url, key)
  : null;
