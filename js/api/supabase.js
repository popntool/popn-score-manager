import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js?v=20261231006";

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_URL.startsWith("https://"));
export const db = isConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export function requireDb() {
  if (!db) throw new Error("Supabaseが未設定です。");
  return db;
}

const PAGE_ROWS = 1000;
// Reads every row of a query, 1000 at a time (the API limit). `buildQuery` must return a fresh query.
export async function fetchAllRows(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await buildQuery().range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_ROWS) return rows;
  }
}

export const isMissingTable = (error) => ["42P01", "PGRST205"].includes(String(error?.code || ""));
