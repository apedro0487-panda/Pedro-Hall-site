import React from 'react';
import { motion } from 'motion/react';
import { Bell, Moon, Shield, ShoppingBag, Sun, UserCheck, Wallet } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { formatMoney } from '../lib/api';

export function WorkspaceToolbar() {
  const {
    user,
    theme,
    toggleTheme,
    cart,
    setCartOpen,
    walletBalanceCents,
    setWalletModalOpen,
    unreadNotificationsCount,
    setNotificationsOpen,
    setAuthModalOpen,
    navigateToAdmin,
  } = usePlatform();

  const cartQty = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  const isAdmin = Boolean(user?.roles.includes('admin'));

  return (
    <div className="border-b border-slate-200/80 bg-white/75 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-900/70">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          {user ? (
            <>
              <span className="font-medium text-slate-900 dark:text-slate-100">{user.email}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize font-medium text-blue-700 dark:text-cyan-400">{user.roles.join(', ')}</span>
            </>
          ) : (
            <span>Pedro Hall curated studio hardware, member wallet, discussions, and direct storefronts</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user && (
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => setWalletModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/90 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-2xs transition-colors hover:bg-emerald-100/80 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">{formatMoney(walletBalanceCents)}</span>
              <span className="text-[11px] opacity-80">+ Top Up</span>
            </motion.button>
          )}

          {user && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UserCheck className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-400" aria-hidden="true" />
              <span>Account</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => (user ? setCartOpen(true) : setAuthModalOpen(true))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShoppingBag className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>Cart</span>
            <motion.span
              key={cartQty}
              initial={{ scale: 1.25 }}
              animate={{ scale: 1 }}
              className="font-mono tabular-nums font-semibold text-blue-600 dark:text-cyan-400"
            >
              ({cartQty})
            </motion.span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => (user ? setNotificationsOpen(true) : setAuthModalOpen(true))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Bell className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>Alerts</span>
            {unreadNotificationsCount > 0 && (
              <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-cyan-400">
                ({unreadNotificationsCount})
              </span>
            )}
          </motion.button>

          {isAdmin && (
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              onClick={navigateToAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/90 bg-blue-50/80 px-3 py-1.5 text-xs font-semibold text-blue-700 shadow-2xs transition-colors hover:bg-blue-100/80 dark:border-cyan-900/70 dark:bg-cyan-950/40 dark:text-cyan-300 dark:hover:bg-cyan-900/50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Admin Portal</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {theme === 'light' ? (
              <>
                <Moon className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Dark</span>
              </>
            ) : (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Light</span>
              </>
            )}
          </motion.button>
        </div>
      </div>
    </div>
  );
}
