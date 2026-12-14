import React from 'react';
import { motion } from 'motion/react';
import { usePlatform } from '../context/PlatformContext';
import type { ViewId } from '../types';

const NAV_ITEMS: Array<{ id: ViewId; label: string }> = [
  { id: 'marketplace', label: 'Marketplace' },
  { id: 'community', label: 'Community' },
  { id: 'messages', label: 'Messages' },
  { id: 'advertising', label: 'Advertising' },
  { id: 'dashboard', label: 'Dashboard' },
];

export function Navbar() {
  const { activeView, setActiveView, user, setAuthModalOpen } = usePlatform();

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Zone 1: Geometric brand wordmark */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => setActiveView('marketplace')}
          className="group inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0 transition-transform duration-200 group-hover:scale-105"
          >
            <defs>
              <linearGradient id="pedrohall-mark" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#06B6D4" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#pedrohall-mark)" />
            <path
              d="M9 17V7.5H13.2C15.1 7.5 16.3 8.6 16.3 10.3C16.3 12 15.1 13.1 13.2 13.1H9"
              stroke="white"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Pedro Hall</span>
        </motion.button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => setActiveView(item.id)}
                className={`relative text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1.5 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <motion.span
                    layoutId="navbar-active-underline"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-x-0 -bottom-[1px] h-0.5 rounded-full bg-blue-600 dark:bg-cyan-400"
                  />
                )}
              </motion.button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            onClick={() => setAuthModalOpen(true)}
            className="rounded-lg bg-linear-to-r from-blue-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:from-blue-700 hover:to-cyan-700 hover:shadow-sm whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            {user ? user.name : 'Sign In'}
          </motion.button>
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav
        aria-label="Mobile navigation"
        className="grid md:hidden grid-cols-5 border-t border-slate-200/80 px-2 py-1 dark:border-slate-800/80"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`rounded-md py-1.5 text-center text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-cyan-300'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
