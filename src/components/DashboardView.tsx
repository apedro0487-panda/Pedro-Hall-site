import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Download, Edit3, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatMoney, formatShortDate, isAbortError } from '../lib/api';
import type { DashboardData, Order, Product, ProductCategory, UserRole } from '../types';

interface AdminUserRow {
  id: number;
  name: string;
  email: string;
  is_active: number;
  roles: UserRole[];
  created_at: string;
}

interface ReportRow {
  id: number;
  reporter_name: string;
  target_type: string;
  target_id: number;
  reason: string;
  status: string;
  created_at: string;
}

interface AuditLogRow {
  id: number;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details_json: string;
  created_at: string;
}

type DashTab = 'overview' | 'orders' | 'catalog' | 'governance' | 'settings';

export function DashboardView() {
  const { user, token, setAuthModalOpen, pushToast, navigateToAdmin } = usePlatform();
  const [activeTab, setActiveTab] = useState<DashTab>('overview');
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sellerOrders, setSellerOrders] = useState<Order[]>([]);
  const [sellerProducts, setSellerProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [orderFilter, setOrderFilter] = useState<string>('all');

  // Seller create / edit product form
  const [showProductForm, setShowProductForm] = useState(false);
  const [pTitle, setPTitle] = useState('');
  const [pSku, setPSku] = useState('');
  const [pCategoryId, setPCategoryId] = useState<number>(1);
  const [pPriceDollars, setPPriceDollars] = useState('149');
  const [pStock, setPStock] = useState('15');
  const [pSummary, setPSummary] = useState('');
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [editPriceDollars, setEditPriceDollars] = useState('');
  const [editStock, setEditStock] = useState('');

  // Admin state
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});

  useEffect(() => {
    setActiveTab('overview');
  }, [user?.id]);

  const loadDashboard = useCallback(
    async (signal?: AbortSignal) => {
      if (!token || !user) return;
      try {
        const [d, ownOrd, cats] = await Promise.all([
          apiFetch<DashboardData>('/api/v1/dashboard', { signal }),
          apiFetch<Order[]>('/api/v1/orders?scope=own', { signal }),
          apiFetch<ProductCategory[]>('/api/v1/categories', { signal }),
        ]);
        if (signal?.aborted) return;
        setDash(d);
        setOrders(ownOrd);
        setCategories(cats);
        setPCategoryId((prev) => (prev === 1 && cats[0] ? cats[0].id : prev));

        if (user.roles.includes('seller') || user.roles.includes('admin')) {
          const [sOrd, sProd] = await Promise.all([
            apiFetch<Order[]>(`/api/v1/orders?scope=${user.roles.includes('admin') ? 'all' : 'seller'}`, { signal }),
            apiFetch<Product[]>('/api/v1/products?mine=1', { signal }),
          ]);
          if (signal?.aborted) return;
          setSellerOrders(sOrd);
          setSellerProducts(sProd);
        }

        if (user.roles.includes('admin')) {
          const [uList, rList, aList, sList] = await Promise.all([
            apiFetch<AdminUserRow[]>('/api/v1/admin/users', { signal }),
            apiFetch<ReportRow[]>('/api/v1/admin/reports', { signal }),
            apiFetch<AuditLogRow[]>('/api/v1/admin/audit-logs', { signal }),
            apiFetch<Array<{ key: string; value: string }>>('/api/v1/admin/settings', { signal }),
          ]);
          if (signal?.aborted) return;
          setAdminUsers(uList);
          setReports(rList);
          setAuditLogs(aList);
          const map: Record<string, string> = {};
          sList.forEach((s) => {
            map[s.key] = s.value;
          });
          setSettings(map);
        }
      } catch (err) {
        if (isAbortError(err)) return;
      }
    },
    [token, user]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Role-Based Workspace Dashboard</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Sign in as a General User, Seller, Advertiser, Publisher, or Administrator to access live database metrics.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-5 rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:from-blue-700 hover:to-cyan-700 cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  const isSellerOrAdmin = user.roles.includes('seller') || user.roles.includes('admin');
  const isAdmin = user.roles.includes('admin');

  const tabs: Array<{ id: DashTab; label: string }> = [
    { id: 'overview', label: 'Overview & Analytics' },
    { id: 'orders', label: isSellerOrAdmin ? 'Orders & Fulfillment' : 'Order History' },
    ...(isSellerOrAdmin ? [{ id: 'catalog' as DashTab, label: 'Catalog & Inventory' }] : []),
    ...(isAdmin
      ? [
          { id: 'governance' as DashTab, label: 'Users & Moderation' },
          { id: 'settings' as DashTab, label: 'Settings & Audit Logs' },
        ]
      : []),
  ];

  async function handleCreateProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: pCategoryId,
          title: pTitle,
          sku: pSku,
          summary: pSummary || pTitle,
          description: pSummary || pTitle,
          priceCents: Math.round(Number(pPriceDollars) * 100),
          stockQuantity: Number(pStock),
          status: 'published',
        }),
      });
      setPTitle('');
      setPSku('');
      setPSummary('');
      setShowProductForm(false);
      pushToast('success', 'Product published to marketplace');
      await loadDashboard();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to create product');
    }
  }

  async function saveProductEdit(productId: number) {
    try {
      await apiFetch(`/api/v1/products/${productId}`, {
        method: 'PUT',
        body: JSON.stringify({
          priceCents: Math.round(Number(editPriceDollars) * 100),
          stockQuantity: Number(editStock),
        }),
      });
      setEditingProductId(null);
      pushToast('success', 'Product updated');
      await loadDashboard();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Could not update product');
    }
  }

  async function deleteProduct(id: number) {
    await apiFetch(`/api/v1/products/${id}`, { method: 'DELETE' });
    pushToast('info', 'Product archived');
    await loadDashboard();
  }

  async function updateOrderStatus(orderId: number, status: string) {
    try {
      await apiFetch(`/api/v1/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast('success', `Order updated to ${status}`);
      await loadDashboard();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update order');
    }
  }

  async function refundOrder(orderId: number) {
    try {
      await apiFetch(`/api/v1/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Refund issued from dashboard' }),
      });
      pushToast('success', 'Refund processed');
      await loadDashboard();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Refund failed');
    }
  }

  async function changeUserRole(userId: number, role: UserRole) {
    await apiFetch(`/api/v1/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    pushToast('success', `Updated role to ${role}`);
    await loadDashboard();
  }

  async function toggleUserStatus(u: AdminUserRow) {
    try {
      await apiFetch(`/api/v1/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.is_active }),
      });
      await loadDashboard();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update user status');
    }
  }

  async function resolveReport(id: number, status: 'resolved' | 'dismissed') {
    await apiFetch(`/api/v1/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadDashboard();
  }

  async function savePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
    pushToast('success', 'Platform settings updated');
    await loadDashboard();
  }

  async function downloadAdminProjectArchive() {
    if (!token) return;
    try {
      const res = await fetch('/api/v1/export/project.zip', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pedro-hall-platform.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast('success', 'Source archive downloaded');
    } catch {
      pushToast('error', 'Failed to export project archive');
    }
  }

  const bestSelling = dash?.sellerMetrics?.bestSelling ?? [];
  const maxSales = Math.max(1, ...bestSelling.map((b) => b.sales_cents));
  const filteredSellerOrders =
    orderFilter === 'all' ? sellerOrders : sellerOrders.filter((o) => o.status === orderFilter);

  return (
    <div className="space-y-6">
      {/* Executive Header + Workspace Tabs */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_28px_-18px_rgba(15,23,42,0.12)] dark:border-slate-800/90 dark:bg-slate-900/95 sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="text-xs font-semibold capitalize text-blue-600 dark:text-cyan-400">
              {dash?.primaryRole || user.roles[0]} Dashboard
            </div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Welcome back, {user.name}
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Live operational metrics, order fulfillment, catalog inventory, and platform governance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={navigateToAdmin}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open /admin Console</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </motion.button>
            )}
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Edit Profile &amp; Roles
            </motion.button>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-1 border-t border-slate-200/80 pt-4 dark:border-slate-800/80">
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="dashboardTabPill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-slate-900 dark:bg-blue-600"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: OVERVIEW & ANALYTICS */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {dash && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {dash.primaryRole === 'user' && dash.userMetrics && (
                <>
                  <KpiCard label="Total Orders" value={String(dash.userMetrics.orderStats.count)} />
                  <KpiCard label="Lifetime Spend" value={formatMoney(dash.userMetrics.orderStats.spent_cents)} />
                  <KpiCard label="Saved Threads" value={String(dash.userMetrics.bookmarkedCount.count)} />
                  <KpiCard label="Unread Messages" value={String(dash.unreadMessages)} />
                </>
              )}

              {dash.sellerMetrics?.sellerStats && (
                <>
                  <KpiCard label="Seller Revenue" value={formatMoney(dash.sellerMetrics.sellerStats.revenue_cents)} />
                  <KpiCard label="Seller Orders" value={String(dash.sellerMetrics.sellerStats.total_orders)} />
                  <KpiCard label="Catalog Products" value={String(dash.sellerMetrics.sellerStats.total_products)} />
                  <KpiCard label="Low Stock Alerts" value={String(dash.sellerMetrics.sellerStats.low_stock_count)} />
                </>
              )}

              {dash.primaryRole === 'advertiser' && dash.advertiserMetrics && (
                <>
                  <KpiCard label="Active Campaigns" value={String(dash.advertiserMetrics.total_campaigns)} />
                  <KpiCard label="Impressions" value={dash.advertiserMetrics.impressions.toLocaleString()} />
                  <KpiCard label="CTR" value={`${dash.advertiserMetrics.ctr}%`} />
                  <KpiCard
                    label="Remaining Budget"
                    value={formatMoney(dash.advertiserMetrics.remaining_budget_cents)}
                  />
                </>
              )}

              {dash.primaryRole === 'publisher' && dash.publisherMetrics && (
                <>
                  <KpiCard label="Pending Reviews" value={String(dash.publisherMetrics.pending_campaigns)} />
                  <KpiCard label="Active Ads" value={String(dash.publisherMetrics.active_campaigns)} />
                  <KpiCard label="Total Impressions" value={dash.publisherMetrics.total_impressions.toLocaleString()} />
                  <KpiCard label="Ad Revenue" value={formatMoney(dash.publisherMetrics.ad_revenue_cents)} />
                </>
              )}

              {dash.adminMetrics && (
                <>
                  <KpiCard label="Platform GMV" value={formatMoney(dash.adminMetrics.gmv_cents)} />
                  <KpiCard label="Total Users" value={String(dash.adminMetrics.total_users)} />
                  <KpiCard label="Pending Ad Approvals" value={String(dash.adminMetrics.pending_approvals)} />
                  <KpiCard label="Open Reports" value={String(dash.adminMetrics.open_reports)} />
                </>
              )}
            </div>
          )}

          {/* Visual Performance Analytics Row */}
          {bestSelling.length > 0 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-7">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Top Performing Hardware by Revenue
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Aggregated unit volume and settled revenue across active listings.
                    </p>
                  </div>
                </div>
                <div className="mt-5 space-y-4">
                  {bestSelling.map((item) => {
                    const pct = Math.max(6, Math.round((item.sales_cents / maxSales) * 100));
                    return (
                      <div key={item.id} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                            {item.title}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap ml-3">
                            {item.units_sold} sold · {formatMoney(item.sales_cents)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full rounded-full bg-linear-to-r from-blue-600 to-cyan-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Inventory &amp; Health Alerts</h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  SKUs approaching reorder threshold (5 units or fewer).
                </p>
                <div className="mt-4 space-y-2.5">
                  {(dash?.sellerMetrics?.lowStockProducts ?? []).length === 0 ? (
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      All active catalog SKUs are comfortably stocked.
                    </div>
                  ) : (
                    dash!.sellerMetrics!.lowStockProducts.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-xl border border-amber-200/80 bg-amber-50/50 px-4 py-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/20"
                      >
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{p.title}</div>
                          <div className="font-mono text-[11px] text-slate-500">{p.sku}</div>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">
                          {p.stock_quantity} left
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {/* Personal Order History Summary */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Your Recent Orders</h2>
            </div>
            {orders.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">No orders placed yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Order #</th>
                      <th className="px-5 py-3 font-semibold">Items</th>
                      <th className="px-5 py-3 font-semibold">Status</th>
                      <th className="px-5 py-3 font-semibold">Payment</th>
                      <th className="px-5 py-3 font-semibold text-right">Total</th>
                      <th className="px-5 py-3 font-semibold text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                    {orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="px-5 py-3.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {o.order_number}
                        </td>
                        <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300">
                          {o.items.map((it) => `${it.title_snapshot} ×${it.quantity}`).join(', ')}
                        </td>
                        <td className="px-5 py-3.5 font-semibold uppercase">{o.status}</td>
                        <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400">
                          {o.payment ? `${o.payment.provider} (${o.payment.status})` : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums font-semibold">
                          {formatMoney(o.total_cents)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {['pending_payment', 'paid'].includes(o.status) && (
                            <button
                              type="button"
                              onClick={() => updateOrderStatus(o.id, 'cancelled')}
                              className="rounded border border-red-300 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: ORDERS & FULFILLMENT */}
      {activeTab === 'orders' && (
        <div className="space-y-6">
          {isSellerOrAdmin ? (
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Order Fulfillment Queue</h2>
                <select
                  aria-label="Filter fulfillment orders"
                  value={orderFilter}
                  onChange={(e) => setOrderFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="processing">Processing</option>
                  <option value="shipped">Shipped</option>
                  <option value="delivered">Delivered</option>
                  <option value="refunded">Refunded</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Order #</th>
                      <th className="px-5 py-3 font-semibold">Customer</th>
                      <th className="px-5 py-3 font-semibold">Status</th>
                      <th className="px-5 py-3 font-semibold text-right">Amount</th>
                      <th className="px-5 py-3 font-semibold text-right">Fulfillment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                    {filteredSellerOrders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        <td className="px-5 py-3.5 font-mono font-semibold">{o.order_number}</td>
                        <td className="px-5 py-3.5">{o.customer_name || o.billing_name}</td>
                        <td className="px-5 py-3.5 font-semibold uppercase">{o.status}</td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums">{formatMoney(o.total_cents)}</td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex justify-end gap-1.5">
                            {o.status === 'paid' && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(o.id, 'processing')}
                                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Process
                              </button>
                            )}
                            {o.status === 'processing' && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(o.id, 'shipped')}
                                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Mark Shipped
                              </button>
                            )}
                            {o.status === 'shipped' && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(o.id, 'delivered')}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Mark Delivered
                              </button>
                            )}
                            {['paid', 'processing', 'shipped', 'delivered'].includes(o.status) && (
                              <button
                                type="button"
                                onClick={() => refundOrder(o.id)}
                                className="rounded border border-red-300 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 cursor-pointer"
                              >
                                Refund
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
              <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Your Order History</h2>
              </div>
              {orders.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No orders placed yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Order #</th>
                        <th className="px-5 py-3 font-semibold">Items</th>
                        <th className="px-5 py-3 font-semibold">Status</th>
                        <th className="px-5 py-3 font-semibold text-right">Total</th>
                        <th className="px-5 py-3 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                      {orders.map((o) => (
                        <tr key={o.id}>
                          <td className="px-5 py-3.5 font-mono font-semibold">{o.order_number}</td>
                          <td className="px-5 py-3.5">
                            {o.items.map((it) => `${it.title_snapshot} ×${it.quantity}`).join(', ')}
                          </td>
                          <td className="px-5 py-3.5 font-semibold uppercase">{o.status}</td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                            {formatMoney(o.total_cents)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {['pending_payment', 'paid'].includes(o.status) && (
                              <button
                                type="button"
                                onClick={() => updateOrderStatus(o.id, 'cancelled')}
                                className="rounded border border-red-300 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 3: CATALOG & INVENTORY */}
      {activeTab === 'catalog' && isSellerOrAdmin && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Seller Product &amp; Inventory Manager
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Publish new products, adjust pricing and stock inline, or archive SKUs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowProductForm((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:from-blue-700 hover:to-cyan-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Product</span>
            </button>
          </div>

          <AnimatePresence>
            {showProductForm && (
              <motion.form
                key="seller-product-form"
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                onSubmit={handleCreateProduct}
                className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-6"
              >
                <input
                  required
                  value={pTitle}
                  onChange={(e) => setPTitle(e.target.value)}
                  placeholder="Product title"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-2"
                />
                <input
                  required
                  value={pSku}
                  onChange={(e) => setPSku(e.target.value)}
                  placeholder="SKU (e.g. AV-DAC-09)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  aria-label="Product category"
                  value={pCategoryId}
                  onChange={(e) => setPCategoryId(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  required
                  min="1"
                  value={pPriceDollars}
                  onChange={(e) => setPPriceDollars(e.target.value)}
                  placeholder="Price ($)"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  required
                  min="0"
                  value={pStock}
                  onChange={(e) => setPStock(e.target.value)}
                  placeholder="Stock"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={pSummary}
                  onChange={(e) => setPSummary(e.target.value)}
                  placeholder="Short description..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-5"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-blue-600 cursor-pointer"
                >
                  Publish
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 font-semibold">SKU</th>
                  <th className="py-2.5 font-semibold">Product</th>
                  <th className="py-2.5 font-semibold text-right">Price</th>
                  <th className="py-2.5 font-semibold text-right">Stock</th>
                  <th className="py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sellerProducts.map((p) => {
                  const isEditing = editingProductId === p.id;
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-3 font-mono text-slate-600 dark:text-slate-400">{p.sku}</td>
                      <td className="py-3 font-medium text-slate-900 dark:text-slate-100">{p.title}</td>
                      <td className="py-3 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={editPriceDollars}
                            onChange={(e) => setEditPriceDollars(e.target.value)}
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-right text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                        ) : (
                          formatMoney(p.price_cents)
                        )}
                      </td>
                      <td
                        className={`py-3 text-right font-mono tabular-nums ${
                          p.stock_quantity <= 5 ? 'font-bold text-amber-600' : ''
                        }`}
                      >
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editStock}
                            onChange={(e) => setEditStock(e.target.value)}
                            className="w-16 rounded border border-slate-300 px-2 py-1 text-right text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                        ) : (
                          p.stock_quantity
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => saveProductEdit(p.id)}
                                className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingProductId(null)}
                                className="rounded border border-slate-300 px-2 py-1 text-[11px] dark:border-slate-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Edit ${p.title}`}
                                onClick={() => {
                                  setEditingProductId(p.id);
                                  setEditPriceDollars(String(Math.round(p.price_cents / 100)));
                                  setEditStock(String(p.stock_quantity));
                                }}
                                className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Archive ${p.title}`}
                                onClick={() => deleteProduct(p.id)}
                                className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: USERS & MODERATION (ADMIN) */}
      {activeTab === 'governance' && isAdmin && (
        <div className="space-y-6">
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
            <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">User &amp; Role Management</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-5 py-3 font-semibold">User</th>
                    <th className="px-5 py-3 font-semibold">Email</th>
                    <th className="px-5 py-3 font-semibold">Role</th>
                    <th className="px-5 py-3 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                  {adminUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3.5 font-semibold">{u.name}</td>
                      <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400">{u.email}</td>
                      <td className="px-5 py-3.5">
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={u.roles[0] || 'user'}
                          onChange={(e) => changeUserRole(u.id, e.target.value as UserRole)}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="user">user</option>
                          <option value="seller">seller</option>
                          <option value="advertiser">advertiser</option>
                          <option value="publisher">publisher</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => toggleUserStatus(u)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {u.is_active ? 'Active (Suspend)' : 'Suspended (Activate)'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Moderation Queue</h2>
            <div className="mt-3 space-y-2.5">
              {reports.length === 0 ? (
                <p className="text-xs text-slate-500">No moderation reports submitted.</p>
              ) : (
                reports.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {r.target_type} #{r.target_id} · {r.status}
                      </span>
                      <span className="text-slate-500">{r.reporter_name}</span>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">{r.reason}</p>
                    {r.status === 'open' && (
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => resolveReport(r.id, 'resolved')}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => resolveReport(r.id, 'dismissed')}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] dark:border-slate-700 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: PLATFORM SETTINGS & AUDIT LOGS (ADMIN) */}
      {activeTab === 'settings' && isAdmin && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Platform Settings</h2>
            <form onSubmit={savePlatformSettings} className="mt-4 space-y-3">
              {Object.entries(settings).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <label htmlFor={`set-${k}`} className="font-mono text-xs text-slate-600 dark:text-slate-400">
                    {k}
                  </label>
                  <input
                    id={`set-${k}`}
                    value={v}
                    onChange={(e) => setSettings((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="w-44 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  Save Settings
                </button>
                <button
                  type="button"
                  onClick={downloadAdminProjectArchive}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export Source Archive</span>
                </button>
              </div>
            </form>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-7">
            <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Platform Audit Logs</h2>
            </div>
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Timestamp</th>
                    <th className="px-4 py-2.5 font-semibold">Actor</th>
                    <th className="px-4 py-2.5 font-semibold">Action</th>
                    <th className="px-4 py-2.5 font-semibold">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                  {auditLogs.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                        {formatShortDate(a.created_at)}
                      </td>
                      <td className="px-4 py-2.5">{a.actor_name || 'System'}</td>
                      <td className="px-4 py-2.5 font-mono">{a.action}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">
                        {a.entity_type} #{a.entity_id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function KpiCard({ label, value }: { label: string; value: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      whileHover={{ y: -2 }}
      className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95"
    >
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{value}</div>
    </motion.div>
  );
}
