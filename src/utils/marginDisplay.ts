export type MarginTone = 'positive' | 'negative' | 'zero';

export const marginTone = (amount: number): MarginTone =>
  amount > 0 ? 'positive' : amount < 0 ? 'negative' : 'zero';

const toneCls: Record<MarginTone, string> = {
  positive: 'text-success-600',
  negative: 'text-danger-600',
  zero: 'text-ink-900',
};

export const marginCls = (amount: number): string => toneCls[marginTone(amount)];

export const formatMarginText = (amount: number): string => {
  const sign = amount < 0 ? '-' : '+';
  const abs = Math.abs(amount);
  return amount === 0 ? `Rs. ${abs.toLocaleString('en-IN')}` : `${sign}Rs. ${abs.toLocaleString('en-IN')}`;
};
