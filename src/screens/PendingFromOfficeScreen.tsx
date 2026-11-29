import { useEffect, useState } from 'react';
import { useAppData } from '@/context/AppDataContext';
import { officeSettlementService } from '@/services/dataService';
import { orderService } from '@/services/dataService';
import type { Order } from '@/types';
import { formatRsPlain } from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { Building2, Check, Undo2 } from 'lucide-react';

export function PendingFromOfficeScreen() {
  const { refresh } = useAppData();
  const [pending, setPending] = useState<Order[]>([]);
  const [settled, setSettled] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Order | null>(null);

  useEffect(() => {
    let mounted = true;
    officeSettlementService
      .getAll()
      .then(({ pending: p, settled: s }) => {
        if (!mounted) return;
        setPending(p);
        setSettled(s);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : 'Could not load office orders.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const totalPending = pending.reduce((sum, o) => sum + o.paidToRestaurant, 0);

  const applySettlement = async (order: Order, nextStatus: 'settled' | 'pending') => {
    setUpdatingId(order.id);
    setError('');
    try {
      await orderService.setOfficeSettlement(order.id, nextStatus);
      if (nextStatus === 'settled') {
        setPending((prev) => prev.filter((o) => o.id !== order.id));
        setSettled((prev) => [{ ...order, officeSettlementStatus: 'settled', settledAt: new Date().toISOString() }, ...prev]);
      } else {
        setSettled((prev) => prev.filter((o) => o.id !== order.id));
        setPending((prev) => [{ ...order, officeSettlementStatus: 'pending', settledAt: null }, ...prev]);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this order. Please try again.');
    } finally {
      setUpdatingId(null);
      setConfirmTarget(null);
    }
  };

  return (
    <AppShell>
      <PageHeader title="Pending from Office" />

      <div className="page-pad pt-2 pb-6 space-y-5">
        <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4 shadow-card">
          <p className="text-xs font-semibold uppercase tracking-wide text-warning-700">
            Office owes you
          </p>
          <p className="mt-1 text-2xl font-bold text-warning-700">{formatRsPlain(totalPending)}</p>
          <p className="mt-1 text-xs text-warning-600">
            {pending.length} pending order{pending.length === 1 ? '' : 's'} · these are amounts you paid to
            restaurants where the customer paid the office directly.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm text-danger-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        ) : pending.length === 0 && settled.length === 0 ? (
          <EmptyState
            icon={<Building2 size={28} />}
            title="Nothing pending from the office"
            description="Orders where the customer paid the office directly will appear here until the office pays you back."
          />
        ) : (
          <>
            {pending.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-400">Pending</h2>
                {pending.map((o) => (
                  <div key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-base font-bold text-ink-900">{o.orderNumber}</span>
                        <p className="mt-0.5 truncate text-sm font-semibold text-ink-700">{o.restaurantName}</p>
                        {o.customerReference && (
                          <p className="truncate text-xs text-ink-400">Customer: {o.customerReference}</p>
                        )}
                        {o.completedAt && (
                          <p className="mt-0.5 text-xs text-ink-400">
                            Completed {new Date(o.completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] uppercase tracking-wide text-ink-400">To receive</p>
                        <p className="text-lg font-bold text-warning-700">{formatRsPlain(o.paidToRestaurant)}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <PrimaryButton
                        size="md"
                        fullWidth
                        loading={updatingId === o.id}
                        disabled={updatingId !== null}
                        onClick={() => setConfirmTarget(o)}
                      >
                        <Check size={16} />
                        Mark Settled
                      </PrimaryButton>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {settled.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-400">Settled</h2>
                {settled.map((o) => (
                  <div key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-base font-bold text-ink-900">{o.orderNumber}</span>
                        <p className="mt-0.5 truncate text-sm font-semibold text-ink-700">{o.restaurantName}</p>
                        {o.settledAt && (
                          <p className="mt-0.5 text-xs text-success-600">
                            Settled {new Date(o.settledAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] uppercase tracking-wide text-ink-400">Received</p>
                        <p className="text-lg font-bold text-success-600">{formatRsPlain(o.paidToRestaurant)}</p>
                      </div>
                    </div>
                    <div className="mt-3">
                      <PrimaryButton
                        variant="secondary"
                        size="md"
                        fullWidth
                        loading={updatingId === o.id}
                        disabled={updatingId !== null}
                        onClick={() => applySettlement(o, 'pending')}
                      >
                        <Undo2 size={16} />
                        Undo (back to pending)
                      </PrimaryButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Mark as settled?"
        description={
          confirmTarget
            ? `${confirmTarget.orderNumber} · ${confirmTarget.restaurantName} — confirm only after the office has paid you ${formatRsPlain(confirmTarget.paidToRestaurant)}. You can undo this later.`
            : ''
        }
        confirmLabel="Mark Settled"
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => confirmTarget && applySettlement(confirmTarget, 'settled')}
        onCancel={() => setConfirmTarget(null)}
      />
    </AppShell>
  );
}
