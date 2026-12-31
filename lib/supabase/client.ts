import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readPublicEnvironment } from "@/lib/env";

let client: SupabaseClient | null = null;
let guestSessionPromise: Promise<void> | null = null;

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

// Timing out a caller must not start a second anonymous sign-in. Keep the
// underlying attempt shared until the SDK settles it.
export async function ensureGuestSession(supabase: SupabaseClient): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      resolveGuestSession(supabase),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Session timeout")), 10000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveGuestSession(supabase: SupabaseClient): Promise<void> {
  if (guestSessionPromise) return guestSessionPromise;
  guestSessionPromise = (async () => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (data.session) return;
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
  })();
  try {
    await guestSessionPromise;
  } finally {
    guestSessionPromise = null;
  }
}
