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
      totalPaid += o.paidToRestaurant;
    } else if (o.status === 'COMPLETED') {
      completedCount++;
      totalPaid += o.paidToRestaurant;
      // Office-collected orders bring no cash to the rider; the paid amount
      // becomes a receivable from the office instead.
      if (o.collectionMode === 'office') {
        if (o.officeSettlementStatus === 'pending') {
          officeOwesMe += o.paidToRestaurant;
        }
      } else {
        totalCollected += o.collectedFromCustomer ?? 0;
      }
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
    if (o.collectionMode === 'office') {
      // Customer paid the office directly — no cash collected by the
      // rider and no margin impact for this restaurant row.
      row.orderCount++;
      row.paid += o.paidToRestaurant;
      continue;
    }
    row.orderCount++;
    row.paid += o.paidToRestaurant;
    row.collected += o.collectedFromCustomer ?? 0;
    row.margin += marginOf(o);
  }
  return Array.from(map.values()).sort((a, b) => b.margin - a.margin);
}

export function orderCountByRestaurant(orders: Order[], restaurantId: string): number {
  return orders.filter((o) => o.restaurantId === restaurantId && o.status === 'COMPLETED').length;
}
