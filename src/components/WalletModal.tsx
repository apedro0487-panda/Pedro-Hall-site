import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownLeft, ArrowUpRight, CreditCard, Landmark, Plus, Wallet, X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { ApiError, formatMoney, formatShortDate } from '../lib/api';

const PRESET_AMOUNTS_DOLLARS = [25, 50, 100, 250, 500];

const PAYMENT_SOURCES = [
  { id: 'Card •••• 4242', label: 'Visa Card •••• 4242', icon: CreditCard },
  { id: 'Bank ACH Transfer', label: 'Instant Bank Transfer', icon: Landmark },
  { id: 'Express Digital Pay', label: 'Express Digital Pay', icon: Wallet },
];

export function WalletModal() {
  const {
    user,
    walletModalOpen,
    setWalletModalOpen,
    walletBalanceCents,
    walletTransactions,
    topUpWallet,
    pushToast,
  } = usePlatform();

  const [amountDollars, setAmountDollars] = useState('100');
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_SOURCES[0].id);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleTopUp(e: React.FormEvent) {
    e.preventDefault();
    const parsedDollars = Number(amountDollars);
    const amountCents = Math.round(parsedDollars * 100);
    if (!Number.isFinite(parsedDollars) || amountCents < 500) {
      pushToast('error', 'Minimum top-up amount is $5.00');
      return;
    }
    setBusy(true);
    try {
      await topUpWallet(amountCents, paymentMethod, note.trim() || 'Self wallet top-up');
      setNote('');
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to add funds');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AnimatePresence>
      {walletModalOpen && user && (
        <motion.div
          key="wallet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wallet-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setWalletModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <motion.div
            key="wallet-panel"
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2 id="wallet-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Pedro Hall Wallet &amp; Funds
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Top up your account balance for instant one-click hardware checkout and automatic refunds.
                </p>
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.92 }}
                aria-label="Close wallet modal"
                onClick={() => setWalletModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </motion.button>
            </div>

            {/* Balance Hero Card */}
            <motion.div
              layout
              className="mt-5 flex flex-col justify-between gap-4 rounded-2xl bg-linear-to-br from-slate-900 via-slate-900 to-blue-950 p-6 text-white shadow-md sm:flex-row sm:items-center"
            >
              <div>
                <div className="text-xs font-medium text-cyan-300">Available Wallet Balance</div>
                <motion.div
                  key={walletBalanceCents}
                  initial={{ opacity: 0.6, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  className="mt-1 font-mono text-3xl font-bold tabular-nums tracking-tight"
                >
                  {formatMoney(walletBalanceCents)}
                </motion.div>
                <div className="mt-1 text-xs text-slate-300">{user.email}</div>
              </div>
              <div className="text-xs text-slate-300 sm:text-right">
                <div className="font-semibold text-white">Instant Settlement</div>
                <div className="mt-0.5">0% processing fee on wallet purchases</div>
              </div>
            </motion.div>

            {/* Top Up Form */}
            <form onSubmit={handleTopUp} className="mt-6 space-y-4">
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">Quick Amount</div>
                <div className="mt-2 grid grid-cols-5 gap-2">
                  {PRESET_AMOUNTS_DOLLARS.map((amt) => {
                    const selected = Number(amountDollars) === amt;
                    return (
                      <motion.button
                        key={amt}
                        type="button"
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => setAmountDollars(String(amt))}
                        className={`rounded-lg border py-2 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                            : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        ${amt}
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wallet-custom-amount" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Custom Amount (USD)
                  </label>
                  <input
                    id="wallet-custom-amount"
                    type="number"
                    min="5"
                    max="10000"
                    step="1"
                    required
                    value={amountDollars}
                    onChange={(e) => setAmountDollars(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="wallet-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Reference Note (Optional)
                  </label>
                  <input
                    id="wallet-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Studio hardware budget"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">Funding Source</div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {PAYMENT_SOURCES.map((src) => {
                    const Icon = src.icon;
                    const active = paymentMethod === src.id;
                    return (
                      <motion.button
                        key={src.id}
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setPaymentMethod(src.id)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-all cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50/70 text-blue-700 dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-cyan-300'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{src.label}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              <motion.button
                type="submit"
                disabled={busy}
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.98 }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-blue-700 hover:to-cyan-700 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Processing Deposit...' : `Add ${formatMoney(Math.round((Number(amountDollars) || 0) * 100))} to Wallet`}</span>
              </motion.button>
            </form>

            {/* Transaction Ledger */}
            <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">Recent Wallet Activity</div>
              {walletTransactions.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">No wallet transactions recorded yet.</p>
              ) : (
                <div className="mt-3 max-h-52 space-y-2 overflow-y-auto pr-1">
                  {walletTransactions.map((tx) => {
                    const positive = tx.amount_cents >= 0;
                    return (
                      <motion.div
                        key={tx.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 px-3.5 py-2.5 text-xs dark:border-slate-800"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                              positive
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {positive ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                              {tx.note || tx.type.replace('_', ' ')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tx.payment_method} · {formatShortDate(tx.created_at)}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div
                            className={`font-mono font-bold tabular-nums ${
                              positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {positive ? '+' : ''}
                            {formatMoney(tx.amount_cents)}
                          </div>
                          <div className="font-mono text-[10px] tabular-nums text-slate-500">
                            Bal {formatMoney(tx.balance_after_cents)}
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
