import type { CollectionMode, OfficeReceiver, Order, Restaurant } from '@/types';
import { supabase } from '@/lib/supabase';
import { requireUserId } from '@/lib/auth';

interface DbRestaurant {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface DbOrder {
  id: string;
  user_id: string;
  order_number: string;
  restaurant_id: string;
  customer_reference: string;
  paid_to_restaurant: number;
  collected_from_customer: number | null;
  status: 'WAITING' | 'COMPLETED' | 'CANCELLED';
  collection_mode: string | null;
  office_settlement_status: string | null;
  settled_at: string | null;
  settled_in_duty: boolean | null;
  office_received_amount: number | null;
  office_received_by: string | null;
  created_at: string;
  completed_at: string | null;
  duty_id: string;
}

function mapRestaurant(row: DbRestaurant): Restaurant {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
  };
}

function mapOrder(row: DbOrder, restaurantName: string): Order {
  return {
    id: row.id,
    orderNumber: row.order_number,
    restaurantId: row.restaurant_id,
    restaurantName,
    customerReference: row.customer_reference,
    paidToRestaurant: Number(row.paid_to_restaurant),
    collectedFromCustomer:
      row.collected_from_customer == null
        ? null
        : Number(row.collected_from_customer),
    status: row.status,
    collectionMode: row.collection_mode === 'office' ? 'office' : 'rider',
    officeSettlementStatus:
      row.office_settlement_status === 'pending' || row.office_settlement_status === 'settled'
        ? row.office_settlement_status
        : null,
    settledAt: row.settled_at,
    settledInDuty: row.settled_in_duty === true,
    officeReceivedAmount:
      row.office_received_amount == null ? null : Number(row.office_received_amount),
    officeReceivedBy:
      row.office_received_by === 'rider' || row.office_received_by === 'company'
        ? row.office_received_by
        : null,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    dutyId: row.duty_id,
  };
}

async function fetchRestaurants(): Promise<Restaurant[]> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('restaurants')
    .select('*')
    .eq('user_id', userId)
    .order('name', { ascending: true });

  if (error) throw error;

  return (data as DbRestaurant[]).map(mapRestaurant);
}

async function fetchOrders(): Promise<Order[]> {
  const userId = await requireUserId();
  const [restaurantResult, orderResult] = await Promise.all([
    supabase
      .from('restaurants')
      .select('id, name')
      .eq('user_id', userId),

    supabase
      .from('orders')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  ]);

  if (restaurantResult.error) throw restaurantResult.error;
  if (orderResult.error) throw orderResult.error;

  const restaurantNames = new Map(
    (restaurantResult.data as { id: string; name: string }[]).map((r) => [
      r.id,
      r.name,
    ]),
  );

  return (orderResult.data as DbOrder[]).map((row) =>
    mapOrder(row, restaurantNames.get(row.restaurant_id) ?? 'Unknown Restaurant'),
  );
}

// Fetches only the single most recent order — stays fast permanently,
// unlike scanning the full order history.
async function nextOrderNumber(): Promise<string> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('orders')
    .select('order_number')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) throw error;

  const highest =
    data && data.length > 0
      ? Number.parseInt(String(data[0].order_number).replace('#', ''), 10)
      : 0;

  return `#${String((Number.isFinite(highest) ? highest : 0) + 1).padStart(3, '0')}`;
}

export const orderService = {
  async getAll(): Promise<Order[]> {
    return fetchOrders();
  },

  async getActive(): Promise<Order[]> {
    const orders = await fetchOrders();
    return orders.filter((order) => order.status === 'WAITING');
  },

  async getCompleted(): Promise<Order[]> {
    const orders = await fetchOrders();
    return orders.filter((order) => order.status === 'COMPLETED');
  },

  async getById(id: string): Promise<Order | undefined> {
    const orders = await fetchOrders();
    return orders.find((order) => order.id === id);
  },

  // dutyId is now passed in by the caller (already known from cached
  // currentDuty) instead of being fetched again here.
  async createOrder(input: {
    restaurantId: string;
    restaurantName: string;
    paidToRestaurant: number;
    customerReference: string;
       collectionMode: CollectionMode;
    dutyId: string;
    // Passed in by the caller when it already knows the next number.
    // If left out, the next number is read from the database as before.
    orderNumber?: string;
  }): Promise<Order> {
    const userId = await requireUserId();
    const orderNumber = input.orderNumber ?? (await nextOrderNumber());

    const base = {
      user_id: userId,
      restaurant_id: input.restaurantId,
      customer_reference: input.customerReference.trim(),
      paid_to_restaurant: input.paidToRestaurant,
      collection_mode: input.collectionMode,
      duty_id: input.dutyId,
    };

    const { data, error } = await supabase
      .from('orders')
      .insert({
        ...base,
        order_number: orderNumber,
        collected_from_customer: null,
        status: 'WAITING',
      })
      .select()
      .single();

    if (error && error.code === '23505') {
      const retryNumber = await nextOrderNumber();
      const { data: retryData, error: retryError } = await supabase
        .from('orders')
        .insert({
          ...base,
          order_number: retryNumber,
          collected_from_customer: null,
          status: 'WAITING',
        })
        .select()
        .single();

      if (retryError) throw retryError;

      return mapOrder(retryData as DbOrder, input.restaurantName);
    }

    if (error) throw error;

    return mapOrder(data as DbOrder, input.restaurantName);
  },

  // restaurantName is now passed in by the caller (already known from the
  // cached orders list) instead of re-fetching all restaurants here.
   async completeOrder(
    id: string,
    input: { collectedFromCustomer: number; restaurantName: string },
  ): Promise<Order | undefined> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('orders')
      .update({
        status: 'COMPLETED',
        completed_at: new Date().toISOString(),
        collected_from_customer: input.collectedFromCustomer,
        // An order created as "office" but collected by the rider must
        // become a normal rider order, or the database rejects it.
        collection_mode: 'rider',
        office_settlement_status: null,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('status', 'WAITING')
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error('Order not found, not yours, or already completed.');

    return mapOrder(data as DbOrder, input.restaurantName);
  },

  // One update, setting exactly the required fields. The database keeps
  // collected_from_customer null for office orders.
  async completeOrderOffice(
    id: string,
    restaurantName: string,
  ): Promise<Order | undefined> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('orders')
      .update({
        status: 'COMPLETED',
        completed_at: new Date().toISOString(),
        collection_mode: 'office',
        office_settlement_status: 'pending',
        collected_from_customer: null,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('status', 'WAITING')
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) throw new Error('Order not found, not yours, or already completed.');

    return mapOrder(data as DbOrder, restaurantName);
  },

  async getPendingOfficeOrders(): Promise<Order[]> {
    const userId = await requireUserId();
    const [restaurantResult, orderResult] = await Promise.all([
      supabase.from('restaurants').select('id, name').eq('user_id', userId),
      supabase
        .from('orders')
        .select('*')
        .eq('user_id', userId)
        .eq('collection_mode', 'office')
        .eq('office_settlement_status', 'pending')
        .order('completed_at', { ascending: false }),
    ]);

    if (restaurantResult.error) throw restaurantResult.error;
    if (orderResult.error) throw orderResult.error;

    const restaurantNames = new Map(
      (restaurantResult.data as { id: string; name: string }[]).map((r) => [r.id, r.name]),
    );

    return (orderResult.data as DbOrder[]).map((row) =>
      mapOrder(row, restaurantNames.get(row.restaurant_id) ?? 'Unknown Restaurant'),
    );
  },

  // Re-reads the order's duty status fresh from the database right before
  // settling — cached duty state may be stale (another tab may have closed it).
    async getDutyStatusForOrder(id: string): Promise<'OPEN' | 'CLOSED' | null> {
    const userId = await requireUserId();

    const { data: orderRow, error: orderErr } = await supabase
      .from('orders')
      .select('duty_id')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (orderErr) throw orderErr;
    if (!orderRow) return null;

    const { data: dutyRow, error: dutyErr } = await supabase
      .from('duties')
      .select('status')
      .eq('id', (orderRow as { duty_id: string }).duty_id)
      .eq('user_id', userId)
      .maybeSingle();
    if (dutyErr) throw dutyErr;

    return (dutyRow as { status: 'OPEN' | 'CLOSED' } | null)?.status ?? null;
  },

  // Settled while duty is OPEN: writes the received amount so the order
  // counts as normally collected money for that day.
  async settleOfficeOrderInDuty(id: string, amountReceived: number): Promise<boolean> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('orders')
      .update({
        office_settlement_status: 'settled',
        settled_at: new Date().toISOString(),
        collected_from_customer: amountReceived,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('collection_mode', 'office')
      .eq('office_settlement_status', 'pending')
      .select('id');

    if (error) throw error;
    return (data?.length ?? 0) > 0;
  },

  // Settled while duty is CLOSED: only the settlement fields change. No
  // collected amount is written, so the order stays outside that day's
  // collected totals.
   // Settled while the duty is CLOSED: records how much the office gave and
  // who received it. No collected amount is written, so the closed day's
  // totals stay frozen. The database requires both values.
  async settleOfficeOrderAfterClose(
    id: string,
    amountReceived: number,
    receivedBy: OfficeReceiver,
  ): Promise<boolean> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('orders')
      .update({
        office_settlement_status: 'settled',
        settled_at: new Date().toISOString(),
        office_received_amount: amountReceived,
        office_received_by: receivedBy,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('collection_mode', 'office')
      .eq('office_settlement_status', 'pending')
      .select('id');

    if (error) throw error;
    return (data?.length ?? 0) > 0;
  },

  // Undo rules:
  // - settled_in_duty + OPEN duty   -> status, settled_at AND collected null
  // - settled_in_duty + CLOSED duty -> locked, returns 'locked'
  // - settled after close           -> only status + settled_at
  async undoOfficeSettlement(
    id: string,
  ): Promise<'done' | 'locked' | 'not-found'> {
    const userId = await requireUserId();

    const { data: orderRow, error: orderErr } = await supabase
      .from('orders')
      .select('duty_id, settled_in_duty')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (orderErr) throw orderErr;
    if (!orderRow) return 'not-found';

    const row = orderRow as { duty_id: string; settled_in_duty: boolean | null };
    const settledInDuty = row.settled_in_duty === true;

    const { data: dutyRow, error: dutyErr } = await supabase
      .from('duties')
      .select('status')
      .eq('id', row.duty_id)
      .maybeSingle();
    if (dutyErr) throw dutyErr;
    const dutyStatus = (dutyRow as { status: 'OPEN' | 'CLOSED' } | null)?.status ?? null;

    if (settledInDuty && dutyStatus === 'CLOSED') return 'locked';

    const payload: Record<string, unknown> = {
      office_settlement_status: 'pending',
      settled_at: null,
    };
    if (settledInDuty && dutyStatus === 'OPEN') {
      payload.collected_from_customer = null;
    }

    const { data, error } = await supabase
      .from('orders')
      .update(payload)
      .eq('id', id)
      .eq('user_id', userId)
      .eq('collection_mode', 'office')
      .eq('office_settlement_status', 'settled')
      .select('id');

    if (error) throw error;
    return (data?.length ?? 0) > 0 ? 'done' : 'not-found';
  },

  /**
   * Hard-deletes a WAITING order. Guarded by .eq('status', 'WAITING')
   * so a race where the order is completed in another tab between UI
   * display and this call safely no-ops instead of removing a
   * COMPLETED order (which would corrupt duty totals).
   *
   * Also scoped by .eq('user_id', userId) as belt-and-suspenders next
   * to the RLS policy "Users can delete orders of their open duties" —
   * RLS remains the real authorization boundary; this just ensures the
   * client can't accidentally issue a delete that fans out beyond the
   * intended row if the policy is ever loosened.
   *
   * Returns true if a row was actually deleted, false if the guard
   * rejected (row was already completed, already gone, or in a
   * closed duty which RLS refuses).
   */
  async deleteOrder(id: string): Promise<boolean> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('orders')
      .delete()
      .eq('id', id)
      .eq('user_id', userId)
      .eq('status', 'WAITING')
      .select('id');

    if (error) throw error;
    return (data?.length ?? 0) > 0;
  },
};

export const officeSettlementService = {
  async getAll(): Promise<{ pending: Order[]; settled: Order[] }> {
    const userId = await requireUserId();
    const [restaurantResult, orderResult] = await Promise.all([
      supabase.from('restaurants').select('id, name').eq('user_id', userId),
      supabase
        .from('orders')
        .select('*')
        .eq('user_id', userId)
        .eq('collection_mode', 'office')
        .in('office_settlement_status', ['pending', 'settled'])
        .order('completed_at', { ascending: false }),
    ]);

    if (restaurantResult.error) throw restaurantResult.error;
    if (orderResult.error) throw orderResult.error;

    const restaurantNames = new Map(
      (restaurantResult.data as { id: string; name: string }[]).map((r) => [r.id, r.name]),
    );

    const mapped = (orderResult.data as DbOrder[]).map((row) =>
      mapOrder(row, restaurantNames.get(row.restaurant_id) ?? 'Unknown Restaurant'),
    );
    return {
      pending: mapped.filter((o) => o.officeSettlementStatus === 'pending'),
      settled: mapped.filter((o) => o.officeSettlementStatus === 'settled'),
    };
  },
};

export const restaurantService = {
  async getAll(): Promise<Restaurant[]> {
    return fetchRestaurants();
  },

  async getById(id: string): Promise<Restaurant | undefined> {
    const { data, error } = await supabase
      .from('restaurants')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return undefined;

    return mapRestaurant(data as DbRestaurant);
  },

  // Relies on the restaurants_user_name_uk unique index instead of a
  // separate nameExists() pre-check — one round trip instead of two.
  // Returns null on a duplicate name, same contract callers already expect.
  async createRestaurant(name: string): Promise<Restaurant | null> {
    const userId = await requireUserId();

    const { data, error } = await supabase
      .from('restaurants')
      .insert({
        user_id: userId,
        name: name.trim(),
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        return null;
      }
      throw error;
    }

    return mapRestaurant(data as DbRestaurant);
  },

  async updateRestaurant(
    id: string,
    name: string,
  ): Promise<Restaurant | undefined> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from('restaurants')
      .update({
        name: name.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) return undefined;

    return mapRestaurant(data as DbRestaurant);
  },

  // Kept for any live "this name is taken" typing feedback elsewhere in
  // the UI — no longer used by the create/write path above.
  async nameExists(name: string): Promise<boolean> {
    const target = name.trim();
    const userId = await requireUserId();

    const { data, error } = await supabase
      .from('restaurants')
      .select('id')
      .eq('user_id', userId)
      .ilike('name', target)
      .limit(1);

    if (error) throw error;

    return (data?.length ?? 0) > 0;
  },
};