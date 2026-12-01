import type { ReactNode } from 'react';
import type { Order } from '@/types';
import {
  formatRs,
  formatRsPlain,
  formatMargin,
  marginOf,
  officeBadgeOf,
  laterMarginOf,
  laterSettlementNote,
} from '@/types';
import { StatusBadge } from './ui/StatusBadge';
import { OfficeBadge } from './ui/OfficeBadge';
import type { OfficeBadgeDisplayState } from './ui/OfficeBadge';
import { marginCls } from '@/utils/marginDisplay';
import { ChevronRight, Trash2 } from 'lucide-react';

interface OrderCardProps {
  order: Order;
  variant?: 'active' | 'completed' | 'compact';
  onClick?: () => void;
  action?: ReactNode;
  /**
   * Only rendered on the 'active' variant. When provided, a small trash
   * button appears in the card header. The parent owns confirmation
   * and the actual delete call. This card only reports the tap.
   */
  onDelete?: () => void;
  deleting?: boolean;
}

// A waiting order marked "Paid to Office" has no settlement status yet,
// but it should still be visibly marked as an office payment.
function badgeStateOf(order: Order): OfficeBadgeDisplayState | null {
  return officeBadgeOf(order) ?? (order.collectionMode === 'office' ? 'waiting' : null);
}

export function OrderCard({
  order,
  variant = 'active',
  onClick,
  action,
  onDelete,
  deleting = false,
}: OrderCardProps) {
  const margin = marginOf(order);
  const badge = badgeStateOf(order);

  if (variant === 'completed') {
    const later = badge === 'settled-later';
    // Margin exists only when the rider received the money. It is null when
    // the company (office) received it, or for an older settlement with no amount.
    const laterMargin = later ? laterMarginOf(order) : null;
    const companyReceived =
      later && order.officeReceivedBy === 'company' && order.officeReceivedAmount != null;
    // Two columns when there is no margin to show.
    const twoCol = badge === 'pending' || (later && laterMargin === null);
    const shownAmount = later
      ? (order.officeReceivedAmount ?? 0)
      : (order.collectedFromCustomer ?? 0);
    const shownMargin = later ? (laterMargin ?? 0) : margin;
    const amountLabel = later ? 'Office gave you' : badge === 'settled' ? 'Received' : 'Collected';
    const rightLabel =
      badge === 'pending' ? 'Office owes' : companyReceived ? 'Company received' : 'Settled after close';
    const rightValue = companyReceived ? (order.officeReceivedAmount ?? 0) : order.paidToRestaurant;
    const rightCls =
      badge === 'pending'
        ? 'text-warning-700'
        : companyReceived
          ? 'text-ink-700'
          : 'text-success-600';

    return (
      <button onClick={onClick} className="no-tap w-full text-left">
        <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card transition-shadow active:shadow-card-hover">
          <div className="flex items-start justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-ink-900">{order.orderNumber}</span>
                <StatusBadge status={order.status} />
                {badge && <OfficeBadge state={badge} />}
              </div>
              <p className="mt-0.5 truncate text-sm font-medium text-ink-700">{order.restaurantName}</p>
              {order.customerReference && (
                <p className="truncate text-xs text-ink-400">Customer: {order.customerReference}</p>
              )}
            </div>
            <ChevronRight size={18} className="mt-1 shrink-0 text-ink-300" />
          </div>

          {twoCol ? (
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-ink-100 pt-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Paid</p>
                <p className="text-sm font-semibold text-ink-700">{formatRsPlain(order.paidToRestaurant)}</p>
              </div>
                <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">{rightLabel}</p>
                <p className={`text-sm font-bold ${rightCls}`}>{formatRsPlain(rightValue)}</p>
              </div>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-ink-100 pt-3">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Paid</p>
                <p className="text-sm font-semibold text-ink-700">{formatRsPlain(order.paidToRestaurant)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">{amountLabel}</p>
                <p className="text-sm font-semibold text-ink-700">{formatRsPlain(shownAmount)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Margin</p>
                <p className={`text-sm font-bold ${marginCls(shownMargin)}`}>{formatMargin(shownMargin)}</p>
              </div>
            </div>
          )}

          {later && (
            <p className="mt-2 text-xs text-ink-500">{laterSettlementNote(order)}</p>
          )}
        </div>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button onClick={onClick} className="no-tap w-full text-left">
        <div className="rounded-2xl border border-ink-100 bg-white p-3.5 shadow-card active:shadow-card-hover">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-sm font-bold text-ink-900">{order.orderNumber}</span>
              <p className="truncate text-sm text-ink-500">{order.restaurantName}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-ink-400">Paid</p>
              <p className="text-sm font-bold text-ink-900">{formatRsPlain(order.paidToRestaurant)}</p>
            </div>
          </div>
        </div>
      </button>
    );
  }

  // active
  return (
    <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-bold text-ink-900">{order.orderNumber}</span>
            <StatusBadge status={order.status} />
            {badge && <OfficeBadge state={badge} />}
          </div>
          <p className="mt-0.5 truncate text-sm font-semibold text-ink-700">{order.restaurantName}</p>
          {order.customerReference && (
            <p className="truncate text-xs text-ink-400">Customer: {order.customerReference}</p>
          )}
        </div>
        <div className="flex shrink-0 items-start gap-2">
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wide text-ink-400">Paid to restaurant</p>
            <p className="text-lg font-bold text-ink-900">{formatRs(order.paidToRestaurant)}</p>
          </div>
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              disabled={deleting}
              aria-label="Delete order"
              className="no-tap -mr-1 -mt-1 flex h-9 w-9 items-center justify-center rounded-xl text-ink-400 active:bg-danger-50 active:text-danger-600 disabled:opacity-50"
            >
              <Trash2 size={18} />
            </button>
          )}
        </div>
      </div>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}