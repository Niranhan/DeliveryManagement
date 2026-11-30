import { createContext, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Duty, Order, Restaurant } from '@/types';
import type { CollectionMode } from '@/types';
import { orderService, restaurantService } from '@/services/dataService';
import { dutyService } from '@/services/dutyService';
import { monthlyReportService } from '@/services/monthlyReportService';
import { currentMonth } from '@/utils/month';

interface AppDataContextValue {
  orders: Order[];
  restaurants: Restaurant[];
  currentDuty: Duty | null;
  currentDutyOrders: Order[];
  loading: boolean;
  createOrder: (input: {
    restaurantId: string;
    restaurantName: string;
    paidToRestaurant: number;
    customerReference: string;
    collectionMode: CollectionMode;
  }) => Promise<Order>;
  completeOrder: (id: string, collected: number) => Promise<void>;
  completeOrderOffice: (id: string) => Promise<void>;
  deleteOrder: (id: string) => Promise<void>;
  addRestaurant: (name: string) => Promise<Restaurant | null>;
  updateRestaurant: (id: string, name: string) => Promise<void>;
  closeDuty: () => Promise<Duty>;
  refresh: () => Promise<void>;
}

const AppDataContext = createContext<AppDataContextValue | undefined>(
  undefined,
);

// Next order number from the orders already in memory, so no request is
// needed. The unique index on (user_id, order_number) is the safety net: if
// another device took the same number, the insert is rejected and
// dataService retries with a fresh number from the database.
function nextOrderNumberFrom(orders: Order[]): string {
  let highest = 0;
  for (const o of orders) {
    const n = Number.parseInt(o.orderNumber.replace('#', ''), 10);
    if (Number.isFinite(n) && n > highest) highest = n;
  }
  return `#${String(highest + 1).padStart(3, '0')}`;
}

// The database refuses new orders on a closed duty. That means the duty we
// remembered is out of date (it was closed from another device or tab).
function isClosedDutyError(e: unknown): boolean {
  const message = (e as { message?: string } | null)?.message ?? '';
  return /closed duty/i.test(message);
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ['orders'],
    queryFn: () => orderService.getAll(),
    staleTime: 30_000,
  });

  const restaurantsQuery = useQuery({
    queryKey: ['restaurants'],
    queryFn: () => restaurantService.getAll(),
    staleTime: 30_000,
  });

  const currentDutyQuery = useQuery({
    queryKey: ['currentDuty'],
    queryFn: () => dutyService.getCurrentDuty(),
    staleTime: 30_000,
  });

  // Start the monthly summary request now, in parallel with the other data,
  // so the Home screen does not have to wait for it afterwards.
  useEffect(() => {
    void queryClient.prefetchQuery({
      queryKey: ['monthly', currentMonth()],
      queryFn: () => monthlyReportService.getForMonth(currentMonth()),
    });
  }, [queryClient]);

  const loading =
    ordersQuery.isLoading ||
    restaurantsQuery.isLoading ||
    currentDutyQuery.isLoading;

  const loadError =
    ordersQuery.isError || restaurantsQuery.isError || currentDutyQuery.isError
      ? 'Could not load your data. Please try again.'
      : '';

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: ['restaurants'] }),
      queryClient.invalidateQueries({ queryKey: ['currentDuty'] }),
    ]);
  };

  const createOrder: AppDataContextValue['createOrder'] = async (input) => {
    // Use the open duty the app already knows. Only ask the database when
    // there is none in memory (the first order of a new duty).
    const cachedDuty = queryClient.getQueryData<Duty | null>(['currentDuty']) ?? null;
    let duty: Duty =
      cachedDuty && cachedDuty.status === 'OPEN'
        ? cachedDuty
        : await dutyService.ensureOpenDuty();

    const cachedOrders = queryClient.getQueryData<Order[]>(['orders']) ?? [];
    const orderNumber = nextOrderNumberFrom(cachedOrders);

    let order: Order;
    try {
      order = await orderService.createOrder({
        ...input,
        dutyId: duty.id,
        orderNumber,
      });
    } catch (e) {
      // The remembered duty may be out of date. Ask the database for the
      // real open duty and try once more.
      if (!isClosedDutyError(e)) throw e;
      duty = await dutyService.ensureOpenDuty();
      order = await orderService.createOrder({
        ...input,
        dutyId: duty.id,
        orderNumber,
      });
    }

    queryClient.setQueryData<Order[]>(['orders'], (prev) =>
      prev ? [order, ...prev] : [order],
    );
    queryClient.setQueryData<Duty>(['currentDuty'], duty);

    return order;
  };

  const completeOrder: AppDataContextValue['completeOrder'] = async (
    id,
    collected,
  ) => {
    const cachedOrders = queryClient.getQueryData<Order[]>(['orders']) ?? [];
    const existing = cachedOrders.find((o) => o.id === id);
    const restaurantName = existing?.restaurantName ?? 'Unknown Restaurant';

    const updated = await orderService.completeOrder(id, {
      collectedFromCustomer: collected,
      restaurantName,
    });
    if (updated) {
      queryClient.setQueryData<Order[]>(['orders'], (prev) =>
        prev ? prev.map((o) => (o.id === id ? updated : o)) : prev,
      );
    }
  };

  const completeOrderOffice: AppDataContextValue['completeOrderOffice'] = async (id) => {
    const cachedOrders = queryClient.getQueryData<Order[]>(['orders']) ?? [];
    const existing = cachedOrders.find((o) => o.id === id);
    const restaurantName = existing?.restaurantName ?? 'Unknown Restaurant';

    const updated = await orderService.completeOrderOffice(id, restaurantName);
    if (updated) {
      queryClient.setQueryData<Order[]>(['orders'], (prev) =>
        prev ? prev.map((o) => (o.id === id ? updated : o)) : prev,
      );
    }
  };

  /**
   * Optimistically removes the order from the cache, then commits to DB.
   * On failure (guard rejection or network error), rolls the cache back
   * to its previous state and re-throws so the caller can surface an
   * error. On guard rejection (row was completed in another tab), also
   * invalidates so the true server state is refetched.
   */
  const deleteOrder: AppDataContextValue['deleteOrder'] = async (id) => {
    const previous = queryClient.getQueryData<Order[]>(['orders']);

    queryClient.setQueryData<Order[]>(['orders'], (prev) =>
      prev ? prev.filter((o) => o.id !== id) : prev,
    );

    try {
      const deleted = await orderService.deleteOrder(id);
      if (!deleted) {
        // Guard rejected: the order was completed or removed elsewhere
        // between UI display and this call. Roll back the optimistic
        // removal and refresh from the server so the user sees truth.
        if (previous) queryClient.setQueryData<Order[]>(['orders'], previous);
        await queryClient.invalidateQueries({ queryKey: ['orders'] });
        throw new Error(
          'This order was completed just now and can no longer be deleted.',
        );
      }
    } catch (e) {
      if (previous) queryClient.setQueryData<Order[]>(['orders'], previous);
      throw e;
    }
  };

  const addRestaurant: AppDataContextValue['addRestaurant'] = async (name) => {
    const restaurant = await restaurantService.createRestaurant(name);
    if (!restaurant) return null;

    queryClient.setQueryData<Restaurant[]>(['restaurants'], (prev) => {
      const next = prev ? [...prev, restaurant] : [restaurant];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });

    return restaurant;
  };

  const updateRestaurant: AppDataContextValue['updateRestaurant'] = async (
    id,
    name,
  ) => {
    const updated = await restaurantService.updateRestaurant(id, name);
    if (!updated) return;

    queryClient.setQueryData<Restaurant[]>(['restaurants'], (prev) => {
      const next = prev ? prev.map((r) => (r.id === id ? updated : r)) : prev;
      return next ? [...next].sort((a, b) => a.name.localeCompare(b.name)) : next;
    });

    queryClient.setQueryData<Order[]>(['orders'], (prev) =>
      prev
        ? prev.map((o) =>
            o.restaurantId === id ? { ...o, restaurantName: updated.name } : o,
          )
        : prev,
    );
  };

  const closeDuty: AppDataContextValue['closeDuty'] = async () => {
    const closed = await dutyService.closeCurrentDuty();
    queryClient.setQueryData<Duty | null>(['currentDuty'], null);
    return closed;
  };

  const currentDuty = currentDutyQuery.data ?? null;
  const orders = ordersQuery.data ?? [];
  const restaurants = restaurantsQuery.data ?? [];

  const currentDutyOrders = useMemo(() => {
    if (!currentDuty) return [];
    return orders.filter((order) => order.dutyId === currentDuty.id);
  }, [orders, currentDuty]);

  const value: AppDataContextValue = {
    orders,
    restaurants,
    currentDuty,
    currentDutyOrders,
    loading,
    createOrder,
    completeOrder,
    completeOrderOffice,
    deleteOrder,
    addRestaurant,
    updateRestaurant,
    closeDuty,
    refresh,
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink-50">
        {loadError ? (
          <div className="px-6 text-center">
            <p className="text-sm text-danger-600">{loadError}</p>
            <button
              type="button"
              onClick={refresh}
              className="mt-4 rounded-xl bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Try Again
            </button>
          </div>
        ) : (
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
        )}
      </div>
    );
  }

  return (
    <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);

  if (!ctx) {
    throw new Error('useAppData must be used within AppDataProvider');
  }

  return ctx;
}