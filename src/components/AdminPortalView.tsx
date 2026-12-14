import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Coins,
  Download,
  Edit3,
  LayoutGrid,
  Megaphone,
  Moon,
  Package,
  Plus,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Sun,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatMoney, formatShortDate, isAbortError } from '../lib/api';
import type { Campaign, DashboardData, Order, Product, ProductCategory, UserRole } from '../types';

type AdminSection = 'overview' | 'users' | 'orders' | 'catalog' | 'moderation' | 'system';

interface AdminUserRow {
  id: number;
  name: string;
  email: string;
  wallet_balance_cents: number;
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

const NAV_SECTIONS: Array<{ id: AdminSection; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'users', label: 'Users & Wallets', icon: Users },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'catalog', label: 'Catalog', icon: Package },
  { id: 'moderation', label: 'Ads & Moderation', icon: Megaphone },
  { id: 'system', label: 'System & Audit', icon: Settings },
];

export function AdminPortalView() {
  const {
    user,
    token,
    theme,
    toggleTheme,
    login,
    logout,
    navigateToStorefront,
    pushToast,
    demoAccounts,
  } = usePlatform();

  const [section, setSection] = useState<AdminSection>('overview');
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');

  // Login gate state
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Admin inline forms
  const [creditUserId, setCreditUserId] = useState<number | null>(null);
  const [creditDollars, setCreditDollars] = useState('50');
  const [creditNote, setCreditNote] = useState('Executive wallet credit');
  const [editingProductId, setEditingProductId] = useState<number | null>(null);
  const [editPriceDollars, setEditPriceDollars] = useState('');
  const [editStock, setEditStock] = useState('');
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newProdTitle, setNewProdTitle] = useState('');
  const [newProdSku, setNewProdSku] = useState('');
  const [newProdCatId, setNewProdCatId] = useState(1);
  const [newProdPrice, setNewProdPrice] = useState('149');
  const [newProdStock, setNewProdStock] = useState('20');
  const [newProdSummary, setNewProdSummary] = useState('');

  const isAdmin = Boolean(user?.roles.includes('admin'));

  const loadAdminData = useCallback(
    async (signal?: AbortSignal) => {
      if (!token || !isAdmin) return;
      try {
        const [d, uList, oList, pList, cats, campList, rList, aList, sList] = await Promise.all([
          apiFetch<DashboardData>('/api/v1/dashboard', { signal }),
          apiFetch<AdminUserRow[]>('/api/v1/admin/users', { signal }),
          apiFetch<Order[]>('/api/v1/orders?scope=all', { signal }),
          apiFetch<Product[]>('/api/v1/products?mine=1', { signal }),
          apiFetch<ProductCategory[]>('/api/v1/categories', { signal }),
          apiFetch<Campaign[]>('/api/v1/campaigns', { signal }),
          apiFetch<ReportRow[]>('/api/v1/admin/reports', { signal }),
          apiFetch<AuditLogRow[]>('/api/v1/admin/audit-logs', { signal }),
          apiFetch<Array<{ key: string; value: string }>>('/api/v1/admin/settings', { signal }),
        ]);
        if (signal?.aborted) return;
        setDash(d);
        setAdminUsers(uList);
        setOrders(oList);
        setProducts(pList);
        setCategories(cats);
        setNewProdCatId((prev) => (prev === 1 && cats[0] ? cats[0].id : prev));
        setCampaigns(campList);
        setReports(rList);
        setAuditLogs(aList);
        const sMap: Record<string, string> = {};
        sList.forEach((item) => {
          sMap[item.key] = item.value;
        });
        setSettings(sMap);
      } catch (err) {
        if (isAbortError(err)) return;
      }
    },
    [token, isAdmin]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAdminData(controller.signal);
    return () => controller.abort();
  }, [loadAdminData]);

  async function handleAdminGateLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    try {
      await login(emailInput, passwordInput);
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Admin authentication failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function quickAdminLogin() {
    const adminAcc = demoAccounts.find((a) => a.roles.includes('admin'));
    if (!adminAcc) return;
    setAuthBusy(true);
    try {
      await login(adminAcc.email, 'MeridianDemo!2026');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCreditWallet(userId: number) {
    const amountCents = Math.round(Number(creditDollars) * 100);
    try {
      await apiFetch(`/api/v1/admin/users/${userId}/wallet-credit`, {
        method: 'POST',
        body: JSON.stringify({ amountCents, note: creditNote }),
      });
      setCreditUserId(null);
      pushToast('success', `Credited ${formatMoney(amountCents)} to user wallet`);
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to credit wallet');
    }
  }

  async function changeUserRole(userId: number, role: UserRole) {
    await apiFetch(`/api/v1/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    pushToast('success', `Updated role to ${role}`);
    await loadAdminData();
  }

  async function toggleUserStatus(u: AdminUserRow) {
    try {
      await apiFetch(`/api/v1/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.is_active }),
      });
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update user status');
    }
  }

  async function updateOrderStatus(orderId: number, status: string) {
    try {
      await apiFetch(`/api/v1/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast('success', `Order #${orderId} updated to ${status}`);
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update order');
    }
  }

  async function refundOrder(orderId: number) {
    try {
      await apiFetch(`/api/v1/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Issued from Pedro Hall Admin Command Center' }),
      });
      pushToast('success', 'Refund processed');
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Refund failed');
    }
  }

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: newProdCatId,
          title: newProdTitle,
          sku: newProdSku,
          summary: newProdSummary || newProdTitle,
          description: newProdSummary || newProdTitle,
          priceCents: Math.round(Number(newProdPrice) * 100),
          stockQuantity: Number(newProdStock),
          status: 'published',
        }),
      });
      setNewProdTitle('');
      setNewProdSku('');
      setNewProdSummary('');
      setShowAddProduct(false);
      pushToast('success', 'Product published');
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to publish product');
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
      await loadAdminData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Could not update product');
    }
  }

  async function deleteProduct(id: number) {
    await apiFetch(`/api/v1/products/${id}`, { method: 'DELETE' });
    pushToast('info', 'Product archived');
    await loadAdminData();
  }

  async function reviewCampaign(id: number, decision: 'approve' | 'reject') {
    await apiFetch(`/api/v1/campaigns/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, notes: decision === 'approve' ? 'Approved in Admin Portal' : 'Policy review' }),
    });
    pushToast('success', `Campaign ${decision}d`);
    await loadAdminData();
  }

  async function resolveReport(id: number, status: 'resolved' | 'dismissed') {
    await apiFetch(`/api/v1/admin/reports/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    pushToast('success', `Report ${status}`);
    await loadAdminData();
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch('/api/v1/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
    pushToast('success', 'Platform settings updated');
    await loadAdminData();
  }

  async function exportArchive() {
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
      pushToast('error', 'Failed to export archive');
    }
  }

  // Executive Access Gate when not signed in as admin
  if (!user || !isAdmin) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.22),transparent_60%)] p-6 text-slate-100">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md rounded-2xl border border-slate-800/90 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br from-blue-600 to-cyan-500 font-display text-sm font-extrabold text-white shadow-md">
                P
              </div>
              <div>
                <div className="font-display text-base font-bold text-white">Pedro Hall Admin</div>
                <div className="text-[11px] text-slate-400">Executive Command Portal</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigateToStorefront('marketplace')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Storefront</span>
            </button>
          </div>

          {user && !isAdmin ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-xl border border-amber-800/60 bg-amber-950/40 p-4 text-xs text-amber-200">
                Signed in as <span className="font-semibold">{user.email}</span> ({user.roles.join(', ')}). Administrator
                privileges are required for `/admin`.
              </div>
              <div className="flex gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={quickAdminLogin}
                  disabled={authBusy}
                  className="flex-1 rounded-xl bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Switch to Admin Account
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={logout}
                  className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Sign Out
                </motion.button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleAdminGateLogin} className="mt-6 space-y-4">
              <div>
                <label htmlFor="adm-email" className="block text-xs font-medium text-slate-300">
                  Administrator Email
                </label>
                <input
                  id="adm-email"
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="admin@meridian.local"
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
                />
              </div>
              <div>
                <label htmlFor="adm-pass" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                <input
                  id="adm-pass"
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                />
              </div>
              <motion.button
                type="submit"
                disabled={authBusy}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                className="w-full rounded-xl bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-950/50 cursor-pointer"
              >
                {authBusy ? 'Verifying Credentials...' : 'Enter Command Center'}
              </motion.button>
              <div className="border-t border-slate-800 pt-4">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={quickAdminLogin}
                  disabled={authBusy}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2 text-xs font-medium text-cyan-300 hover:bg-slate-800 cursor-pointer"
                >
                  Quick Demo Sign-In (Alex Rivera · Admin)
                </motion.button>
              </div>
            </form>
          )}
        </motion.div>
      </div>
    );
  }

  const bestSelling = dash?.sellerMetrics?.bestSelling ?? [];
  const maxSales = Math.max(1, ...bestSelling.map((b) => b.sales_cents));
  const series = [...(dash?.adminMetrics?.recent_orders_series ?? [])].reverse();
  const maxSeriesVal = Math.max(1000, ...series.map((s) => s.total_cents));

  const filteredUsers = adminUsers.filter(
    (u) =>
      !searchTerm.trim() ||
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredOrders = orders.filter((o) => {
    const matchesStatus = orderStatusFilter === 'all' || o.status === orderStatusFilter;
    const matchesQ =
      !searchTerm.trim() ||
      o.order_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (o.customer_name || '').toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesQ;
  });

  const pendingCampaigns = campaigns.filter((c) => c.status === 'pending');

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Executive Left Sidebar */}
      <aside className="w-full shrink-0 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-900/95 lg:w-64 lg:border-r lg:border-b-0">
        <div className="flex h-full flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br from-blue-600 to-cyan-500 font-display text-sm font-extrabold text-white shadow-sm">
                  P
                </div>
                <div>
                  <div className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                    Pedro Hall
                  </div>
                  <div className="text-[11px] font-medium text-blue-600 dark:text-cyan-400">Admin Console</div>
                </div>
              </div>
            </div>

            <nav aria-label="Admin sections" className="mt-6 grid grid-cols-3 gap-1.5 lg:grid-cols-1">
              {NAV_SECTIONS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setSection(item.id)}
                    className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="admin-sidebar-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-linear-to-r from-blue-600 to-cyan-600 shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="relative z-10 truncate">{item.label}</span>
                  </motion.button>
                );
              })}
            </nav>
          </div>

          <div className="mt-6 space-y-2 border-t border-slate-200/80 pt-4 dark:border-slate-800/80">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => navigateToStorefront('marketplace')}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Return to Storefront</span>
            </motion.button>
          </div>
        </div>
      </aside>

      {/* Main Executive Canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-6 py-4 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Pedro Hall / Admin / <span className="capitalize text-slate-900 dark:text-slate-200">{section}</span>
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {NAV_SECTIONS.find((s) => s.id === section)?.label}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter admin records"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search users, orders..."
                className="w-48 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
              />
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4 text-amber-400" />}
            </motion.button>

            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <Shield className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-400" aria-hidden="true" />
              <span className="font-semibold">{user.name}</span>
            </div>
          </div>
        </header>

        {/* Animated Content Body */}
        <main className="flex-1 p-6 lg:p-8">
          <AnimatePresence mode="wait">
            {section === 'overview' && (
              <motion.div
                key="admin-overview"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                {/* Hero Command Summary */}
                <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                  <AdminKpi
                    label="Platform GMV"
                    value={formatMoney(dash?.adminMetrics?.gmv_cents ?? 0)}
                    hint={`${dash?.adminMetrics?.total_orders ?? 0} total orders`}
                  />
                  <AdminKpi
                    label="Wallet Liquidity"
                    value={formatMoney(dash?.adminMetrics?.total_wallet_cents ?? 0)}
                    hint="Combined member funds"
                  />
                  <AdminKpi
                    label="Registered Accounts"
                    value={String(dash?.adminMetrics?.total_users ?? adminUsers.length)}
                    hint={`${dash?.adminMetrics?.total_sellers ?? 0} sellers · ${dash?.adminMetrics?.total_advertisers ?? 0} brands`}
                  />
                  <AdminKpi
                    label="Action Queue"
                    value={String((dash?.adminMetrics?.pending_approvals ?? 0) + (dash?.adminMetrics?.open_reports ?? 0))}
                    hint={`${dash?.adminMetrics?.pending_approvals ?? 0} ads · ${dash?.adminMetrics?.open_reports ?? 0} reports`}
                  />
                </div>

                {/* Visual Telemetry Row */}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                  <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95 xl:col-span-7">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900 dark:text-white">Order Settlement Velocity</h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Recent order transaction totals across Pedro Hall checkout.
                        </p>
                      </div>
                      <Activity className="h-4 w-4 text-blue-600 dark:text-cyan-400" aria-hidden="true" />
                    </div>

                    {series.length === 0 ? (
                      <div className="py-16 text-center text-xs text-slate-500">No recent orders recorded yet.</div>
                    ) : (
                      <div className="mt-6 flex h-44 items-end gap-3">
                        {series.map((ord, idx) => {
                          const hPct = Math.max(12, Math.round((ord.total_cents / maxSeriesVal) * 100));
                          return (
                            <div key={ord.id} className="group flex flex-1 flex-col items-center gap-2">
                              <div className="font-mono text-[10px] tabular-nums text-slate-500 opacity-0 transition-opacity group-hover:opacity-100">
                                {formatMoney(ord.total_cents)}
                              </div>
                              <motion.div
                                initial={{ scaleY: 0 }}
                                animate={{ scaleY: 1 }}
                                transition={{ delay: idx * 0.04, duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                                style={{ height: `${hPct}%`, originY: 1 }}
                                className="w-full max-w-10 rounded-t-lg bg-linear-to-t from-blue-600 to-cyan-400 shadow-xs"
                              />
                              <div className="truncate font-mono text-[10px] text-slate-500">
                                #{ord.order_number.slice(-4)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95 xl:col-span-5">
                    <h2 className="border-b border-slate-100 pb-4 text-sm font-bold text-slate-900 dark:border-slate-800 dark:text-white">
                      Top Hardware Revenue
                    </h2>
                    <div className="mt-4 space-y-4">
                      {bestSelling.map((item, idx) => {
                        const pct = Math.max(6, Math.round((item.sales_cents / maxSales) * 100));
                        return (
                          <div key={item.id} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="truncate font-medium text-slate-800 dark:text-slate-200">{item.title}</span>
                              <span className="ml-2 font-mono tabular-nums text-slate-500">
                                {formatMoney(item.sales_cents)}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${pct}%` }}
                                transition={{ delay: idx * 0.06, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                                className="h-full rounded-full bg-linear-to-r from-blue-600 to-cyan-500"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </motion.div>
            )}

            {section === 'users' && (
              <motion.div
                key="admin-users"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95"
              >
                <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4 dark:border-slate-800/80">
                  <div>
                    <h2 className="text-sm font-bold">Member Directory, Roles &amp; Wallet Balances</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Issue instant wallet credits, promote roles, or suspend compromised accounts.
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Member</th>
                        <th className="px-5 py-3 font-semibold">Email</th>
                        <th className="px-5 py-3 font-semibold">Role</th>
                        <th className="px-5 py-3 font-semibold text-right">Wallet Balance</th>
                        <th className="px-5 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                      {filteredUsers.map((u) => (
                        <React.Fragment key={u.id}>
                          <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="px-5 py-3.5 font-semibold">{u.name}</td>
                            <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400">{u.email}</td>
                            <td className="px-5 py-3.5">
                              <select
                                aria-label={`Admin role for ${u.email}`}
                                value={u.roles[0] || 'user'}
                                onChange={(e) => changeUserRole(u.id, e.target.value as UserRole)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="user">user</option>
                                <option value="seller">seller</option>
                                <option value="advertiser">advertiser</option>
                                <option value="publisher">publisher</option>
                                <option value="admin">admin</option>
                              </select>
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                              {formatMoney(u.wallet_balance_cents || 0)}
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.95 }}
                                  onClick={() => setCreditUserId(creditUserId === u.id ? null : u.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-300 cursor-pointer"
                                >
                                  <Coins className="h-3 w-3" aria-hidden="true" />
                                  <span>Credit Funds</span>
                                </motion.button>
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.95 }}
                                  onClick={() => toggleUserStatus(u)}
                                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  {u.is_active ? 'Suspend' : 'Activate'}
                                </motion.button>
                              </div>
                            </td>
                          </tr>
                          {creditUserId === u.id && (
                            <tr className="bg-slate-50/90 dark:bg-slate-800/40">
                              <td colSpan={5} className="px-5 py-3">
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                  <span className="text-xs font-medium">Credit {u.name}:</span>
                                  <input
                                    type="number"
                                    min="5"
                                    max="10000"
                                    value={creditDollars}
                                    onChange={(e) => setCreditDollars(e.target.value)}
                                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                                  />
                                  <input
                                    type="text"
                                    value={creditNote}
                                    onChange={(e) => setCreditNote(e.target.value)}
                                    className="w-56 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                                  />
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.95 }}
                                    onClick={() => handleCreditWallet(u.id)}
                                    className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                  >
                                    Apply Credit
                                  </motion.button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {section === 'orders' && (
              <motion.div
                key="admin-orders"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-6 py-4 dark:border-slate-800/80">
                  <h2 className="text-sm font-bold">Order Fulfillment &amp; Refunds</h2>
                  <select
                    aria-label="Filter admin orders"
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="all">All Statuses</option>
                    <option value="paid">Paid</option>
                    <option value="processing">Processing</option>
                    <option value="shipped">Shipped</option>
                    <option value="delivered">Delivered</option>
                    <option value="refunded">Refunded</option>
                  </select>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Order #</th>
                        <th className="px-5 py-3 font-semibold">Customer</th>
                        <th className="px-5 py-3 font-semibold">Status</th>
                        <th className="px-5 py-3 font-semibold text-right">Total</th>
                        <th className="px-5 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                      {filteredOrders.map((o) => (
                        <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-5 py-3.5 font-mono font-semibold">{o.order_number}</td>
                          <td className="px-5 py-3.5">{o.customer_name || o.billing_name}</td>
                          <td className="px-5 py-3.5 font-semibold uppercase">{o.status}</td>
                          <td className="px-5 py-3.5 text-right font-mono tabular-nums">{formatMoney(o.total_cents)}</td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {o.status === 'paid' && (
                                <button
                                  type="button"
                                  onClick={() => updateOrderStatus(o.id, 'processing')}
                                  className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Process
                                </button>
                              )}
                              {o.status === 'processing' && (
                                <button
                                  type="button"
                                  onClick={() => updateOrderStatus(o.id, 'shipped')}
                                  className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Ship
                                </button>
                              )}
                              {o.status === 'shipped' && (
                                <button
                                  type="button"
                                  onClick={() => updateOrderStatus(o.id, 'delivered')}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                >
                                  Deliver
                                </button>
                              )}
                              {['paid', 'processing', 'shipped', 'delivered'].includes(o.status) && (
                                <button
                                  type="button"
                                  onClick={() => refundOrder(o.id)}
                                  className="rounded-lg border border-red-300 px-2.5 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 cursor-pointer"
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
              </motion.div>
            )}

            {section === 'catalog' && (
              <motion.div
                key="admin-catalog"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold">Global Product Catalog &amp; Inventory</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Publish listings, adjust stock counts, or update pricing live.
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => setShowAddProduct((s) => !s)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-linear-to-r from-blue-600 to-cyan-600 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Listing</span>
                  </motion.button>
                </div>

                {showAddProduct && (
                  <form
                    onSubmit={handleAddProduct}
                    className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 dark:border-slate-800 sm:grid-cols-6"
                  >
                    <input
                      required
                      value={newProdTitle}
                      onChange={(e) => setNewProdTitle(e.target.value)}
                      placeholder="Product title"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-2"
                    />
                    <input
                      required
                      value={newProdSku}
                      onChange={(e) => setNewProdSku(e.target.value)}
                      placeholder="SKU"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <select
                      value={newProdCatId}
                      onChange={(e) => setNewProdCatId(Number(e.target.value))}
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
                      value={newProdPrice}
                      onChange={(e) => setNewProdPrice(e.target.value)}
                      placeholder="Price ($)"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      required
                      min="0"
                      value={newProdStock}
                      onChange={(e) => setNewProdStock(e.target.value)}
                      placeholder="Stock"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={newProdSummary}
                      onChange={(e) => setNewProdSummary(e.target.value)}
                      placeholder="Short summary..."
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-5"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-blue-600 cursor-pointer"
                    >
                      Publish
                    </button>
                  </form>
                )}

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
                      {products.map((p) => {
                        const isEditing = editingProductId === p.id;
                        return (
                          <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-3 font-mono text-slate-500">{p.sku}</td>
                            <td className="py-3 font-medium">{p.title}</td>
                            <td className="py-3 text-right font-mono tabular-nums">
                              {isEditing ? (
                                <input
                                  type="number"
                                  min="1"
                                  value={editPriceDollars}
                                  onChange={(e) => setEditPriceDollars(e.target.value)}
                                  className="w-20 rounded border border-slate-300 px-2 py-1 text-right text-xs dark:border-slate-700 dark:bg-slate-950"
                                />
                              ) : (
                                formatMoney(p.price_cents)
                              )}
                            </td>
                            <td className="py-3 text-right font-mono tabular-nums">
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
                              {isEditing ? (
                                <div className="inline-flex gap-1.5">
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
                                </div>
                              ) : (
                                <div className="inline-flex gap-1.5">
                                  <button
                                    type="button"
                                    aria-label={`Edit ${p.title}`}
                                    onClick={() => {
                                      setEditingProductId(p.id);
                                      setEditPriceDollars(String(Math.round(p.price_cents / 100)));
                                      setEditStock(String(p.stock_quantity));
                                    }}
                                    className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {section === 'moderation' && (
              <motion.div
                key="admin-moderation"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="grid grid-cols-1 gap-6 lg:grid-cols-2"
              >
                <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95">
                  <h2 className="text-sm font-bold">Ad Campaign Review Queue ({pendingCampaigns.length})</h2>
                  <div className="mt-4 space-y-3">
                    {pendingCampaigns.length === 0 ? (
                      <p className="text-xs text-slate-500">All submitted campaigns have been reviewed.</p>
                    ) : (
                      pendingCampaigns.map((c) => (
                        <div key={c.id} className="rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                          <div className="font-semibold">{c.name}</div>
                          <div className="mt-1 text-slate-500">
                            {c.owner_name} · {c.placement_name} · Budget {formatMoney(c.budget_cents)}
                          </div>
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              onClick={() => reviewCampaign(c.id, 'approve')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewCampaign(c.id, 'reject')}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95">
                  <h2 className="text-sm font-bold">Community Reports ({reports.filter((r) => r.status === 'open').length})</h2>
                  <div className="mt-4 space-y-3">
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
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                onClick={() => resolveReport(r.id, 'dismissed')}
                                className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] dark:border-slate-700 cursor-pointer"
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
              </motion.div>
            )}

            {section === 'system' && (
              <motion.div
                key="admin-system"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="grid grid-cols-1 gap-6 lg:grid-cols-12"
              >
                <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-5">
                  <h2 className="text-sm font-bold">Platform Configuration &amp; Source Export</h2>
                  <form onSubmit={saveSettings} className="mt-4 space-y-3">
                    {Object.entries(settings).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-3">
                        <label htmlFor={`adm-set-${k}`} className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          {k}
                        </label>
                        <input
                          id={`adm-set-${k}`}
                          value={v}
                          onChange={(e) => setSettings((prev) => ({ ...prev, [k]: e.target.value }))}
                          className="w-44 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <motion.button
                        type="submit"
                        whileTap={{ scale: 0.96 }}
                        className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Save Settings
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={exportArchive}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export Source Archive</span>
                      </motion.button>
                    </div>
                  </form>
                </section>

                <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-7">
                  <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
                    <h2 className="text-sm font-bold">Audit Log Stream</h2>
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
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}

function AdminKpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <motion.div
      whileHover={{ y: -2 }}
      transition={{ duration: 0.16 }}
      className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800/90 dark:bg-slate-900/95"
    >
      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{hint}</div>
    </motion.div>
  );
}
