import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readPublicEnvironment } from "@/lib/env";

let client: SupabaseClient | null = null;

/** Browser client. Persists the anonymous guest session so refresh keeps the same identity. */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const env = readPublicEnvironment({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  } as unknown as NodeJS.ProcessEnv);
  client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  return client;
}

export async function ensureGuestSession(supabase: SupabaseClient): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (data.session) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
}
