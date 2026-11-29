import { Building2 } from 'lucide-react';

export function OfficeBadge({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const pad = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-warning-100 font-semibold text-warning-700 ${pad}`}>
      <Building2 size={12} />
      Office Payment
    </span>
  );
}
