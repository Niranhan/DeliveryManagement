import type { Order } from '@/types';
import { marginOf, isOfficeSettledLater } from '@/types';

export interface DayStats {
  totalOrders: number;
  totalPaid: number;
  totalCollected: number;
  totalMargin: number;
  officeOwesMe: number;
  // Office orders paid after their duty closed and received by the company
  // (office). Counted in Paid only; the money stays with the company.
  officeCollected: number;
  officeCollectedOrders: Order[];
  activeCount: number;
  completedCount: number;
}

export function computeStats(orders: Order[]): DayStats {
  let totalPaid = 0;
  let totalCollected = 0;
  let officeOwesMe = 0;
  let officeCollected = 0;
  let companyPaid = 0;
  let activeCount = 0;
  let completedCount = 0;
  const officeCollectedOrders: Order[] = [];

  for (const o of orders) {
    if (o.status === 'WAITING') {
      activeCount++;
      // A waiting order marked "Paid to Office" is not money the rider will
      // collect from the customer, so keep it out of paid and margin.
      if (o.collectionMode !== 'office') totalPaid += o.paidToRestaurant;
    } else if (o.status === 'COMPLETED') {
      completedCount++;
      if (o.collectedFromCustomer != null) {
        // Rider orders AND office orders settled before the duty closed.
        totalPaid += o.paidToRestaurant;
        totalCollected += o.collectedFromCustomer;
      } else if (o.collectionMode === 'office' && o.officeSettlementStatus === 'pending') {
        // The office owes this back. Shown separately, never as a loss.
        officeOwesMe += o.paidToRestaurant;
      } else if (isOfficeSettledLater(o) && o.officeReceivedAmount != null) {
        // Settled after the duty closed, with a recorded amount.
        totalPaid += o.paidToRestaurant;
        if (o.officeReceivedBy === 'company') {
          // The rider paid the restaurant but never got the money.
          companyPaid += o.paidToRestaurant;
          officeCollected += o.officeReceivedAmount;
          officeCollectedOrders.push(o);
        } else {
          totalCollected += o.officeReceivedAmount;
        }
      }
      // Older settlements with no recorded amount stay out of every total.
    }
  }

  return {
    totalOrders: activeCount + completedCount,
    totalPaid,
    totalCollected,
    // Margin ignores orders the company received: there is nothing to
    // subtract the restaurant payment from.
    totalMargin: totalCollected - (totalPaid - companyPaid),
    officeOwesMe,
    officeCollected,
    officeCollectedOrders,
    activeCount,
    completedCount,
  };
}

export interface RestaurantBreakdownRow {
  restaurantId: string;
  restaurantName: string;
  orderCount: number;
  paid: number;
  collected: number;
  margin: number;
}

export function computeRestaurantBreakdown(orders: Order[]): RestaurantBreakdownRow[] {
  const map = new Map<string, RestaurantBreakdownRow>();
  for (const o of orders) {
    if (o.status !== 'COMPLETED') continue;
    let row = map.get(o.restaurantId);
    if (!row) {
      row = {
        restaurantId: o.restaurantId,
        restaurantName: o.restaurantName,
        orderCount: 0,
        paid: 0,
        collected: 0,
        margin: 0,
      };
      map.set(o.restaurantId, row);
    }
    row.orderCount++;
    // Only orders with a collected amount add money and margin, so
    // paid - collected always equals margin in this table.
    if (o.collectedFromCustomer != null) {
      row.paid += o.paidToRestaurant;
      row.collected += o.collectedFromCustomer;
      row.margin += marginOf(o);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.margin - a.margin);
}

export function orderCountByRestaurant(orders: Order[], restaurantId: string): number {
  return orders.filter((o) => o.restaurantId === restaurantId && o.status === 'COMPLETED').length;
}

export interface LaterSettlementStats {
  count: number;
  received: number;
  margin: number;
  byRider: number;
  byCompany: number;
  unrecorded: number;
}

// Office orders the office paid after their duty closed. Used for the
// summary on the Pending from Office screen. Margin counts only money the
// rider received.
export function computeLaterSettlements(orders: Order[]): LaterSettlementStats {
  const stats: LaterSettlementStats = {
    count: 0,
    received: 0,
    margin: 0,
    byRider: 0,
    byCompany: 0,
    unrecorded: 0,
  };
  for (const o of orders) {
    if (
      o.status !== 'COMPLETED' ||
      o.collectionMode !== 'office' ||
      o.officeSettlementStatus !== 'settled' ||
      o.settledInDuty
    ) {
      continue;
    }
    stats.count++;
    if (o.officeReceivedAmount == null) {
      stats.unrecorded++;
      continue;
    }
    stats.received += o.officeReceivedAmount;
    if (o.officeReceivedBy === 'company') {
      stats.byCompany += o.officeReceivedAmount;
    } else {
      stats.byRider += o.officeReceivedAmount;
      stats.margin += o.officeReceivedAmount - o.paidToRestaurant;
    }
  }
  return stats;
}