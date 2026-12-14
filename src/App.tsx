import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AuthModal } from './components/AuthModal';
import { AdminPortalView } from './components/AdminPortalView';
import { CartDrawer } from './components/CartDrawer';
import { CommunityView } from './components/CommunityView';
import { DashboardView } from './components/DashboardView';
import { MarketplaceView } from './components/MarketplaceView';
import { MessagingView } from './components/MessagingView';
import { Navbar } from './components/Navbar';
import { NotificationsModal } from './components/NotificationsModal';
import { ToastStack } from './components/ToastStack';
import { WalletModal } from './components/WalletModal';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { AdvertisingView } from './components/AdvertisingView';
import { PlatformProvider, usePlatform } from './context/PlatformContext';

function AppShell() {
  const { activeView, setActiveView, isAdminRoute, navigateToAdmin, user, setCartOpen, setAuthModalOpen, setWalletModalOpen } =
    usePlatform();

  if (isAdminRoute) {
    return (
      <>
        <AdminPortalView />
        <ToastStack />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.055),transparent_55%)] text-slate-900 dark:bg-slate-950 dark:bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.075),transparent_55%)] dark:text-slate-100">
      <Navbar />
      <WorkspaceToolbar />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeView === 'marketplace' && <MarketplaceView />}
            {activeView === 'community' && <CommunityView />}
            {activeView === 'messages' && <MessagingView />}
            {activeView === 'advertising' && <AdvertisingView />}
            {activeView === 'dashboard' && <DashboardView />}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-slate-200/80 bg-white/90 py-12 text-xs text-slate-500 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-950/90 dark:text-slate-400">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="inline-flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="pedrohall-foot" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#2563EB" />
                      <stop offset="100%" stopColor="#06B6D4" />
                    </linearGradient>
                  </defs>
                  <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#pedrohall-foot)" />
                  <path
                    d="M9 17V7.5H13.2C15.1 7.5 16.3 8.6 16.3 10.3C16.3 12 15.1 13.1 13.2 13.1H9"
                    stroke="white"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Pedro Hall</span>
              </div>
              <p className="mt-3 max-w-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Curated hardware marketplace, member wallet &amp; discussions, real-time maker messaging, and commercial campaign operations in one platform.
              </p>
            </div>

            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Explore</div>
              <ul className="mt-3 space-y-2">
                <li>
                  <button
                    type="button"
                    onClick={() => setActiveView('marketplace')}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Marketplace Catalog
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setActiveView('community')}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Community Forum
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setActiveView('messages')}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Direct Messages
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Account &amp; Commerce</div>
              <ul className="mt-3 space-y-2">
                <li>
                  <button
                    type="button"
                    onClick={() => (user ? setWalletModalOpen(true) : setAuthModalOpen(true))}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Wallet &amp; Top Up Funds
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setActiveView('dashboard')}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Account Dashboard
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => (user ? setCartOpen(true) : setAuthModalOpen(true))}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Shopping Cart
                  </button>
                </li>
              </ul>
            </div>

            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Commercial &amp; Operations</div>
              <ul className="mt-3 space-y-2">
                <li>
                  <button
                    type="button"
                    onClick={() => setActiveView('advertising')}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Advertising Studio
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={navigateToAdmin}
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Admin Command Center
                  </button>
                </li>
                <li>
                  <a
                    href="/api/documentation"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="transition-colors hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    API Reference
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
            <span>© 2026 Pedro Hall Commerce &amp; Community. All rights reserved.</span>
            <span>Real-time WebSocket &amp; encrypted wallet checkout enabled</span>
          </div>
        </div>
      </footer>

      <AuthModal />
      <WalletModal />
      <CartDrawer />
      <NotificationsModal />
      <ToastStack />
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <AppShell />
    </PlatformProvider>
  );
}
