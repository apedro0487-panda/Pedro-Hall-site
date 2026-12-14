import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, formatShortDate } from '../lib/api';
import type { ViewId } from '../types';

export function NotificationsModal() {
  const {
    notificationsOpen,
    setNotificationsOpen,
    notifications,
    markNotificationRead,
    markAllNotificationsRead,
    setActiveView,
    pushToast,
  } = usePlatform();

  const [prefs, setPrefs] = useState({
    ordersEnabled: true,
    messagesEnabled: true,
    discussionsEnabled: true,
    campaignsEnabled: true,
  });

  async function savePrefs(next: typeof prefs) {
    setPrefs(next);
    await apiFetch('/api/v1/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    pushToast('success', 'Notification preferences saved');
  }

  return (
    <AnimatePresence>
      {notificationsOpen && (
        <motion.div
          key="notifications-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="notifs-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <h2 id="notifs-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Notifications &amp; Preferences
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => markAllNotificationsRead()}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mark all read</span>
            </button>
            <button
              type="button"
              aria-label="Close notifications"
              onClick={() => setNotificationsOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
          {notifications.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No notifications yet.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-3 text-xs ${
                  n.is_read
                    ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                    : 'border-blue-200 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</div>
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">{formatShortDate(n.created_at)}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{n.body}</p>
                <div className="mt-2 flex items-center gap-3">
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => markNotificationRead(n.id)}
                      className="font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                  {n.link_view && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView(n.link_view as ViewId);
                        setNotificationsOpen(false);
                      }}
                      className="font-medium text-slate-700 hover:underline dark:text-slate-300 cursor-pointer"
                    >
                      Open {n.link_view}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">Delivery Preferences</div>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.ordersEnabled}
                onChange={(e) => savePrefs({ ...prefs, ordersEnabled: e.target.checked })}
              />
              <span>Order &amp; shipping updates</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.messagesEnabled}
                onChange={(e) => savePrefs({ ...prefs, messagesEnabled: e.target.checked })}
              />
              <span>Direct messages</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.discussionsEnabled}
                onChange={(e) => savePrefs({ ...prefs, discussionsEnabled: e.target.checked })}
              />
              <span>Forum replies</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={prefs.campaignsEnabled}
                onChange={(e) => savePrefs({ ...prefs, campaignsEnabled: e.target.checked })}
              />
              <span>Campaign approvals</span>
            </label>
          </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
