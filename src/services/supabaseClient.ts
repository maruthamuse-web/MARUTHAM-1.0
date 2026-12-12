import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function normalizeSupabaseUrl(url?: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}.supabase.co`;
}

const envObj = (import.meta as { env?: Record<string, string | undefined> })?.env || {};
const rawUrl = envObj.VITE_SUPABASE_URL?.trim() || "";
const normalizedUrl = normalizeSupabaseUrl(rawUrl);
const rawKey = envObj.VITE_SUPABASE_ANON_KEY?.trim() || "";

export const isSupabaseConfigured = Boolean(normalizedUrl && rawKey.length > 0);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(normalizedUrl, rawKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

