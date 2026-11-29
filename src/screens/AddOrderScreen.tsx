import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from '@/context/AppDataContext';
import type { CollectionMode, Restaurant } from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { RestaurantSelector } from '@/components/RestaurantSelector';
import { AmountInput } from '@/components/ui/AmountInput';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { Check, Bike, Building2 } from 'lucide-react';

export function AddOrderScreen() {
  const navigate = useNavigate();
  const { restaurants, orders, createOrder } = useAppData();

  const recentIds = useMemo(() => {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const o of orders) {
      if (!seen.has(o.restaurantId)) {
        seen.add(o.restaurantId);
        ids.push(o.restaurantId);
      }
    }
    return ids.slice(0, 5);
  }, [orders]);

  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [collectionMode, setCollectionMode] = useState<CollectionMode>('rider');
  const [errors, setErrors] = useState<{ amount?: string; restaurant?: string }>({});
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const handleSave = async () => {
    if (saving) return; // hard guard against double-tap in-flight

    const errs: { amount?: string; restaurant?: string } = {};
    if (!selected) errs.restaurant = 'Please select a restaurant.';
    const amt = Number(amount);
    if (!amount.trim()) errs.amount = 'Enter the amount paid to the restaurant.';
    else if (isNaN(amt) || amt <= 0) errs.amount = 'Enter a valid amount.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitError(null);
    setSaving(true);
    try {
      await createOrder({
        restaurantId: selected!.id,
        restaurantName: selected!.name,
        paidToRestaurant: amt,
        customerReference: reference.trim(),
        collectionMode,
      });
      setSuccess(true);
      // Short pause so the confirmation screen is perceptible; the write
      // is already committed by this point.
      setTimeout(() => navigate('/active', { replace: true }), 500);
    } catch (e) {
      const msg =
        e instanceof Error && e.message
          ? e.message
          : 'Could not save order. Please try again.';
      setSubmitError(msg);
    } finally {
      setSaving(false);
    }
  };

  if (success) {
    return (
      <AppShell showNav={false}>
        <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success-100">
            <Check size={32} className="text-success-600" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-ink-900">Order Saved</h2>
          <p className="mt-1 text-sm text-ink-500">Redirecting to active orders...</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell showNav={false}>
      <PageHeader title="Pick Up Order" onBack={() => navigate(-1)} />

      <div className="page-pad pt-2 pb-6 space-y-6">
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Select Restaurant</h2>
          <RestaurantSelector
            restaurants={restaurants}
            recentIds={recentIds}
            selectedId={selected?.id}
            onSelect={setSelected}
          />
          {errors.restaurant && <p className="mt-1.5 text-xs text-danger-600">{errors.restaurant}</p>}
        </section>

        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">Payment Collection</h2>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'rider' as CollectionMode, label: 'I Collect', sub: 'From customer', Icon: Bike },
                { value: 'office' as CollectionMode, label: 'Paid to Office', sub: 'Office collects', Icon: Building2 },
              ]
            ).map(({ value, label, sub, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setCollectionMode(value)}
                className={`no-tap rounded-2xl border p-3 text-left transition-colors ${
                  collectionMode === value
                    ? 'border-brand-400 bg-brand-50'
                    : 'border-ink-200 bg-white'
                }`}
              >
                <Icon size={18} className={collectionMode === value ? 'text-brand-600' : 'text-ink-400'} />
                <p className="mt-1.5 text-sm font-semibold text-ink-900">{label}</p>
                <p className="text-xs text-ink-400">{sub}</p>
              </button>
            ))}
          </div>
          {collectionMode === 'office' && (
            <p className="mt-1.5 text-xs text-ink-500">
              The customer will pay the office directly. The office will owe you the amount paid to the restaurant.
            </p>
          )}
        </section>

        <section>
          <AmountInput
            label="Amount Paid to Restaurant"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
          {errors.amount && <p className="mt-1.5 text-xs text-danger-600">{errors.amount}</p>}
        </section>

        <section>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Customer / Order Reference (optional)
          </label>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="Customer name or order number"
            className="h-12 w-full rounded-2xl border border-ink-200 bg-white px-4 text-sm text-ink-900 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
        </section>

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700"
          >
            {submitError}
          </div>
        )}

        <PrimaryButton onClick={handleSave} loading={saving} disabled={saving}>
          {saving ? 'Saving...' : 'Save Order'}
        </PrimaryButton>
      </div>
    </AppShell>
  );
}