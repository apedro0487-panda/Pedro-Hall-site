import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatMoney, formatShortDate, isAbortError } from '../lib/api';
import type { AdPlacement, Campaign, Product } from '../types';

export function AdvertisingView() {
  const { user, token, setAuthModalOpen, pushToast } = usePlatform();
  const [placements, setPlacements] = useState<AdPlacement[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showBuilder, setShowBuilder] = useState(false);

  // Campaign builder fields
  const [name, setName] = useState('');
  const [placementId, setPlacementId] = useState<number>(1);
  const [productId, setProductId] = useState<string>('');
  const [bidModel, setBidModel] = useState<'cpc' | 'cpm'>('cpc');
  const [bidAmountDollars, setBidAmountDollars] = useState('1.10');
  const [budgetDollars, setBudgetDollars] = useState('500');
  const [startDate, setStartDate] = useState('2026-12-10');
  const [endDate, setEndDate] = useState('2027-02-15');
  const [headline, setHeadline] = useState('');
  const [bodyCopy, setBodyCopy] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Explore Offer');
  const [targetUrl, setTargetUrl] = useState('https://pedrohall.example.com');
  const [submitImmediately, setSubmitImmediately] = useState(true);

  // Placement creator (publisher/admin)
  const [newPlaceName, setNewPlaceName] = useState('');
  const [newPlaceSlot, setNewPlaceSlot] = useState('banner');
  const [reviewNotesById, setReviewNotesById] = useState<Record<number, string>>({});

  const canCreateCampaign =
    user && (user.roles.includes('seller') || user.roles.includes('advertiser') || user.roles.includes('admin'));
  const isReviewer = user && (user.roles.includes('publisher') || user.roles.includes('admin'));

  const loadAdData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const places = await apiFetch<AdPlacement[]>('/api/v1/ad-placements', { signal });
        if (signal?.aborted) return;
        setPlacements(places);
        setPlacementId((prev) => (prev === 1 && places[0] ? places[0].id : prev));

        if (token) {
          const [camps, prods] = await Promise.all([
            apiFetch<Campaign[]>('/api/v1/campaigns', { signal }),
            apiFetch<Product[]>('/api/v1/products', { signal }),
          ]);
          if (signal?.aborted) return;
          setCampaigns(camps);
          setProducts(prods);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        pushToast('error', err instanceof Error ? err.message : 'Unable to load advertising data');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [token, pushToast]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAdData(controller.signal);
    return () => controller.abort();
  }, [loadAdData]);

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name,
          placementId,
          productId: productId ? Number(productId) : null,
          bidModel,
          bidAmountCents: Math.round(Number(bidAmountDollars) * 100),
          budgetCents: Math.round(Number(budgetDollars) * 100),
          startDate: `${startDate}T00:00:00Z`,
          endDate: `${endDate}T23:59:59Z`,
          headline,
          bodyCopy,
          ctaLabel,
          targetUrl,
          submitImmediately,
        }),
      });
      setShowBuilder(false);
      setName('');
      setHeadline('');
      setBodyCopy('');
      pushToast('success', submitImmediately ? 'Campaign submitted for publisher review' : 'Campaign saved as draft');
      await loadAdData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to create campaign');
    }
  }

  async function changeStatus(id: number, status: string) {
    try {
      await apiFetch(`/api/v1/campaigns/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      pushToast('success', `Campaign updated to ${status}`);
      await loadAdData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Could not update campaign status');
    }
  }

  async function reviewCampaign(id: number, decision: 'approve' | 'reject') {
    try {
      await apiFetch(`/api/v1/campaigns/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, notes: reviewNotesById[id] || '' }),
      });
      pushToast('success', `Campaign ${decision === 'approve' ? 'approved' : 'rejected'}`);
      await loadAdData();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Review action failed');
    }
  }

  async function createPlacement(e: React.FormEvent) {
    e.preventDefault();
    if (!newPlaceName.trim()) return;
    await apiFetch('/api/v1/ad-placements', {
      method: 'POST',
      body: JSON.stringify({ name: newPlaceName.trim(), slotType: newPlaceSlot }),
    });
    setNewPlaceName('');
    pushToast('success', 'Placement added');
    await loadAdData();
  }

  async function togglePlacement(p: AdPlacement) {
    await apiFetch(`/api/v1/ad-placements/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !p.is_active }),
    });
    await loadAdData();
  }

  const totalImpressions = campaigns.reduce((s, c) => s + c.impressions_count, 0);
  const totalClicks = campaigns.reduce((s, c) => s + c.clicks_count, 0);
  const totalSpent = campaigns.reduce((s, c) => s + c.spent_cents, 0);
  const totalBudget = campaigns.reduce((s, c) => s + c.budget_cents, 0);
  const avgCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : '0.00';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_28px_-18px_rgba(15,23,42,0.12)] dark:border-slate-800/90 dark:bg-slate-900/95 sm:flex-row sm:items-center sm:p-7">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Hybrid Advertising Platform
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage internal seller product promotions, external brand banners, publisher approvals, and idempotent analytics.
          </p>
        </div>
        {!user ? (
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:from-blue-700 hover:to-cyan-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign In to Manage Ads
          </motion.button>
        ) : canCreateCampaign ? (
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => setShowBuilder((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:from-blue-700 hover:to-cyan-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create Campaign</span>
          </motion.button>
        ) : null}
      </div>

      {/* Summary KPIs */}
      {user && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: 'Total Impressions', val: totalImpressions.toLocaleString() },
            {
              label: 'Total Clicks · CTR',
              val: (
                <>
                  {totalClicks.toLocaleString()}{' '}
                  <span className="text-sm font-medium text-blue-600 dark:text-cyan-400">({avgCtr}%)</span>
                </>
              ),
            },
            { label: 'Campaign Spend', val: formatMoney(totalSpent) },
            { label: 'Remaining Budget', val: formatMoney(Math.max(0, totalBudget - totalSpent)) },
          ].map((item, idx) => (
            <motion.div
              key={item.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: idx * 0.04 }}
              whileHover={{ y: -2 }}
              className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95"
            >
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {item.val}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Campaign Builder */}
      <AnimatePresence>
        {showBuilder && canCreateCampaign && (
          <motion.form
            key="campaign-builder"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onSubmit={handleCreateCampaign}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">New Advertising Campaign</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="camp-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Campaign Name
              </label>
              <input
                id="camp-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Q1 Desk Hardware Launch"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-place" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Target Placement
              </label>
              <select
                id="camp-place"
                value={placementId}
                onChange={(e) => setPlacementId(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.slot_type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="camp-prod" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Promoted Product (Optional)
              </label>
              <select
                id="camp-prod"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">External Brand / General URL</option>
                {products.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <label htmlFor="camp-bid-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Bid Model
              </label>
              <select
                id="camp-bid-model"
                value={bidModel}
                onChange={(e) => setBidModel(e.target.value as 'cpc' | 'cpm')}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="cpc">CPC (Cost per Click)</option>
                <option value="cpm">CPM (Per 1k Impr)</option>
              </select>
            </div>
            <div>
              <label htmlFor="camp-bid" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Bid ($)
              </label>
              <input
                id="camp-bid"
                type="number"
                step="0.05"
                min="0.10"
                required
                value={bidAmountDollars}
                onChange={(e) => setBidAmountDollars(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-budget" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Budget ($)
              </label>
              <input
                id="camp-budget"
                type="number"
                min="10"
                required
                value={budgetDollars}
                onChange={(e) => setBudgetDollars(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-start" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Start Date
              </label>
              <input
                id="camp-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-end" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                End Date
              </label>
              <input
                id="camp-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="camp-headline" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Creative Headline
              </label>
              <input
                id="camp-headline"
                required
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Headline shown on placement"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Destination URL
              </label>
              <input
                id="camp-url"
                required
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="camp-copy" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Creative Copy
              </label>
              <input
                id="camp-copy"
                required
                value={bodyCopy}
                onChange={(e) => setBodyCopy(e.target.value)}
                placeholder="Supporting description for shoppers or readers"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label htmlFor="camp-cta" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                CTA Button Text
              </label>
              <input
                id="camp-cta"
                required
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={submitImmediately}
                onChange={(e) => setSubmitImmediately(e.target.checked)}
              />
              <span>Submit immediately to Publisher approval queue (otherwise save as Draft)</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                Save Campaign
              </button>
            </div>
          </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Campaigns Table */}
      {user && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
          <div className="border-b border-slate-200/80 px-5 py-4 dark:border-slate-800/80">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isReviewer ? 'All Platform Campaigns & Review Queue' : 'Your Campaigns'}
            </h2>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading campaigns...</div>
          ) : campaigns.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No campaigns created yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Campaign</th>
                    <th className="px-4 py-3 font-semibold">Type &amp; Placement</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Impr.</th>
                    <th className="px-4 py-3 font-semibold text-right">Clicks</th>
                    <th className="px-4 py-3 font-semibold text-right">CTR</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Spend / Budget</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                  {campaigns.map((c) => {
                    const pacePct = c.budget_cents > 0 ? Math.min(100, Math.round((c.spent_cents / c.budget_cents) * 100)) : 0;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {c.owner_name} · {formatShortDate(c.start_date)} – {formatShortDate(c.end_date)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="capitalize text-slate-800 dark:text-slate-200">
                            {c.advertiser_type.replace('_', ' ')}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{c.placement_name}</div>
                        </td>
                        <td className="px-4 py-3.5 font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                          {c.status}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          {c.impressions_count.toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          {c.clicks_count.toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">{c.ctr}%</td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div>
                            {formatMoney(c.spent_cents)} / {formatMoney(c.budget_cents)}
                          </div>
                          <div className="mt-1 ml-auto h-1.5 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${pacePct}%` }}
                              transition={{ duration: 0.45, ease: 'easeOut' }}
                              className="h-full rounded-full bg-linear-to-r from-blue-600 to-cyan-500"
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                          {c.status === 'draft' && (
                            <button
                              type="button"
                              onClick={() => changeStatus(c.id, 'pending')}
                              className="rounded border border-blue-600 px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 cursor-pointer"
                            >
                              Submit
                            </button>
                          )}
                          {c.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => changeStatus(c.id, 'paused')}
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              Pause
                            </button>
                          )}
                          {c.status === 'paused' && (
                            <button
                              type="button"
                              onClick={() => changeStatus(c.id, 'active')}
                              className="rounded border border-blue-600 px-2 py-1 text-[11px] font-semibold text-blue-600 cursor-pointer"
                            >
                              Resume
                            </button>
                          )}
                          {isReviewer && c.status === 'pending' && (
                            <>
                              <input
                                type="text"
                                aria-label={`Review notes for ${c.name}`}
                                value={reviewNotesById[c.id] || ''}
                                onChange={(e) => setReviewNotesById((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                placeholder="Review note..."
                                className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => reviewCampaign(c.id, 'approve')}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => reviewCampaign(c.id, 'reject')}
                                className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 cursor-pointer"
                              >
                                Reject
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
          )}
        </section>
      )}

      {/* Placements Inventory */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Advertising Placements Inventory</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configurable delivery slots across Marketplace and Community surfaces.
            </p>
          </div>
          {isReviewer && (
            <form onSubmit={createPlacement} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="New placement name"
                value={newPlaceName}
                onChange={(e) => setNewPlaceName(e.target.value)}
                placeholder="New placement name"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                aria-label="Placement slot type"
                value={newPlaceSlot}
                onChange={(e) => setNewPlaceSlot(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="banner">Banner</option>
                <option value="sponsored_product">Sponsored Product</option>
                <option value="sponsored_content">Sponsored Content</option>
              </select>
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-blue-600 cursor-pointer"
              >
                Add Slot
              </button>
            </form>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {placements.map((p) => (
            <div key={p.id} className="rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</span>
                {isReviewer && (
                  <button
                    type="button"
                    onClick={() => togglePlacement(p)}
                    className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    {p.is_active ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
              <div className="mt-1 text-slate-500 dark:text-slate-400">
                {p.slot_type} · {p.is_active ? 'Active' : 'Disabled'}
              </div>
              <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                CPM {formatMoney(p.base_cpm_cents)} · CPC {formatMoney(p.base_cpc_cents)}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
