import { supabase } from '@/lib/supabase';
import { requireUserId } from '@/lib/auth';

export interface UserSettings {
  displayName: string;
  cycleStartDay: number;
}

export const DEFAULT_SETTINGS: UserSettings = { displayName: '', cycleStartDay: 1 };

interface DbSettings {
  display_name: string | null;
  cycle_start_day: number | null;
}

export const settingsService = {
  async get(): Promise<UserSettings> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('user_settings')
      .select('display_name, cycle_start_day')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    const row = data as DbSettings | null;
    return {
      displayName: row?.display_name ?? '',
      cycleStartDay: row?.cycle_start_day ?? 1,
    };
  },

  // Saves only the name. The start day, if already set, is left alone.
  async saveName(displayName: string): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase.from('user_settings').upsert(
      {
        user_id: userId,
        display_name: displayName.trim() || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    if (error) throw error;
  },
};