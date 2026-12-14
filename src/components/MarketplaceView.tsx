import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Check, MessageSquare, Search, ShieldCheck, Star, Store, X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatMoney, formatShortDate, isAbortError } from '../lib/api';
import type { AdCreativeServed, Discussion, Product, ProductCategory, ProductReview } from '../types';

export function MarketplaceView() {
  const { user, addToCart, pushToast, setAuthModalOpen, setActiveView } = usePlatform();
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [allProductsCountByCat, setAllProductsCountByCat] = useState<Record<string, number>>({});
  const [trendingThreads, setTrendingThreads] = useState<Discussion[]>([]);
  const [heroAds, setHeroAds] = useState<AdCreativeServed[]>([]);
  const [sponsoredAds, setSponsoredAds] = useState<AdCreativeServed[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('featured');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Product detail modal state
  const [detailProduct, setDetailProduct] = useState<(Product & { reviews: ProductReview[] }) | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const trackedImpressions = useRef<Set<string>>(new Set());

  const trackAdEvent = useCallback((campaignId: number, eventType: 'impression' | 'click', keySuffix: string) => {
    const eventKey = `mkt_${campaignId}_${eventType}_${keySuffix}`;
    if (eventType === 'impression') {
      if (trackedImpressions.current.has(eventKey)) return;
      trackedImpressions.current.add(eventKey);
    }
    apiFetch('/api/v1/ads/track', {
      method: 'POST',
      body: JSON.stringify({ campaignId, eventType, eventKey }),
    }).catch(() => {});
  }, []);

  const loadCatalog = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (selectedCategory) params.set('category', selectedCategory);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (sortBy) params.set('sort', sortBy);

        const [cats, prods, allProds, heroRes, gridRes, popularThreads] = await Promise.all([
          apiFetch<ProductCategory[]>('/api/v1/categories', { signal }),
          apiFetch<Product[]>(`/api/v1/products?${params.toString()}`, { signal }),
          apiFetch<Product[]>('/api/v1/products', { signal }),
          apiFetch<AdCreativeServed[]>('/api/v1/ads/serve?placement=homepage_hero', { signal }),
          apiFetch<AdCreativeServed[]>('/api/v1/ads/serve?placement=marketplace_sponsored', { signal }),
          apiFetch<Discussion[]>('/api/v1/discussions?sort=popular', { signal }),
        ]);
        if (signal?.aborted) return;

        setCategories(cats);
        setProducts(prods);
        const counts: Record<string, number> = {};
        for (const item of allProds) {
          counts[item.category_slug] = (counts[item.category_slug] || 0) + 1;
        }
        setAllProductsCountByCat(counts);
        setHeroAds(heroRes);
        setSponsoredAds(gridRes);
        setTrendingThreads(popularThreads.slice(0, 3));

        heroRes.forEach((ad) => trackAdEvent(ad.id, 'impression', 'hero_view'));
        gridRes.forEach((ad) => trackAdEvent(ad.id, 'impression', 'grid_view'));
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : 'Unable to load marketplace');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedCategory, searchQuery, sortBy, trackAdEvent]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  async function openProductDetail(slug: string) {
    try {
      const detail = await apiFetch<Product & { reviews: ProductReview[] }>(`/api/v1/products/${slug}`);
      setDetailProduct(detail);
      setSelectedVariantId(detail.variants[0]?.id ?? null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not load product details');
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!detailProduct) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch(`/api/v1/products/${detailProduct.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, title: reviewTitle, body: reviewBody }),
      });
      pushToast('success', 'Review published');
      setReviewTitle('');
      setReviewBody('');
      await openProductDetail(detailProduct.slug);
      await loadCatalog();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to publish review');
    }
  }

  async function messageSeller(sellerUserId: number, subjectText: string) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (sellerUserId === user.id) {
      pushToast('info', 'This is your own storefront');
      return;
    }
    try {
      await apiFetch('/api/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({ recipientUserId: sellerUserId, subject: subjectText }),
      });
      setDetailProduct(null);
      setActiveView('messages');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not open conversation');
    }
  }

  const activeHeroAd = heroAds[0] || null;
  const activeGridAd = sponsoredAds[0] || null;
  const visibleProducts = inStockOnly ? products.filter((p) => p.stock_quantity > 0) : products;
  const spotlightSellerProduct = products[0] || null;

  return (
    <div className="space-y-12">
      {/* Storefront Editorial Hero */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_40px_-24px_rgba(15,23,42,0.16)] dark:border-slate-800/90 dark:bg-slate-900/95 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_20px_44px_-24px_rgba(0,0,0,0.65)]"
      >
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
          <div className="flex flex-col justify-between p-7 sm:p-9 lg:col-span-6 lg:p-11">
            <div>
              <div className="text-xs font-semibold tracking-wide text-blue-600 dark:text-cyan-400">
                {activeHeroAd ? `Sponsored · ${activeHeroAd.owner_name}` : 'Pedro Hall Curated Studio Marketplace'}
              </div>
              <h1 className="mt-3 text-3xl font-bold leading-[1.08] tracking-[-0.025em] text-slate-900 dark:text-slate-100 sm:text-4xl lg:text-[2.65rem] text-balance">
                {activeHeroAd
                  ? activeHeroAd.headline
                  : 'Precision workspace hardware built for focused craft.'}
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {activeHeroAd
                  ? activeHeroAd.body_copy
                  : 'Shop verified independent makers, compare studio setups in community discussions, and connect directly with sellers.'}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                {activeHeroAd ? (
                  <motion.a
                    whileHover={{ y: -1, scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    href={activeHeroAd.target_url.startsWith('http') ? activeHeroAd.target_url : '#catalog'}
                    target={activeHeroAd.target_url.startsWith('http') ? '_blank' : undefined}
                    rel={activeHeroAd.target_url.startsWith('http') ? 'noopener noreferrer' : undefined}
                    onClick={() => trackAdEvent(activeHeroAd.id, 'click', String(Date.now()))}
                    className="rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:from-blue-700 hover:to-cyan-700 hover:shadow-sm whitespace-nowrap shrink-0"
                  >
                    {activeHeroAd.cta_label}
                  </motion.a>
                ) : (
                  <motion.a
                    whileHover={{ y: -1, scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    href="#catalog"
                    className="rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:from-blue-700 hover:to-cyan-700 hover:shadow-sm whitespace-nowrap shrink-0"
                  >
                    Browse Catalog
                  </motion.a>
                )}
                <motion.button
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={() => setActiveView('community')}
                  className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Join Discussions
                </motion.button>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-slate-200/80 pt-5 text-xs dark:border-slate-800/80">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">Verified Makers</div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">Direct studio storefronts</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">Live Seller Chat</div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">Real-time pre-order help</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">Order Protection</div>
                <div className="mt-0.5 text-slate-500 dark:text-slate-400">Tracked fulfillment &amp; refunds</div>
              </div>
            </div>
          </div>

          <div className="relative min-h-64 overflow-hidden bg-slate-100 dark:bg-slate-800 lg:col-span-6">
            <motion.img
              initial={{ scale: 1.05 }}
              animate={{ scale: 1 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              src={activeHeroAd?.image_url || '/src/assets/images/hero_unified_commerce_1797185862759.jpg'}
              alt={activeHeroAd?.headline || 'Minimalist studio workspace with mechanical keyboard and headphones'}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-slate-950/5 dark:ring-white/5" />
          </div>
        </div>
      </motion.section>

      {/* Curated Collections Discovery */}
      {categories.length > 0 && (
        <section aria-label="Curated collections" className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Shop by Discipline
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Explore precision gear across specialized studio categories.
              </p>
            </div>
            {selectedCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategory('')}
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-cyan-400 cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {categories.map((cat, idx) => {
              const isSelected = selectedCategory === cat.slug;
              const itemCount = allProductsCountByCat[cat.slug] ?? 0;
              return (
                <motion.button
                  key={cat.id}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: idx * 0.04 }}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    setSelectedCategory(isSelected ? '' : cat.slug);
                    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`group flex flex-col justify-between rounded-2xl border p-5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/40 shadow-[0_2px_12px_-4px_rgba(37,99,235,0.2)] dark:border-cyan-500/80 dark:bg-cyan-950/20'
                      : 'border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300 dark:border-slate-800/90 dark:bg-slate-900/95 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {cat.name}
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600 dark:group-hover:text-cyan-400"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {cat.description}
                  </p>
                  <div className="mt-4 font-mono text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                    {itemCount} {itemCount === 1 ? 'listing' : 'listings'}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Filter Controls + Catalog */}
      <section id="catalog" className="space-y-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white/95 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-slate-900/90 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSelectedCategory('')}
              className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === ''
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {selectedCategory === '' && (
                <motion.span
                  layoutId="marketplaceCatHighlight"
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-slate-900"
                />
              )}
              <span className="relative z-10">All Categories</span>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat.slug
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {selectedCategory === cat.slug && (
                  <motion.span
                    layoutId="marketplaceCatHighlight"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-slate-900"
                  />
                )}
                <span className="relative z-10">{cat.name}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>In stock only</span>
            </label>

            <div className="relative flex-1 sm:w-56">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search products"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search hardware or SKU..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="featured">Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="rating">Top Rated</option>
            </select>
          </div>
        </div>

        {/* Sponsored Product Placement Strip (Internal Seller Ad) */}
        {activeGridAd && (
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-blue-200/80 bg-blue-50/45 p-5 dark:border-cyan-900/60 dark:bg-cyan-950/20 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <img
                src={activeGridAd.image_url}
                alt={activeGridAd.headline}
                referrerPolicy="no-referrer"
                className="h-14 w-20 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
              />
              <div>
                <div className="text-xs font-semibold text-blue-700 dark:text-cyan-400">
                  Sponsored Listing · {activeGridAd.placement_name}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{activeGridAd.headline}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{activeGridAd.body_copy}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                trackAdEvent(activeGridAd.id, 'click', String(Date.now()));
                const targetSlug = activeGridAd.target_url.split('/').pop() || '';
                if (targetSlug) openProductDetail(targetSlug);
              }}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeGridAd.cta_label}
            </button>
          </div>
        )}

        {/* Product Grid */}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">No matching products found</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Adjust your search terms or switch categories to explore the catalog.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {visibleProducts.map((p, idx) => {
              const hasDiscount = Boolean(p.compare_at_cents && p.compare_at_cents > p.price_cents);
              return (
                <motion.article
                  key={p.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: Math.min(idx * 0.04, 0.24) }}
                  whileHover={{ y: -4 }}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_24px_-16px_rgba(15,23,42,0.12)] transition-colors duration-200 hover:border-blue-300/80 hover:shadow-[0_4px_12px_rgba(15,23,42,0.06),0_18px_36px_-18px_rgba(37,99,235,0.18)] dark:border-slate-800/90 dark:bg-slate-900/95 dark:shadow-[0_1px_2px_rgba(0,0,0,0.35),0_12px_28px_-16px_rgba(0,0,0,0.55)] dark:hover:border-cyan-800/70"
                >
                  <div className="relative aspect-4/3 overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <img
                      src={p.image_url}
                      alt={p.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                    />
                    <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-slate-950/5 dark:ring-white/5" />
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                    <div>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        <span>{p.category_name}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{p.store_name}</span>
                        {p.variants.length > 1 && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{p.variants.length} finishes</span>
                          </>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                        <button
                          type="button"
                          onClick={() => openProductDetail(p.slug)}
                          className="text-left transition-colors hover:text-blue-600 dark:hover:text-cyan-400 cursor-pointer"
                        >
                          {p.title}
                        </button>
                      </h3>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {p.summary}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800/80">
                      <div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMoney(p.price_cents)}
                          </span>
                          {hasDiscount && (
                            <span className="font-mono text-xs tabular-nums text-slate-400 line-through">
                              {formatMoney(p.compare_at_cents!)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {p.stock_quantity > 0 ? `${p.stock_quantity} in stock` : 'Out of stock'} · ★{' '}
                          {p.rating_avg.toFixed(1)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <motion.button
                          whileTap={{ scale: 0.94 }}
                          type="button"
                          onClick={() => openProductDetail(p.slug)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Details
                        </motion.button>
                        <motion.button
                          whileHover={{ scale: 1.03 }}
                          whileTap={{ scale: 0.94 }}
                          type="button"
                          disabled={p.stock_quantity <= 0}
                          onClick={() => addToCart(p.id, p.variants[0]?.id ?? null, 1)}
                          className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Add to Cart
                        </motion.button>
                      </div>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* Unified Community Pulse Strip */}
      {trendingThreads.length > 0 && (
        <section aria-label="Trending community discussions" className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                From the Member Community
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Real bench notes, acoustic measurements, and setup critiques from verified owners.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('community')}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-cyan-400 cursor-pointer"
            >
              View All Threads
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {trendingThreads.map((t, idx) => (
              <motion.button
                key={t.id}
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.05 }}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.985 }}
                onClick={() => setActiveView('community')}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-blue-300 dark:border-slate-800/90 dark:bg-slate-900/95 dark:hover:border-cyan-800 cursor-pointer"
              >
                <div>
                  <div className="text-xs font-medium text-blue-600 dark:text-cyan-400">
                    {t.category_name} · {t.author_name}
                  </div>
                  <h3 className="mt-2 line-clamp-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {t.body}
                  </p>
                </div>
                <div className="mt-4 flex items-center gap-3 border-t border-slate-100 pt-3 font-mono text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <span>{t.likes_count} upvotes</span>
                  <span aria-hidden="true">·</span>
                  <span>{t.comments_count} replies</span>
                </div>
              </motion.button>
            ))}
          </div>
        </section>
      )}

      {/* Maker Spotlight & Trust Strip */}
      {spotlightSellerProduct && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-slate-900/95 sm:p-8">
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-cyan-400">
                <Store className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Featured Verified Storefront</span>
              </div>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {spotlightSellerProduct.store_name}
              </h2>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Small-batch CNC aluminum peripherals, acoustic desk accessories, and hand-finished workspace lighting backed by real-time pre-purchase consultations and transparent order tracking.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  Verified Fulfillment
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-blue-600 dark:text-cyan-400" aria-hidden="true" />
                  Free Shipping Over $150
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 lg:col-span-4 lg:justify-end">
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() =>
                  messageSeller(
                    spotlightSellerProduct.seller_user_id,
                    `Storefront Consultation: ${spotlightSellerProduct.store_name}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Message Maker</span>
              </motion.button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => setActiveView('advertising')}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                Promote Brand
              </motion.button>
            </div>
          </div>
        </section>
      )}

      {/* Product Detail Modal */}
      <AnimatePresence>
        {detailProduct && (
          <motion.div
            key="pdp-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pdp-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {detailProduct.category_name} · {detailProduct.store_name} · SKU {detailProduct.sku}
                  </div>
                  <h2 id="pdp-title" className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100">
                    {detailProduct.title}
                  </h2>
                </div>
              <button
                type="button"
                aria-label="Close product detail"
                onClick={() => setDetailProduct(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
                <img
                  src={detailProduct.image_url}
                  alt={detailProduct.title}
                  referrerPolicy="no-referrer"
                  className="aspect-4/3 w-full object-cover"
                />
              </div>

              <div className="flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(
                        detailProduct.variants.find((v) => v.id === selectedVariantId)?.price_cents ??
                          detailProduct.price_cents
                      )}
                    </span>
                    {detailProduct.compare_at_cents &&
                      detailProduct.compare_at_cents > detailProduct.price_cents && (
                        <span className="font-mono text-sm tabular-nums text-slate-400 line-through">
                          {formatMoney(detailProduct.compare_at_cents)}
                        </span>
                      )}
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {detailProduct.description}
                  </p>

                  {detailProduct.variants.length > 0 && (
                    <div className="mt-4">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Select Configuration
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {detailProduct.variants.map((v) => {
                          const active = selectedVariantId === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => setSelectedVariantId(v.id)}
                              className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'border-blue-600 bg-blue-50/50 text-slate-900 dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-slate-100'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                              }`}
                            >
                              <span className="font-medium">{v.name}</span>
                              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {formatMoney(v.price_cents)} · {v.stock_quantity} left
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await addToCart(detailProduct.id, selectedVariantId, 1);
                      setDetailProduct(null);
                    }}
                    className="flex-1 rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:from-blue-700 hover:to-cyan-700 cursor-pointer"
                  >
                    Add to Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => messageSeller(detailProduct.seller_user_id, `Inquiry: ${detailProduct.title}`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    <span>Message Seller</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Reviews Section */}
            <div className="mt-8 border-t border-slate-200 pt-6 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Customer Reviews ({detailProduct.reviews.length})
              </h3>
              <div className="mt-3 space-y-3">
                {detailProduct.reviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{r.title}</span>
                      <span className="inline-flex items-center gap-1 font-mono text-amber-600 dark:text-amber-400">
                        <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                        {r.rating}/5
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{r.body}</p>
                    <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {r.author_name} · {formatShortDate(r.created_at)}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={submitReview} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-12">
                <select
                  aria-label="Review rating"
                  value={reviewRating}
                  onChange={(e) => setReviewRating(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-2"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} Stars
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder="Review headline"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-4"
                />
                <input
                  type="text"
                  required
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  placeholder="Share your experience..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 sm:col-span-4"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 sm:col-span-2 cursor-pointer"
                >
                  Post Review
                </button>
              </form>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
