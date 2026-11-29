// One place that decides how a margin is colored, so every screen agrees.
// Full class names are written out on purpose: Tailwind only keeps classes
// it can find as complete strings in the source code.
export const marginCls = (amount: number): string => {
  if (amount < 0) return 'text-danger-600';
  if (amount > 0) return 'text-success-600';
  return 'text-ink-500';
};

// Background and border for a margin summary box.
export const marginBoxCls = (amount: number): string =>
  amount < 0 ? 'border-danger-200 bg-danger-50' : 'border-ink-100 bg-ink-50';