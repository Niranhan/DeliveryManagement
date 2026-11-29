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
      // Amount-based: any completed order with a collected amount counts as
      // collected money — rider orders AND office orders settled before close.
      if (o.collectedFromCustomer != null) {
        totalCollected += o.collectedFromCustomer;
      } else if (o.collectionMode === 'office' && o.officeSettlementStatus === 'pending') {
        officeOwesMe += o.paidToRestaurant;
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
    if (o.collectedFromCustomer != null) {
      row.orderCount++;
      row.paid += o.paidToRestaurant;
      row.collected += o.collectedFromCustomer;
      row.margin += marginOf(o);
    } else {
      // No collected amount (pending office, settled after close) — counts
      // toward paid but contributes no cash and no margin for this row.
      row.orderCount++;
      row.paid += o.paidToRestaurant;
    }
  }
  return Array.from(map.values()).sort((a, b) => b.margin - a.margin);
}

export function orderCountByRestaurant(orders: Order[], restaurantId: string): number {
  return orders.filter((o) => o.restaurantId === restaurantId && o.status === 'COMPLETED').length;
}
