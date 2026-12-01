import { useEffect, useState } from 'react';
import { useAppData } from '@/context/AppDataContext';
import { officeSettlementService, orderService } from '@/services/dataService';
import type { Order, OfficeReceiver } from '@/types';
import { formatRsPlain, formatMargin, laterMarginOf, laterSettlementNote } from '@/types';
import { computeLaterSettlements } from '@/utils/stats';
import { marginCls, marginBoxCls } from '@/utils/marginDisplay';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AmountInput } from '@/components/ui/AmountInput';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { Building2, Check, Undo2, Lock, Bike } from 'lucide-react';

type Dialog =
  | { kind: 'none' }
  | { kind: 'settle'; order: Order; dutyStatus: 'OPEN' | 'CLOSED' }
  | { kind: 'confirm-bulk' }
  | { kind: 'bulk-result'; count: number; total: number; older: number; failed: number }
  | { kind: 'confirm-undo'; order: Order };

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// "today", "yesterday", "3 days ago" by calendar day, so an old unsettled
// order is easy to spot.
function daysAgoLabel(iso: string | null): string {
  if (!iso) return '';
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}

function bulkResultText(d: { count: number; total: number; older: number; failed: number }): string {
  const parts: string[] = [];
  if (d.count > 0) {
    parts.push(
      `${d.count} order${d.count === 1 ? '' : 's'} (${formatRsPlain(d.total)}) settled at the restaurant amount.`,
    );
  }
  if (d.failed > 0) parts.push(`${d.failed} could not be settled. Please check the list.`);
  if (d.older > 0) {
    parts.push(
      `${d.older} older order${d.older === 1 ? '' : 's'} need an amount and who received it, so settle ${d.older === 1 ? 'it' : 'them'} one by one.`,
    );
  }
  return parts.join(' ');
}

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
  const [receivedBy, setReceivedBy] = useState<OfficeReceiver | null>(null);
  const [receiverError, setReceiverError] = useState('');

  // load() does not clear the error, so messages set by the caller stay
  // visible after a refresh.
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
  // Only orders of the duty that is still open can be settled in bulk.
  const todaysPending = pending.filter((o) => currentDuty != null && o.dutyId === currentDuty.id);
  const todaysTotal = todaysPending.reduce((sum, o) => sum + o.paidToRestaurant, 0);
  const laterStats = computeLaterSettlements(settled);

  const closeDialog = () => {
    setDialog({ kind: 'none' });
    setAmountInput('');
    setAmountError('');
    setReceivedBy(null);
    setReceiverError('');
  };

  const refetchAfterRejection = async () => {
    closeDialog();
    await load();
    await refresh();
    setError(
      'Could not complete that. The duty status may have changed, so the list was refreshed. Please try again.',
    );
  };

  // Right before settling, the duty status is re-read fresh from the
  // database, because cached state may be stale.
  const openSettle = async (order: Order) => {
    setUpdatingId(order.id);
    setError('');
    try {
      const dutyStatus = await orderService.getDutyStatusForOrder(order.id);
      if (dutyStatus == null) {
        await load();
        setError('This order could not be found. The list was refreshed.');
        return;
      }
      // Open duty: prefilled with the restaurant amount, as before.
      // Closed duty: empty on purpose, so the real amount is entered.
      setAmountInput(dutyStatus === 'OPEN' ? String(order.paidToRestaurant) : '');
      setAmountError('');
      setReceivedBy(null);
      setReceiverError('');
      setDialog({ kind: 'settle', order, dutyStatus });
    } catch {
      setError('Could not check the duty status. Please try again.');
    } finally {
      setUpdatingId(null);
    }
  };

  const confirmSettle = async () => {
    if (dialog.kind !== 'settle' || updatingId !== null) return;
    const { order, dutyStatus } = dialog;

    const amt = Number(amountInput);
    const amountBad = !amountInput.trim() || Number.isNaN(amt) || amt < 0;
    const receiverMissing = dutyStatus === 'CLOSED' && receivedBy == null;
    if (amountBad) {
      setAmountError(
        dutyStatus === 'OPEN' ? 'Enter the amount received from the office.' : 'Enter the amount.',
      );
    }
    if (receiverMissing) setReceiverError('Choose who received the money.');
    if (amountBad || receiverMissing) return;

    setUpdatingId(order.id);
    setError('');
    try {
      const ok =
        dutyStatus === 'OPEN'
          ? await orderService.settleOfficeOrderInDuty(order.id, amt)
          : await orderService.settleOfficeOrderAfterClose(order.id, amt, receivedBy as OfficeReceiver);
      if (!ok) {
        await refetchAfterRejection();
        return;
      }
      closeDialog();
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
    const targets = [...todaysPending];
    const older = pending.length - targets.length;
    let count = 0;
    let total = 0;
    let failed = 0;

    try {
      for (const o of targets) {
        try {
          const dutyStatus = await orderService.getDutyStatusForOrder(o.id);
          if (dutyStatus !== 'OPEN') {
            failed++;
            continue;
          }
          const ok = await orderService.settleOfficeOrderInDuty(o.id, o.paidToRestaurant);
          if (ok) {
            count++;
            total += o.paidToRestaurant;
          } else {
            failed++;
          }
        } catch {
          failed++;
        }
      }
      await load();
      await refresh();
    } finally {
      setBulkRunning(false);
    }
    setDialog({ kind: 'bulk-result', count, total, older, failed });
  };

  const undoSettle = async (order: Order) => {
    setDialog({ kind: 'none' });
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

  // Undoing a recorded settlement erases the amount and the receiver, so
  // ask first.
  const askUndo = (order: Order) => {
    if (order.officeReceivedAmount != null) setDialog({ kind: 'confirm-undo', order });
    else void undoSettle(order);
  };

  const settleOrder = dialog.kind === 'settle' ? dialog.order : null;
  const settleClosed = dialog.kind === 'settle' && dialog.dutyStatus === 'CLOSED';
  const amtNum = Number(amountInput);
  const amtValid = amountInput.trim() !== '' && !Number.isNaN(amtNum) && amtNum >= 0;
  // Margin is shown only when the rider received the money.
  const previewMargin =
    settleOrder && settleClosed && receivedBy === 'rider' && amtValid
      ? amtNum - settleOrder.paidToRestaurant
      : null;
  const amountLabel = !settleClosed
    ? 'Amount received from office'
    : receivedBy === 'company'
      ? 'Amount the company (office) received'
      : receivedBy === 'rider'
        ? 'Amount the office gave you'
        : 'Amount received';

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
          {todaysPending.length > 1 && (
            <div className="mt-3">
              <PrimaryButton
                size="md"
                fullWidth
                disabled={bulkRunning || updatingId !== null}
                onClick={() => setDialog({ kind: 'confirm-bulk' })}
              >
                <Check size={16} />
                Settle Today's Orders ({todaysPending.length})
              </PrimaryButton>
              <p className="mt-1.5 text-xs text-warning-600">
                Settled at the restaurant amount. Older orders are settled one by one so the amount and who
                received it can be recorded.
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
                            Completed {shortDate(o.completedAt)} · {daysAgoLabel(o.completedAt)}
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
                        onClick={() => openSettle(o)}
                      >
                        <Check size={16} />
                        Mark Settled
                      </PrimaryButton>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {laterStats.count > 0 && (
              <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Settled after the duty closed
                </p>
                <div className="mt-2 space-y-1.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-500">Orders</span>
                    <span className="font-semibold text-ink-900">{laterStats.count}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-500">Received by you</span>
                    <span className="font-semibold text-ink-900">{formatRsPlain(laterStats.byRider)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-500">Received by company (office)</span>
                    <span className="font-semibold text-ink-900">{formatRsPlain(laterStats.byCompany)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-ink-100 pt-1.5">
                    <span className="font-semibold text-ink-700">Margin (orders you received)</span>
                    <span className={`font-bold ${marginCls(laterStats.margin)}`}>
                      {formatMargin(laterStats.margin)}
                    </span>
                  </div>
                </div>
                {laterStats.unrecorded > 0 && (
                  <p className="mt-2 text-xs text-ink-400">
                    {laterStats.unrecorded} older settlement{laterStats.unrecorded === 1 ? '' : 's'} have no
                    amount recorded and are not included above.
                  </p>
                )}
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
                  const later = !o.settledInDuty;
                  const lm = later ? laterMarginOf(o) : null;
                  const rightLabel = later
                    ? o.officeReceivedAmount != null
                      ? o.officeReceivedBy === 'company'
                        ? 'Company received'
                        : 'Office gave you'
                      : 'Was owed'
                    : 'Received';
                  const rightAmount = later
                    ? (o.officeReceivedAmount ?? o.paidToRestaurant)
                    : (o.collectedFromCustomer ?? o.paidToRestaurant);

                  return (
                    <div key={o.id} className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-base font-bold text-ink-900">{o.orderNumber}</span>
                          <p className="mt-0.5 truncate text-sm font-semibold text-ink-700">{o.restaurantName}</p>
                          {o.settledAt && (
                            <p className="mt-0.5 text-xs text-success-600">
                              Settled {shortDate(o.settledAt)}
                              {o.settledInDuty ? ' (during duty)' : ' (after close)'}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] uppercase tracking-wide text-ink-400">{rightLabel}</p>
                          <p className="text-lg font-bold text-success-600">{formatRsPlain(rightAmount)}</p>
                        </div>
                      </div>

                      {later && (
                        <div className="mt-3 rounded-xl bg-ink-50 px-3 py-2.5">
                          {o.officeReceivedAmount != null && (
                            <div className="flex items-center justify-between text-sm">
                              <span className="text-ink-500">
                                Received by {o.officeReceivedBy === 'company' ? 'company (office)' : 'you'}
                              </span>
                              {lm != null ? (
                                <span className={`font-bold ${marginCls(lm)}`}>Margin {formatMargin(lm)}</span>
                              ) : (
                                <span className="font-semibold text-ink-600">Paid only, no margin</span>
                              )}
                            </div>
                          )}
                          <p
                            className={`${o.officeReceivedAmount != null ? 'mt-1 ' : ''}text-xs text-ink-500`}
                          >
                            {laterSettlementNote(o)}
                          </p>
                        </div>
                      )}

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
                            onClick={() => askUndo(o)}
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

      {/* Settle one order: an open duty asks the amount; a closed duty also asks who received it */}
      {settleOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => updatingId === null && closeDialog()}
          />
          <div className="relative mx-auto max-h-[90vh] w-full max-w-[480px] overflow-y-auto rounded-t-3xl bg-white p-5 pb-6 shadow-xl sm:rounded-3xl">
            <h2 className="text-lg font-bold text-ink-900">
              {settleClosed ? 'Settle this order' : 'Amount received from office'}
            </h2>
            <p className="mt-1.5 text-sm text-ink-500">
              {settleOrder.orderNumber} · {settleOrder.restaurantName}
            </p>
            <p className="mt-1 text-xs text-ink-400">
              {settleClosed
                ? `You paid the restaurant ${formatRsPlain(settleOrder.paidToRestaurant)}. That duty is closed. This settlement is added to that day's totals and saved with a note in history.`
                : "Your duty is still open, so this amount counts as today's collected money. It is filled with the restaurant amount. Change it only if the office paid a different amount."}
            </p>

            {settleClosed && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Who received the money?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: 'rider' as OfficeReceiver, label: 'Received by me', sub: 'The office gave me the money', Icon: Bike },
                      { value: 'company' as OfficeReceiver, label: 'Received by company', sub: 'The company (office) kept the money', Icon: Building2 },
                    ]
                  ).map(({ value, label, sub, Icon }) => {
                    const active = receivedBy === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        disabled={updatingId !== null}
                        onClick={() => {
                          setReceivedBy(value);
                          setReceiverError('');
                        }}
                        className={`no-tap rounded-2xl border p-3 text-left transition-colors ${
                          active ? 'border-brand-400 bg-brand-50' : 'border-ink-200 bg-white'
                        }`}
                      >
                        <Icon size={18} className={active ? 'text-brand-600' : 'text-ink-400'} />
                        <p className="mt-1.5 text-sm font-semibold text-ink-900">{label}</p>
                        <p className="text-xs text-ink-400">{sub}</p>
                      </button>
                    );
                  })}
                </div>
                {receiverError && <p className="mt-1.5 text-xs text-danger-600">{receiverError}</p>}
              </div>
            )}

            <div className="mt-4">
              <AmountInput
                label={amountLabel}
                prefix="Rs."
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setAmountError('');
                }}
                autoFocus={!settleClosed}
              />
              {amountError && <p className="mt-1.5 text-xs text-danger-600">{amountError}</p>}
            </div>

            {previewMargin !== null && (
              <div
                className={`mt-3 flex items-center justify-between rounded-xl border px-3 py-2.5 ${marginBoxCls(previewMargin)}`}
              >
                <span className="text-sm font-semibold text-ink-700">Margin on this order</span>
                <span className={`text-lg font-bold ${marginCls(previewMargin)}`}>
                  {formatMargin(previewMargin)}
                </span>
              </div>
            )}

            {settleClosed && receivedBy === 'company' && (
              <div className="mt-3 rounded-xl bg-ink-50 px-3 py-2.5 text-xs text-ink-600">
                The company (office) keeps this money, so this order is counted in Paid only. No margin is
                added, and the amount is listed under Collected by Office.
              </div>
            )}

            <div className="mt-5 space-y-2.5">
              <PrimaryButton
                loading={updatingId !== null}
                disabled={updatingId !== null}
                onClick={() => void confirmSettle()}
              >
                {settleClosed ? 'Save Settlement' : 'Mark Settled'}
              </PrimaryButton>
              <PrimaryButton
                variant="secondary"
                disabled={updatingId !== null}
                onClick={closeDialog}
              >
                Cancel
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {/* Settle today's orders in bulk */}
      <ConfirmDialog
        open={dialog.kind === 'confirm-bulk'}
        title={`Settle today's ${todaysPending.length} orders?`}
        description={`The office has paid you ${formatRsPlain(todaysTotal)} for today's pending orders. They are settled at the restaurant amount. Older orders must be settled one by one.`}
        confirmLabel={`Settle ${todaysPending.length}`}
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => {
          void settleBulk();
        }}
        onCancel={() => setDialog({ kind: 'none' })}
      />

      {/* Bulk result */}
      <ConfirmDialog
        open={dialog.kind === 'bulk-result'}
        title="Done"
        description={dialog.kind === 'bulk-result' ? bulkResultText(dialog) : ''}
        confirmLabel="OK"
        icon={<Check size={24} className="text-success-600" />}
        onConfirm={() => setDialog({ kind: 'none' })}
        onCancel={() => setDialog({ kind: 'none' })}
      />

      {/* Undo a recorded settlement */}
      <ConfirmDialog
        open={dialog.kind === 'confirm-undo'}
        title="Undo this settlement?"
        description={
          dialog.kind === 'confirm-undo'
            ? `${dialog.order.orderNumber} goes back to pending. The recorded amount (${formatRsPlain(dialog.order.officeReceivedAmount ?? 0)}) and who received it will be removed, and that day's totals change back.`
            : ''
        }
        confirmLabel="Undo"
        variant="danger"
        icon={<Undo2 size={24} className="text-warning-600" />}
        onConfirm={() => {
          if (dialog.kind === 'confirm-undo') void undoSettle(dialog.order);
        }}
        onCancel={() => setDialog({ kind: 'none' })}
      />
    </AppShell>
  );
}