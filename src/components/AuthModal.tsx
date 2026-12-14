import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError } from '../lib/api';

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, user, login, register, logout, refreshUser, demoAccounts, pushToast } =
    usePlatform();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<'user' | 'seller' | 'advertiser'>('user');
  const [storeName, setStoreName] = useState('');
  const [brandName, setBrandName] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setProfileName(user.name);
      setProfileBio(user.bio || '');
    }
  }, [user]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register({ name, email, password, accountType, storeName, brandName });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoLogin(demoEmail: string) {
    setError('');
    setBusy(true);
    try {
      await login(demoEmail, 'MeridianDemo!2026');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/v1/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: profileName, bio: profileBio }),
      });
      await refreshUser();
      pushToast('success', 'Profile updated');
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AnimatePresence>
      {authModalOpen && (
        <motion.div
          key="auth-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setAuthModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <motion.div
            key="auth-panel"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2 id="auth-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {user ? 'Account Settings & Role Switcher' : mode === 'login' ? 'Sign In to Pedro Hall' : 'Create Pedro Hall Account'}
                </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {user
                ? `Signed in as ${user.name} (${user.roles.join(', ')})`
                : 'Access marketplace checkout, real-time chat, forum threads, and role dashboards.'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close account modal"
            onClick={() => setAuthModalOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {user ? (
          <div className="mt-5 space-y-5">
            <form
              onSubmit={handleSaveProfile}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">Profile Details</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">{user.email}</span>
              </div>
              <div>
                <label htmlFor="prof-name" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Display Name
                </label>
                <input
                  id="prof-name"
                  required
                  minLength={2}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="prof-bio" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Bio
                </label>
                <input
                  id="prof-bio"
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  placeholder="Tell the community about your setup or storefront..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
                >
                  Save Profile
                </button>
              </div>
            </form>

            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Switch Role (Real Server Session Login)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handleDemoLogin(acc.email)}
                    className="flex flex-col items-start rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition-colors hover:border-blue-500 hover:bg-blue-50/60 dark:border-slate-700 dark:hover:border-blue-500 dark:hover:bg-blue-950/30 cursor-pointer"
                  >
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{acc.name}</span>
                    <span className="text-slate-600 dark:text-slate-400 capitalize">{acc.roles.join(', ')}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  setAuthModalOpen(false);
                }}
                className="rounded-lg border border-red-300 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/50 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Create Account
              </button>
            </div>

            {error && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-account-type"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Account Role
                    </label>
                    <select
                      id="auth-account-type"
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as 'user' | 'seller' | 'advertiser')}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="user">General User (Shop &amp; Community)</option>
                      <option value="seller">Internal Seller (Sell Products &amp; Promote)</option>
                      <option value="advertiser">External Advertiser (Brand Campaigns)</option>
                    </select>
                  </div>
                  {accountType === 'seller' && (
                    <div>
                      <label htmlFor="auth-store" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Store Name
                      </label>
                      <input
                        id="auth-store"
                        type="text"
                        value={storeName}
                        onChange={(e) => setStoreName(e.target.value)}
                        placeholder="e.g. Precision Hardware Co."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  )}
                  {accountType === 'advertiser' && (
                    <div>
                      <label htmlFor="auth-brand" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Brand Name
                      </label>
                      <input
                        id="auth-brand"
                        type="text"
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                        placeholder="e.g. Studio Acoustics Inc."
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  )}
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            {demoAccounts.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Quick Role Demo Sign-In (Password: MeridianDemo!2026)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {demoAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleDemoLogin(acc.email)}
                      className="flex flex-col items-start rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition-colors hover:border-blue-500 hover:bg-blue-50/60 dark:border-slate-700 dark:hover:border-blue-500 dark:hover:bg-blue-950/30 cursor-pointer"
                    >
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{acc.name}</span>
                      <span className="text-slate-600 dark:text-slate-400 capitalize">
                        {acc.roles.join(', ')} · {acc.email}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
