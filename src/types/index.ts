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
}

export const marginOf = (
  order: Pick<Order, 'collectedFromCustomer' | 'paidToRestaurant' | 'collectionMode'>,
): number => {
  // Office-collected orders are never a margin loss: the customer paid the
  // office directly and the paid amount becomes a receivable instead.
  if (order.collectionMode === 'office') return 0;
  if (order.collectedFromCustomer == null) return 0;
  return order.collectedFromCustomer - order.paidToRestaurant;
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
