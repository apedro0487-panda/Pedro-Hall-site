import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bookmark, Flag, Heart, MessageCircle, Plus, Search, Trash2 } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatShortDate, isAbortError } from '../lib/api';
import type { AdCreativeServed, Discussion, DiscussionCategory, DiscussionComment } from '../types';

export function CommunityView() {
  const { user, setAuthModalOpen, pushToast } = usePlatform();
  const [categories, setCategories] = useState<DiscussionCategory[]>([]);
  const [discussions, setDiscussions] = useState<Discussion[]>([]);
  const [sponsoredAds, setSponsoredAds] = useState<AdCreativeServed[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'popular' | 'bookmarked'>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Composer
  const [showComposer, setShowComposer] = useState(false);
  const [newCatId, setNewCatId] = useState<number>(1);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');

  // Thread detail
  const [activeThread, setActiveThread] = useState<(Discussion & { comments: DiscussionComment[] }) | null>(null);
  const [commentText, setCommentText] = useState('');
  const [replyParentId, setReplyParentId] = useState<number | null>(null);
  const trackedImpressions = useRef<Set<string>>(new Set());

  const trackAd = useCallback((campaignId: number, eventType: 'impression' | 'click', suffix: string) => {
    const eventKey = `comm_${campaignId}_${eventType}_${suffix}`;
    if (eventType === 'impression') {
      if (trackedImpressions.current.has(eventKey)) return;
      trackedImpressions.current.add(eventKey);
    }
    apiFetch('/api/v1/ads/track', {
      method: 'POST',
      body: JSON.stringify({ campaignId, eventType, eventKey }),
    }).catch(() => {});
  }, []);

  const loadDiscussions = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (selectedCategory) params.set('category', selectedCategory);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (sortBy === 'bookmarked') {
          params.set('bookmarked', '1');
        } else {
          params.set('sort', sortBy);
        }

        const [cats, list, ads] = await Promise.all([
          apiFetch<DiscussionCategory[]>('/api/v1/discussions/categories', { signal }),
          apiFetch<Discussion[]>(`/api/v1/discussions?${params.toString()}`, { signal }),
          apiFetch<AdCreativeServed[]>('/api/v1/ads/serve?placement=community_sponsored', { signal }),
        ]);
        if (signal?.aborted) return;
        setCategories(cats);
        setNewCatId((prev) => (prev === 1 && cats[0] ? cats[0].id : prev));
        setDiscussions(list);
        setSponsoredAds(ads);
        ads.forEach((a) => trackAd(a.id, 'impression', 'feed'));
      } catch (err) {
        if (isAbortError(err)) return;
        pushToast('error', err instanceof Error ? err.message : 'Failed to load discussions');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedCategory, searchQuery, sortBy, pushToast, trackAd]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDiscussions(controller.signal);
    return () => controller.abort();
  }, [loadDiscussions]);

  async function openThread(id: number) {
    try {
      const detail = await apiFetch<Discussion & { comments: DiscussionComment[] }>(`/api/v1/discussions/${id}`);
      setActiveThread(detail);
      setReplyParentId(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Could not open thread');
    }
  }

  async function handleCreateDiscussion(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch('/api/v1/discussions', {
        method: 'POST',
        body: JSON.stringify({ categoryId: newCatId, title: newTitle, body: newBody }),
      });
      setNewTitle('');
      setNewBody('');
      setShowComposer(false);
      pushToast('success', 'Discussion published');
      await loadDiscussions();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Failed to create discussion');
    }
  }

  async function toggleLike(targetType: 'discussion' | 'comment', targetId: number) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    await apiFetch('/api/v1/reactions', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId, kind: 'like' }),
    });
    await loadDiscussions();
    if (activeThread) await openThread(activeThread.id);
  }

  async function toggleBookmark(discussionId: number) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    await apiFetch(`/api/v1/bookmarks/${discussionId}`, { method: 'POST' });
    await loadDiscussions();
    if (activeThread && activeThread.id === discussionId) await openThread(discussionId);
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch(`/api/v1/discussions/${activeThread.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentText, parentId: replyParentId }),
      });
      setCommentText('');
      setReplyParentId(null);
      await openThread(activeThread.id);
      await loadDiscussions();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Could not post reply');
    }
  }

  async function reportContent(targetType: 'discussion' | 'comment', targetId: number) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    await apiFetch('/api/v1/reports', {
      method: 'POST',
      body: JSON.stringify({ targetType, targetId, reason: 'Flagged by community member for review' }),
    });
    pushToast('info', 'Report submitted for moderation review');
  }

  async function deleteDiscussion(id: number) {
    await apiFetch(`/api/v1/discussions/${id}`, { method: 'DELETE' });
    setActiveThread(null);
    pushToast('info', 'Discussion deleted');
    await loadDiscussions();
  }

  const topComments = activeThread?.comments.filter((c) => !c.parent_id) || [];
  const childCommentsByParent = new Map<number, DiscussionComment[]>();
  activeThread?.comments
    .filter((c) => c.parent_id)
    .forEach((c) => {
      const list = childCommentsByParent.get(c.parent_id!) || [];
      list.push(c);
      childCommentsByParent.set(c.parent_id!, list);
    });

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24 }}
        className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center"
      >
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Community Discussions</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Exchange workspace builds, seller playbooks, and product feedback with Pedro Hall members.
          </p>
        </div>
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          type="button"
          onClick={() => (user ? setShowComposer((s) => !s) : setAuthModalOpen(true))}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New Discussion</span>
        </motion.button>
      </motion.div>

      <AnimatePresence>
        {showComposer && (
          <motion.form
            key="thread-composer"
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onSubmit={handleCreateDiscussion}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Start a New Thread</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                aria-label="Discussion category"
                value={newCatId}
                onChange={(e) => setNewCatId(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                minLength={4}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Thread headline..."
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 sm:col-span-2"
              />
            </div>
            <textarea
              required
              minLength={10}
              rows={4}
              value={newBody}
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Write your question, setup notes, or feedback..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowComposer(false)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <motion.button
                whileTap={{ scale: 0.96 }}
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
              >
                Publish Thread
              </motion.button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white/95 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800/90 dark:bg-slate-900/90 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSelectedCategory('')}
            className={`relative rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCategory === '' ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {selectedCategory === '' && (
              <motion.span
                layoutId="communityCatPill"
                transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-slate-900"
              />
            )}
            <span className="relative z-10">All Topics</span>
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.slug)}
              className={`relative rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat.slug ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {selectedCategory === cat.slug && (
                <motion.span
                  layoutId="communityCatPill"
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-md bg-white shadow-xs dark:bg-slate-900"
                />
              )}
              <span className="relative z-10">{cat.name}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search discussions"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search threads..."
              className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <select
            aria-label="Sort discussions"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'popular' | 'bookmarked')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="recent">Recent</option>
            <option value="popular">Popular</option>
            {user && <option value="bookmarked">Bookmarked</option>}
          </select>
        </div>
      </div>

      {/* Sponsored Community Unit */}
      {sponsoredAds[0] && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900/70 dark:bg-blue-950/20 sm:flex-row sm:items-center">
          <div>
            <div className="text-xs font-medium text-blue-700 dark:text-blue-400">
              Sponsored Content · {sponsoredAds[0].owner_name}
            </div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
              {sponsoredAds[0].headline}
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{sponsoredAds[0].body_copy}</p>
          </div>
          <a
            href={sponsoredAds[0].target_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => trackAd(sponsoredAds[0].id, 'click', String(Date.now()))}
            className="rounded-lg border border-blue-600 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-600 hover:text-white dark:text-blue-300 whitespace-nowrap shrink-0"
          >
            {sponsoredAds[0].cta_label}
          </a>
        </div>
      )}

      {/* Main Split: Thread List + Active Thread */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-6">
          {loading ? (
            <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ) : discussions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              No discussions match this filter.
            </div>
          ) : (
            discussions.map((d, idx) => (
              <motion.article
                key={d.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.2) }}
                whileHover={{ y: -2 }}
                className={`rounded-2xl border p-5 transition-colors duration-150 ${
                  activeThread?.id === d.id
                    ? 'border-blue-500/90 bg-white shadow-[0_2px_10px_-2px_rgba(37,99,235,0.16)] dark:border-cyan-500/70 dark:bg-slate-900'
                    : 'border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300 dark:border-slate-800/90 dark:bg-slate-900/95 dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <span>{d.category_name}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{d.author_name}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{formatShortDate(d.created_at)}</span>
                  {d.is_pinned ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="font-semibold text-blue-600 dark:text-blue-400">Pinned</span>
                    </>
                  ) : null}
                </div>
                <h2 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-slate-100">
                  <button
                    type="button"
                    onClick={() => openThread(d.id)}
                    className="text-left hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    {d.title}
                  </button>
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">{d.body}</p>

                <div className="mt-3 flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                  <motion.button
                    whileTap={{ scale: 0.85 }}
                    type="button"
                    onClick={() => toggleLike('discussion', d.id)}
                    className={`inline-flex items-center gap-1 cursor-pointer ${
                      d.viewerLiked ? 'font-semibold text-blue-600 dark:text-blue-400' : ''
                    }`}
                  >
                    <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">{d.likes_count}</span>
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    type="button"
                    onClick={() => openThread(d.id)}
                    className="inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">{d.comments_count} replies</span>
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.85 }}
                    type="button"
                    onClick={() => toggleBookmark(d.id)}
                    className={`inline-flex items-center gap-1 cursor-pointer ${
                      d.viewerBookmarked ? 'font-semibold text-blue-600 dark:text-blue-400' : ''
                    }`}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{d.viewerBookmarked ? 'Saved' : 'Save'}</span>
                  </motion.button>
                </div>
              </motion.article>
            ))
          )}
        </div>

        {/* Thread Detail Panel */}
        <div className="lg:col-span-6">
          <AnimatePresence mode="wait">
            {!activeThread ? (
              <motion.div
                key="empty-thread"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900"
              >
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Select a discussion thread</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Read full replies, post nested comments, bookmark threads, or flag moderation items.
                </p>
              </motion.div>
            ) : (
              <motion.div
                key={`thread-${activeThread.id}`}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                transition={{ duration: 0.2 }}
                className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeThread.category_name} · {activeThread.author_name} ·{' '}
                    <span className="tabular-nums">{activeThread.views_count} views</span>
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">{activeThread.title}</h2>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Report thread"
                    onClick={() => reportContent('discussion', activeThread.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Flag className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {user && (user.id === activeThread.user_id || user.roles.includes('admin')) && (
                    <button
                      type="button"
                      aria-label="Delete thread"
                      onClick={() => deleteDiscussion(activeThread.id)}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {activeThread.body}
              </p>

              <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Replies ({activeThread.comments.length})
                </h3>
                <div className="mt-3 space-y-3">
                  {topComments.map((c) => {
                    const nested = childCommentsByParent.get(c.id) || [];
                    return (
                      <div key={c.id} className="space-y-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{c.author_name}</span>
                          <span className="text-slate-500 dark:text-slate-400">{formatShortDate(c.created_at)}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">{c.body}</p>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500">
                          <button
                            type="button"
                            onClick={() => toggleLike('comment', c.id)}
                            className="hover:text-blue-600 cursor-pointer"
                          >
                            Like ({c.likes_count})
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyParentId(c.id)}
                            className="hover:text-blue-600 cursor-pointer"
                          >
                            Reply
                          </button>
                          <button
                            type="button"
                            onClick={() => reportContent('comment', c.id)}
                            className="hover:text-red-600 cursor-pointer"
                          >
                            Report
                          </button>
                        </div>

                        {nested.length > 0 && (
                          <div className="ml-5 mt-2 space-y-2 border-l border-slate-200 pl-3 dark:border-slate-700">
                            {nested.map((child) => (
                              <div key={child.id} className="text-xs">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {child.author_name}
                                </div>
                                <p className="mt-0.5 text-slate-600 dark:text-slate-300">{child.body}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={submitComment} className="mt-4 space-y-2">
                  {replyParentId && (
                    <div className="flex items-center justify-between rounded bg-slate-100 px-2.5 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <span>Replying to comment #{replyParentId}</span>
                      <button
                        type="button"
                        onClick={() => setReplyParentId(null)}
                        className="text-blue-600 hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Write a reply..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                    >
                      Post
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
