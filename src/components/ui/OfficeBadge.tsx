import type { OfficeBadgeState } from '@/types';
import { Building2 } from 'lucide-react';

const config: Record<OfficeBadgeState, { label: string; cls: string }> = {
  pending: { label: 'Office Payment · Pending', cls: 'bg-warning-100 text-warning-700' },
  settled: { label: 'Office Payment · Settled', cls: 'bg-success-100 text-success-700' },
  'settled-later': { label: 'Office Payment · Settled later', cls: 'bg-ink-100 text-ink-600' },
};

export function OfficeBadge({ state, size = 'sm' }: { state: OfficeBadgeState; size?: 'sm' | 'md' }) {
  const c = config[state];
  const pad = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-semibold ${c.cls} ${pad}`}>
      <Building2 size={12} />
      {c.label}
    </span>
  );
}
