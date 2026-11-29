import type { Order } from '@/types';
import { marginOf } from '@/types';

export interface DayStats {
  totalOrders: number;
  totalPaid: number;
  totalCollected: number;
  totalMargin: number;
  officeOwesMe: number;
  activeCount: number;
  completedCount: number;
}

export function computeStats(orders: Order[]): DayStats {
  let totalPaid = 0;
  let totalCollected = 0;
  let officeOwesMe = 0;
  let activeCount = 0;
  let completedCount = 0;

  for (const o of orders) {
    if (o.status === 'WAITING') {
      activeCount++;
      // A waiting order marked as office payment is not money the rider
      // will collect from the customer, so keep it out of paid and margin.
      if (o.collectionMode !== 'office') totalPaid += o.paidToRestaurant;
    } else if (o.status === 'COMPLETED') {
      completedCount++;
      if (o.collectedFromCustomer != null) {
        // Normal money: rider orders AND office orders settled before close.
        totalPaid += o.paidToRestaurant;
        totalCollected += o.collectedFromCustomer;
      } else if (o.collectionMode === 'office' && o.officeSettlementStatus === 'pending') {
        // The office owes this back. Shown separately, never as a loss.
        officeOwesMe += o.paidToRestaurant;
      }
      // Office orders settled after close are ignored here on purpose.
    }
  }

  return {
    totalOrders: activeCount + completedCount,
    totalPaid,
    totalCollected,
    totalMargin: totalCollected - totalPaid,
    officeOwesMe,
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