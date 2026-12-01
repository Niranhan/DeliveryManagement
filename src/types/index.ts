export type OrderStatus = 'WAITING' | 'COMPLETED' | 'CANCELLED';
export type DutyStatus = 'OPEN' | 'CLOSED';
export type CollectionMode = 'rider' | 'office';
export type OfficeSettlementStatus = 'pending' | 'settled';

export interface Restaurant {
  id: string;
  name: string;
  createdAt: string;
}

export interface Duty {
  id: string;
  userId: string;
  date: string;
  status: DutyStatus;
  openedAt: string;
  closedAt: string | null;
  closingReportGenerated: boolean;
}

export interface Order {
  id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  customerReference: string;
  paidToRestaurant: number;
  collectedFromCustomer: number | null;
  status: OrderStatus;
  collectionMode: CollectionMode;
  officeSettlementStatus: OfficeSettlementStatus | null;
  settledAt: string | null;
  settledInDuty: boolean;
  officeReceivedAmount: number | null;
  officeReceivedBy: OfficeReceiver | null;
  createdAt: string;
  completedAt: string | null;
  dutyId: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
}

export interface MonthlySalary {
  id: string;
  userId: string;
  month: string;
  salaryAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SalaryAdvance {
  id: string;
  userId: string;
  amount: number;
  advanceDate: string;
  note: string;
  createdAt: string;
}

export interface CompanyLiability {
  id: string;
  userId: string;
  amount: number;
  usageDate: string;
  note: string;
  createdAt: string;
}

export interface DutyReport {
  id: string;
  userId: string;
  dutyId: string;
  reportDate: string;
  orderCount: number;
  completedOrderCount: number;
  totalPaidToRestaurants: number;
  totalCollectedFromCustomers: number;
  totalMargin: number;
  companyMoneyUsed: number;
  closedAt: string;
  createdAt: string;
}

export interface MonthlyReport {
  month: string;
  totalOrders: number;
  completedOrders: number;
  waitingOrders: number;
  totalPaid: number;
  totalCollected: number;
  deliveryMargin: number;
  salary: number | null;
  totalAdvances: number;
  totalLiabilities: number;
  amountToReceive: number | null;
  officeOrders: number;
  officePending: number;
  officeSettled: number;
  officePendingOrders: number;
  officeCollected: number;
  officeCollectedOrders: number;
}

export const marginOf = (
  order: Pick<Order, 'collectedFromCustomer' | 'paidToRestaurant'>,
): number => {
  if (order.collectedFromCustomer == null) return 0;
  return order.collectedFromCustomer - order.paidToRestaurant;
};

// An office order counts as normal collected money only when the office
// settlement wrote a collected amount (settled while the duty was open).
export const isOfficeCollected = (
  order: Pick<Order, 'collectedFromCustomer'>,
): boolean => order.collectedFromCustomer != null;

// Office orders settled after close carry no collected amount — they are
// excluded from margin math and shown as "settled later".
export const isOfficeSettledLater = (
  order: Pick<Order, 'collectionMode' | 'officeSettlementStatus' | 'settledInDuty'>,
): boolean =>
  order.collectionMode === 'office' &&
  order.officeSettlementStatus === 'settled' &&
  !order.settledInDuty;

export type OfficeBadgeState =
  | 'pending'
  | 'settled'
  | 'settled-later';

export const officeBadgeOf = (
  order: Pick<Order, 'collectionMode' | 'officeSettlementStatus' | 'settledInDuty'>,
): OfficeBadgeState | null => {
  if (order.collectionMode !== 'office') return null;
  if (order.officeSettlementStatus === 'pending') return 'pending';
  if (order.officeSettlementStatus === 'settled') {
    return order.settledInDuty ? 'settled' : 'settled-later';
  }
  return null;
};

export const isOfficeOrder = (order: Pick<Order, 'collectionMode'>): boolean =>
  order.collectionMode === 'office';

export const formatRs = (amount: number): string => {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return `${sign}Rs. ${abs.toLocaleString('en-IN')}`;
};

export const formatRsPlain = (amount: number): string => `Rs. ${amount.toLocaleString('en-IN')}`;

export const formatMargin = (amount: number): string => {
  const sign = amount < 0 ? '-' : '+';
  const abs = Math.abs(amount);
  return `${sign}Rs. ${abs.toLocaleString('en-IN')}`;
};

export type MarginTone = 'negative' | 'positive' | 'zero';

export const marginTone = (amount: number): MarginTone =>
  amount < 0 ? 'negative' : amount > 0 ? 'positive' : 'zero';

export type OfficeReceiver = 'rider' | 'company';

// Margin on an office order the office paid after the duty closed.
// It exists only when the rider received the money: what the office gave
// him minus what he paid the restaurant. When the company (office)
// received the money, the rider has no margin on that order.
export const laterMarginOf = (
  order: Pick<Order, 'officeReceivedAmount' | 'officeReceivedBy' | 'paidToRestaurant'>,
): number | null => {
  if (order.officeReceivedAmount == null || order.officeReceivedBy === 'company') return null;
  return order.officeReceivedAmount - order.paidToRestaurant;
};

// The note shown in history for an order settled after its duty closed.
export const laterSettlementNote = (order: Order): string | null => {
  if (officeBadgeOf(order) !== 'settled-later' || !order.settledAt) return null;
  const day = new Date(order.settledAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const paid = formatRsPlain(order.paidToRestaurant);
  if (order.officeReceivedAmount == null) {
    return `Settled by the office on ${day}, after the duty closed. The amount was not recorded, so it is not counted in any total.`;
  }
  const amount = formatRsPlain(order.officeReceivedAmount);
  if (order.officeReceivedBy === 'company') {
    return `Settled on ${day}, after the duty closed. The company (office) received ${amount}. You paid the restaurant ${paid}, so this order is counted in Paid only. The ${amount} is listed under Collected by Office.`;
  }
  const margin = order.officeReceivedAmount - order.paidToRestaurant;
  return `Settled on ${day}, after the duty closed. The office gave you ${amount}. You paid the restaurant ${paid}, so the margin is ${formatMargin(margin)}. Counted in Paid, Collected and Margin.`;
};