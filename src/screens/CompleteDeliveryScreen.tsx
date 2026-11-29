import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAppData } from '@/context/AppDataContext';
import { formatRsPlain } from '@/types';
import type { CollectionMode } from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { AmountInput } from '@/components/ui/AmountInput';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { Check, Bike, Building2 } from 'lucide-react';

export function CompleteDeliveryScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { orders, completeOrder, completeOrderOffice } = useAppData();
  const order = orders.find((o) => o.id === id);

  // A rider-created WAITING order lets the rider choose here; an order
  // already created as office-payment is locked to the office path.
  const [modeChoice, setModeChoice] = useState<CollectionMode | null>(
    order?.collectionMode === 'office' ? 'office' : null,
  );
  const [collected, setCollected] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<CollectionMode | null>(null);

  if (!order) {
    return (
      <AppShell showNav={false}>
        <PageHeader
          title="Complete Delivery"
          onBack={() => navigate(-1)}
        />
        <div className="page-pad pt-6 text-center text-sm text-ink-500">
          Order not found.
        </div>
      </AppShell>
    );
  }

  const isOffice = order.collectionMode === 'office';
  const mode: CollectionMode = isOffice ? 'office' : (modeChoice ?? 'rider');
  const completedMode = done || (order.status === 'COMPLETED' ? order.collectionMode : null);

  const collectedNum = Number(collected);
  const hasInput =
    collected.trim() !== '' && !isNaN(collectedNum);

  const completedAmount =
    order.collectedFromCustomer !== null
      ? order.collectedFromCustomer
      : collectedNum;

  const margin =
    completedMode === 'office'
      ? 0
      : completedMode === 'rider'
        ? completedAmount - order.paidToRestaurant
        : hasInput
          ? collectedNum - order.paidToRestaurant
          : 0;

  const marginClass =
    margin >= 0 ? 'text-success-600' : 'text-danger-600';

  const handleComplete = async () => {
    if (mode === 'office') {
      setError('');
      setSaving(true);
      try {
        await completeOrderOffice(order.id);
        setDone('office');
      } catch (err) {
        console.error('Failed to complete delivery:', err);
        setError('Could not complete the delivery. Please try again.');
      } finally {
        setSaving(false);
      }
      return;
    }

    const amt = Number(collected);

    if (!collected.trim()) {
      setError('Enter the amount collected from the customer.');
      return;
    }

    if (isNaN(amt) || amt < 0) {
      setError('Enter a valid amount.');
      return;
    }

    setError('');
    setSaving(true);

    try {
      await completeOrder(order.id, amt);
      setDone('rider');
    } catch (err) {
      console.error('Failed to complete delivery:', err);
      setError(
        'Could not complete the delivery. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (completedMode) {
    return (
      <AppShell showNav={false}>
        <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success-100">
            <Check
              size={32}
              className="text-success-600"
            />
          </div>

          <h2 className="mt-4 text-lg font-bold text-ink-900">
            Delivery Completed
          </h2>

          <p className="mt-1 text-sm text-ink-500">
            {order.orderNumber} · {order.restaurantName}
          </p>

          {completedMode === 'office' ? (
            <div className="mt-4 rounded-2xl border border-warning-200 bg-warning-50 px-6 py-4 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wide text-warning-700">
                Office owes you
              </p>

              <p className="mt-1 text-2xl font-bold text-warning-700">
                {formatRsPlain(order.paidToRestaurant)}
              </p>

              <p className="mt-1 text-xs text-warning-600">
                Customer paid the office directly. Track this under Pending from Office.
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-ink-100 bg-white px-6 py-4 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Margin
              </p>

              <p className={`mt-1 text-2xl font-bold ${marginClass}`}>
                {margin >= 0 ? '+' : '-'}Rs.{' '}
                {Math.abs(margin).toLocaleString('en-IN')}
              </p>
            </div>
          )}

          <div className="mt-6 w-full max-w-xs">
            <PrimaryButton
              variant="secondary"
              onClick={() =>
                navigate('/active', { replace: true })
              }
            >
              Back to Active Orders
            </PrimaryButton>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell showNav={false}>
      <PageHeader
        title="Complete Delivery"
        onBack={() => navigate(-1)}
      />

      <div className="page-pad pt-2 pb-6 space-y-5">
        <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-ink-900">
              {order.orderNumber}
            </span>
          </div>

          <p className="mt-0.5 text-sm font-semibold text-ink-700">
            {order.restaurantName}
          </p>

          {order.customerReference && (
            <p className="mt-0.5 text-xs text-ink-400">
              Customer: {order.customerReference}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-sm text-ink-500">
              Paid to restaurant
            </span>

            <span className="text-base font-bold text-ink-900">
              {formatRsPlain(order.paidToRestaurant)}
            </span>
          </div>
        </div>

        <div>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
            {isOffice ? 'Payment Collection' : 'Who collected the payment?'}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'rider' as CollectionMode, label: 'Collected by Me', sub: 'Cash in hand', Icon: Bike },
                { value: 'office' as CollectionMode, label: 'Paid to Office', sub: 'Customer paid office', Icon: Building2 },
              ]
            ).map(({ value, label, sub, Icon }) => {
              const active = mode === value;
              const disabled = isOffice && value === 'rider';
              return (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setModeChoice(value);
                    setError('');
                  }}
                  className={`no-tap rounded-2xl border p-3 text-left transition-colors ${
                    active ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white'
                  } ${disabled ? 'opacity-40' : ''}`}
                >
                  <Icon size={18} className={active ? 'text-brand-600' : 'text-ink-400'} />
                  <p className="mt-1.5 text-sm font-semibold text-ink-900">{label}</p>
                  <p className="text-xs text-ink-400">{sub}</p>
                </button>
              );
            })}
          </div>
        </div>

        {mode === 'rider' && (
          <div>
            <AmountInput
              label="Amount Collected from Customer"
              value={collected}
              onChange={(e) => {
                setCollected(e.target.value);
                setError('');
              }}
              autoFocus
            />

            {error && (
              <p className="mt-1.5 text-xs text-danger-600">
                {error}
              </p>
            )}
          </div>
        )}

        {mode === 'office' && (
          <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-warning-700">
                Office owes you
              </span>

              <span className="text-2xl font-bold text-warning-700">
                {formatRsPlain(order.paidToRestaurant)}
              </span>
            </div>

            <p className="mt-1 text-xs text-warning-600">
              The customer paid the office directly. This amount will be added to Pending from Office.
            </p>
          </div>
        )}

        {mode === 'rider' && hasInput && (
          <div className="rounded-2xl border border-ink-100 bg-ink-50 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink-700">
                Your margin
              </span>

              <span
                className={
                  margin >= 0
                    ? 'text-2xl font-bold text-success-600'
                    : 'text-2xl font-bold text-danger-600'
                }
              >
                {margin >= 0 ? '+' : '-'}Rs.{' '}
                {Math.abs(margin).toLocaleString('en-IN')}
              </span>
            </div>

            {margin < 0 && (
              <p className="mt-1 text-xs text-danger-600">
                This is a loss on this order.
              </p>
            )}
          </div>
        )}

        <PrimaryButton
          onClick={handleComplete}
          loading={saving}
        >
          {saving
            ? 'Completing...'
            : mode === 'office'
              ? 'Complete — Paid to Office'
              : 'Complete Delivery'}
        </PrimaryButton>
      </div>
    </AppShell>
  );
}
