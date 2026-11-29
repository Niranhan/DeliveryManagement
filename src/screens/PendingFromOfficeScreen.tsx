import { useEffect, useState } from 'react';
import { useAppData } from '@/context/AppDataContext';
import { officeSettlementService, orderService } from '@/services/dataService';
import type { Order } from '@/types';
import { formatRsPlain } from '@/types';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AmountInput } from '@/components/ui/AmountInput';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { Building2, Check, Undo2, Lock } from 'lucide-react';

type Dialog =
  | { kind: 'none' }
  | { kind: 'confirm-single'; order: Order; dutyStatus: 'OPEN' | 'CLOSED' }
  | { kind: 'confirm-bulk' }
  | { kind: 'settled-at-restaurant-amount'; count: number; total: number };

export function PendingFromOfficeScreen() {
  const { refresh, currentDuty } = useAppData();
  const [pending, setPending] = useState<Order[]>([]);
  const [settled, setSettled] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [dialog, setDialog] = useState<Dialog>({ kind: 'none' });
  const [amountInput, setAmountInput] = useState('');
  const [amountError, setAmountError] = useState('');

  // Note: load() does not clear the error, so messages set by the caller
  // stay visible after a refresh.
  const load = async () => {
    try {
      const { pending: p, settled: s } = await officeSettlementService.getAll();
      setPending(p);
      setSettled(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load office orders.');
    }
  };

  useEffect(() => {
    let mounted = true;
    load().finally(() => {
      if (mounted) setLoading(false);
    });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalPending = pending.reduce((sum, o) => sum + o.paidToRestaurant, 0);

  const refetchAfterRejection = async () => {
    setDialog({ kind: 'none' });
    setAmountInput('');
    setAmountError('');
    await load();
    await refresh();
    setError(
      'Could not complete that. The duty status may have changed, so the list was refreshed. Please try again.',
    );
  };

  // Right before settling, the duty status is re-read fresh from the
  // database, because cached state may be stale.
  const askSettle = async (order: Order) => {
    setUpdatingId(order.id);
    setError('');
    try {
      const dutyStatus = await orderService.getDutyStatusForOrder(order.id);
      if (dutyStatus == null) {
        await load();
        setError('This order could not be found. The list was refreshed.');
        return;
      }
      if (dutyStatus === 'OPEN') {
        // Prefill with the restaurant amount. The rider only edits it if
        // the office paid a different amount.
        setAmountInput(String(order.paidToRestaurant));
        setAmountError('');
      }
      setDialog({ kind: 'confirm-single', order, dutyStatus });
    } catch {
      setError('Could not check the duty status. Please try again.');
    } finally {
      setUpdatingId(null);
    }
  };

  const settleOpenDuty = async (order: Order) => {
    const amt = Number(amountInput);
    if (!amountInput.trim() || Number.isNaN(amt) || amt < 0) {
      setAmountError('Enter the amount received from the office.');
      return;
    }
    setUpdatingId(order.id);
    setError('');
    try {
      const ok = await orderService.settleOfficeOrderInDuty(order.id, amt);
      if (!ok) {
        await refetchAfterRejection();
        return;
      }
      setDialog({ kind: 'none' });
      setAmountInput('');
      setAmountError('');
      await load();
      await refresh();
    } catch {
      await refetchAfterRejection();
    } finally {
      setUpdatingId(null);
    }
  };

  const settleClosedDuty = async (order: Order) => {
    setDialog({ kind: 'none' });
    setUpdatingId(order.id);
    setError('');
    try {
      const ok = await orderService.settleOfficeOrderAfterClose(order.id);
      if (!ok) {
        await refetchAfterRejection();
        return;
      }
      await load();
      await refresh();
    } catch {
      await refetchAfterRejection();
    } finally {
      setUpdatingId(null);
    }
  };

  const settleBulk = async () => {
    if (bulkRunning) return;
    setBulkRunning(true);
    setError('');
    const targets = [...pending];
    let settledCount = 0;
    let settledTotal = 0;

    try {
      for (const o of targets) {
        try {
          const dutyStatus = await orderService.getDutyStatusForOrder(o.id);
          if (dutyStatus == null) continue;
          const ok =
            dutyStatus === 'OPEN'
              ? await orderService.settleOfficeOrderInDuty(o.id, o.paidToRestaurant)
              : await orderService.settleOfficeOrderAfterClose(o.id);
          if (ok) {
            settledCount++;
            settledTotal += o.paidToRestaurant;
          }
        } catch {
          // A rejected update (duty changed mid-bulk) skips that order.
          // The refetch below brings the list back to the truth.
        }
      }
      await load();
      await refresh();
    } finally {
      setBulkRunning(false);
    }

    const skipped = targets.length - settledCount;
    if (skipped > 0) {
      setError(
        `${skipped} order${skipped === 1 ? '' : 's'} could not be settled. Please check the list and try again.`,
      );
    }
    setDialog(
      settledCount > 0
        ? { kind: 'settled-at-restaurant-amount', count: settledCount, total: settledTotal }
        : { kind: 'none' },
    );
  };

  const undoSettle = async (order: Order) => {
    setUpdatingId(order.id);
    setError('');
    try {
      const result = await orderService.undoOfficeSettlement(order.id);
      if (result === 'locked') {
        setError(
          'This order was settled during an open duty that is now closed, so it can no longer be undone.',
        );
        return;
      }
      if (result === 'not-found') {
        await refetchAfterRejection();
        return;
      }
      await load();
      await refresh();
    } catch {
      await refetchAfterRejection();
    } finally {
      setUpdatingId(null);
    }
  };

  const amountDialogOrder =
    dialog.kind === 'confirm-single' && dialog.dutyStatus === 'OPEN' ? dialog.order : null;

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
          {pending.length > 1 && (
            <div className="mt-3">
              <PrimaryButton
                size="md"
                fullWidth
                disabled={bulkRunning || updatingId !== null}
                onClick={() => setDialog({ kind: 'confirm-bulk' })}
              >
                <Check size={16} />
                Settle All ({pending.length})
              </PrimaryButton>
              <p className="mt-1.5 text-xs text-warning-600">
                Settled at restaurant amount. Settle individually to enter a different amount.
              </p>
            </div>
          )}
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
                        disabled={updatingId !== null || bulkRunning}
                        onClick={() => askSettle(o)}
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
                {settled.map((o) => {
                  // Settled during a duty: undo is allowed only while that
                  // duty is still the open one. After close it is locked.
                  const dutyIsOpen = currentDuty != null && o.dutyId === currentDuty.id;
                  const locked = o.settledInDuty && !dutyIsOpen;
                  return (
                    <div key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-base font-bold text-ink-900">{o.orderNumber}</span>
                          <p className="mt-0.5 truncate text-sm font-semibold text-ink-700">{o.restaurantName}</p>
                          {o.settledAt && (
                            <p className="mt-0.5 text-xs text-success-600">
                              Settled {new Date(o.settledAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                              {o.settledInDuty ? ' (during duty)' : ' (after close)'}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] uppercase tracking-wide text-ink-400">
                            {o.collectedFromCustomer != null ? 'Received' : 'Was owed'}
                          </p>
                          <p className="text-lg font-bold text-success-600">
                            {formatRsPlain(o.collectedFromCustomer ?? o.paidToRestaurant)}
                          </p>
                        </div>
                      </div>
                      <div className="mt-3">
                        {locked ? (
                          <div className="flex items-center justify-center gap-1.5 rounded-2xl bg-ink-50 px-3 py-2.5 text-sm font-semibold text-ink-400">
                            <Lock size={15} />
                            Locked (duty closed)
                          </div>
                        ) : (
                          <PrimaryButton
                            variant="secondary"
                            size="md"
                            fullWidth
                            loading={updatingId === o.id}
                            disabled={updatingId !== null || bulkRunning}
                            onClick={() => undoSettle(o)}
                          >
                            <Undo2 size={16} />
                            Undo (back to pending)
                          </PrimaryButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Settle when the duty is CLOSED: simple confirmation, no amount */}
      <ConfirmDialog
        open={dialog.kind === 'confirm-single' && dialog.dutyStatus === 'CLOSED'}
        title="Mark as settled?"
        description={
          dialog.kind === 'confirm-single'
            ? `${dialog.order.orderNumber} · ${dialog.order.restaurantName} — confirm only after the office has paid you ${formatRsPlain(dialog.order.paidToRestaurant)}. This duty is closed, so the amount stays outside that day's collected. You can undo this later.`
            : ''
        }
        confirmLabel="Mark Settled"
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => {
          if (dialog.kind === 'confirm-single') {
            void settleClosedDuty(dialog.order);
          }
        }}
        onCancel={() => setDialog({ kind: 'none' })}
      />

      {/* Settle when the duty is OPEN: amount received from the office */}
      {amountDialogOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => updatingId === null && setDialog({ kind: 'none' })}
          />
          <div className="relative mx-auto w-full max-w-[480px] rounded-t-3xl bg-white p-5 pb-6 shadow-xl sm:rounded-3xl">
            <h2 className="text-lg font-bold text-ink-900">Amount received from office</h2>
            <p className="mt-1.5 text-sm text-ink-500">
              {amountDialogOrder.orderNumber} · {amountDialogOrder.restaurantName}
            </p>
            <p className="mt-1 text-xs text-ink-400">
              Your duty is still open, so this amount counts as today's collected money. It is
              filled with the restaurant amount. Change it only if the office paid a different amount.
            </p>

            <div className="mt-4">
              <AmountInput
                label="Amount received from office"
                prefix="Rs."
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setAmountError('');
                }}
                autoFocus
              />
              {amountError && <p className="mt-1.5 text-xs text-danger-600">{amountError}</p>}
            </div>

            <div className="mt-5 space-y-2.5">
              <PrimaryButton
                loading={updatingId !== null}
                disabled={updatingId !== null}
                onClick={() => settleOpenDuty(amountDialogOrder)}
              >
                Mark Settled
              </PrimaryButton>
              <PrimaryButton
                variant="secondary"
                disabled={updatingId !== null}
                onClick={() => setDialog({ kind: 'none' })}
              >
                Cancel
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {/* Bulk settle confirmation */}
      <ConfirmDialog
        open={dialog.kind === 'confirm-bulk'}
        title={`Settle all ${pending.length} orders?`}
        description={`The office has paid you ${formatRsPlain(totalPending)} for all pending orders. Settled at restaurant amount. Settle individually to enter a different amount.`}
        confirmLabel={`Settle All (${pending.length})`}
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => {
          void settleBulk();
        }}
        onCancel={() => setDialog({ kind: 'none' })}
      />

      {/* Bulk result note */}
      <ConfirmDialog
        open={dialog.kind === 'settled-at-restaurant-amount'}
        title="Orders settled"
        description={
          dialog.kind === 'settled-at-restaurant-amount'
            ? `${dialog.count} order${dialog.count === 1 ? '' : 's'} (${formatRsPlain(dialog.total)}) settled at restaurant amount. Settle individually to enter a different amount.`
            : ''
        }
        confirmLabel="Done"
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => setDialog({ kind: 'none' })}
        onCancel={() => setDialog({ kind: 'none' })}
      />
    </AppShell>
  );
}