import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { requireUserId } from '@/lib/auth';
import type { Duty, Order } from '@/types';
import { formatRsPlain } from '@/types';
import { computeStats } from '@/utils/stats';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { OrderCard } from '@/components/OrderCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatCard } from '@/components/ui/StatCard';
import { MarginStatCard } from '@/components/ui/MarginStatCard';
import { ClipboardList } from 'lucide-react';

interface DbDuty {
  id: string;
  user_id: string;
  date: string;
  status: 'OPEN' | 'CLOSED';
  opened_at: string;
  closed_at: string | null;
  closing_report_generated: boolean;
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

export function DutyDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [duty, setDuty] = useState<Duty | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      if (!id) return;
      try {
        const userId = await requireUserId();

        const [dutyRes, ordersRes, restaurantsRes] = await Promise.all([
          supabase
            .from('duties')
            .select('*')
            .eq('id', id)
            .eq('user_id', userId)
            .maybeSingle(),
          supabase
            .from('orders')
            .select('*')
            .eq('duty_id', id)
            .eq('user_id', userId)
            .order('created_at', { ascending: true }),
          supabase
            .from('restaurants')
            .select('id, name')
            .eq('user_id', userId),
        ]);

        if (dutyRes.error) throw dutyRes.error;
        if (ordersRes.error) throw ordersRes.error;
        if (restaurantsRes.error) throw restaurantsRes.error;

        if (!mounted) return;

        if (!dutyRes.data) {
          setError('Duty not found.');
          setLoading(false);
          return;
        }

        const d = dutyRes.data as DbDuty;
        setDuty({
          id: d.id,
          userId: d.user_id,
          date: d.date,
          status: d.status,
          openedAt: d.opened_at,
          closedAt: d.closed_at,
          closingReportGenerated: d.closing_report_generated,
        });

        const restaurantNames = new Map(
          (restaurantsRes.data as { id: string; name: string }[]).map((r) => [
            r.id,
            r.name,
          ]),
        );

        const mapped = (ordersRes.data as DbOrder[]).map(
          (row): Order => ({
            id: row.id,
            orderNumber: row.order_number,
            restaurantId: row.restaurant_id,
            restaurantName: restaurantNames.get(row.restaurant_id) ?? 'Unknown Restaurant',
            customerReference: row.customer_reference,
            paidToRestaurant: Number(row.paid_to_restaurant),
            collectedFromCustomer:
              row.collected_from_customer == null ? null : Number(row.collected_from_customer),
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
          }),
        );

        setOrders(mapped);
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Could not load duty.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [id]);

  // Same calculation as Home and Daily Summary, so every screen agrees.
  const stats = computeStats(orders);

  return (
    <AppShell showNav={false}>
      <PageHeader title="Duty Details" onBack={() => navigate('/history/duty')} />

      <div className="page-pad pt-2 pb-6 space-y-5">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-ink-100 bg-white p-4 text-center">
            <p className="text-sm text-danger-600">{error}</p>
          </div>
        ) : duty ? (
          <>
            <div className="rounded-2xl border border-ink-100 bg-white p-4 shadow-card">
              <p className="text-base font-bold text-ink-900">
                {new Date(duty.openedAt).toLocaleDateString('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </p>
              <p className="mt-0.5 text-xs text-ink-400">
                Status: {duty.status}
                {duty.closedAt &&
                  ` · Closed at ${new Date(duty.closedAt).toLocaleTimeString('en-US', {
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                  })}`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <StatCard label="Paid" value={formatRsPlain(stats.totalPaid)} />
              <StatCard label="Collected" value={formatRsPlain(stats.totalCollected)} />
              <div className="col-span-2">
                <MarginStatCard label="Margin" amount={stats.totalMargin} />
              </div>
              {stats.officeOwesMe > 0 && (
                <div className="col-span-2">
                  <StatCard
                    label="Office Owes Me (still pending)"
                    value={formatRsPlain(stats.officeOwesMe)}
                    tone="warning"
                    emphasis
                  />
                </div>
              )}
            </div>

                 {stats.officeCollected > 0 && (
              <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4 shadow-card">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-warning-700">
                  Collected by Office · Remaining to give
                </p>
                <p className="mt-1 text-xl font-bold text-warning-700">
                  {formatRsPlain(stats.officeCollected)}
                </p>
                <div className="mt-3 space-y-1.5 border-t border-warning-200 pt-3">
                  {stats.officeCollectedOrders.map((o) => (
                    <div key={o.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate text-ink-700">
                        {o.orderNumber} · {o.restaurantName}
                      </span>
                      <span className="shrink-0 font-semibold text-ink-900">
                        {formatRsPlain(o.officeReceivedAmount ?? 0)}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-warning-600">
                  You paid the restaurant for these orders, but the company (office) received the
                  customer's money. They count in Paid only. Margin counts only orders where you received
                  the money, so Paid minus Collected will not match it.
                </p>
              </div>
            )}

            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-400">
                Orders ({orders.length})
              </h2>
              {orders.length === 0 ? (
                <EmptyState
                  icon={<ClipboardList size={28} />}
                  title="No orders"
                  description="This duty has no orders."
                />
              ) : (
                <div className="space-y-3">
                  {orders.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      variant={o.status === 'COMPLETED' ? 'completed' : 'active'}
                      onClick={() => navigate(`/orders/${o.id}`)}
                    />
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}