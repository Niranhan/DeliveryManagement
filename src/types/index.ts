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
  laterOrders: number;
  laterReceived: number;
  laterMargin: number;
  laterByRider: number;
  laterByCompany: number;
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

// Margin on an office order that the office paid after the duty closed:
// what the office gave minus what the rider paid the restaurant.
export const laterMarginOf = (
  order: Pick<Order, 'officeReceivedAmount' | 'paidToRestaurant'>,
): number | null =>
  order.officeReceivedAmount == null
    ? null
    : order.officeReceivedAmount - order.paidToRestaurant;

export const receiverLabel = (by: OfficeReceiver | null): string =>
  by === 'company' ? 'company' : 'you';

// The note shown in history for an order settled after its duty closed.
export const laterSettlementNote = (order: Order): string | null => {
  if (officeBadgeOf(order) !== 'settled-later' || !order.settledAt) return null;
  const day = new Date(order.settledAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  if (order.officeReceivedAmount == null) {
    return `Settled by the office on ${day}, after the duty closed. The amount was not recorded.`;
  }
  const margin = order.officeReceivedAmount - order.paidToRestaurant;
  return `Settled on ${day}, after the duty closed. The office gave ${formatRsPlain(order.officeReceivedAmount)}, received by ${receiverLabel(order.officeReceivedBy)}. You paid the restaurant ${formatRsPlain(order.paidToRestaurant)}, so the margin is ${formatMargin(margin)}.`;
};