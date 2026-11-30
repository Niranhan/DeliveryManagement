import { supabase } from '@/lib/supabase';

// The user id is remembered in memory after the first lookup and refreshed
// whenever the login changes (sign in, sign out, token refresh). The
// database still checks the login token on every request, so this does not
// weaken security. It only avoids asking the server "who is logged in?"
// before every single action.
let cachedUserId: string | null = null;

supabase.auth.onAuthStateChange((_event, session) => {
  cachedUserId = session?.user?.id ?? null;
});

export async function requireUserId(): Promise<string> {
  if (cachedUserId) return cachedUserId;

  // getSession() reads the saved login from the device (no network call).
  const { data, error } = await supabase.auth.getSession();
  const id = data.session?.user?.id;
  if (error || !id) {
    throw new Error('Not authenticated');
  }
  cachedUserId = id;
  return id;
}