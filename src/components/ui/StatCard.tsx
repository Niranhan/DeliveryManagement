import { formatMargin } from '@/types';
import { marginCls } from '@/utils/marginDisplay';

// Same look as StatCard, but the number is red when negative
// and green when positive.
export function MarginStatCard({ label, amount }: { label: string; amount: number }) {
  const box = amount < 0 ? 'border-danger-200 bg-danger-50' : 'border-ink-100 bg-white';
  return (
    <div className={`rounded-2xl border p-3.5 shadow-card ${box}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{label}</p>
      <p className={`mt-1 text-xl font-bold ${marginCls(amount)}`}>
        {amount === 0 ? 'Rs. 0' : formatMargin(amount)}
      </p>
    </div>
  );
}