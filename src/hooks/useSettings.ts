import { useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsService, DEFAULT_SETTINGS } from '@/services/settingsService';
import type { UserSettings } from '@/services/settingsService';

export function useSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsService.get(),
    staleTime: 5 * 60_000,
  });
  const settings: UserSettings = query.data ?? DEFAULT_SETTINGS;

  const saveName = async (name: string) => {
    const trimmed = name.trim();
    await settingsService.saveName(trimmed);
    const existing = queryClient.getQueryData<UserSettings>(['settings']);
    if (existing) {
      queryClient.setQueryData<UserSettings>(['settings'], { ...existing, displayName: trimmed });
    } else {
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
    }
  };

  return { settings, loading: query.isLoading, saveName };
}