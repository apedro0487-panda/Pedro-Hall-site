import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CreditCard, Minus, Plus, Trash2, Wallet, X } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, ApiError, formatMoney } from '../lib/api';
import type { CartPayload, Order } from '../types';

export function CartDrawer() {
  const {
    cartOpen,
    setCartOpen,
    cart,
    refreshCart,
    walletBalanceCents,
    refreshWallet,
    setWalletModalOpen,
    pushToast,
    setActiveView,
    wsConnected,
  } = usePlatform();
  const [promoInput, setPromoInput] = useState('');
  const [step, setStep] = useState<'cart' | 'checkout' | 'receipt'>('cart');
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'card'>('wallet');
  const [fullName, setFullName] = useState('Elena Park');
  const [line1, setLine1] = useState('420 Mercer Street, Suite 4B');
  const [city, setCity] = useState('Seattle');
  const [stateCode, setStateCode] = useState('WA');
  const [postalCode, setPostalCode] = useState('98109');
  const [notes, setNotes] = useState('');
  const [simulateDecline, setSimulateDecline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ order: Order; message: string } | null>(null);

  async function updateQty(itemId: number, quantity: number) {
    try {
      await apiFetch<CartPayload>(`/api/v1/cart/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      await refreshCart();
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Unable to update quantity');
    }
  }

  async function removeItem(itemId: number) {
    await apiFetch<CartPayload>(`/api/v1/cart/items/${itemId}`, { method: 'DELETE' });
    await refreshCart();
  }

  async function applyPromo(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch<CartPayload>('/api/v1/cart/promo', {
        method: 'POST',
        body: JSON.stringify({ promoCode: promoInput }),
      });
      await refreshCart();
      pushToast('success', promoInput ? `Promo ${promoInput.toUpperCase()} applied` : 'Promo cleared');
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Invalid promo code');
    }
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{
        order: Order;
        paymentResult: { message: string; isTestMode: boolean; status: string };
      }>('/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: `ui_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          shippingAddress: { fullName, line1, city, state: stateCode, postalCode, country: 'US' },
          billingName: fullName,
          notes,
          paymentMethod,
          paymentMethodToken: paymentMethod === 'card' ? (simulateDecline ? 'tok_test_fail' : 'tok_test_visa') : undefined,
        }),
      });
      await Promise.all([refreshCart(), refreshWallet()]);
      setReceipt({ order: res.order, message: res.paymentResult.message });
      setStep('receipt');
      if (!wsConnected) {
        pushToast(
          res.order.status === 'paid' ? 'success' : 'error',
          `Order ${res.order.order_number}: ${res.order.status}`
        );
      }
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Checkout failed');
    } finally {
      setBusy(false);
    }
  }

  function closeAndReset() {
    setCartOpen(false);
    if (step === 'receipt') {
      setStep('cart');
      setReceipt(null);
    }
  }

  const totalCents = cart?.totals.totalCents ?? 0;
  const walletShortfall = paymentMethod === 'wallet' && walletBalanceCents < totalCents;

  return (
    <AnimatePresence>
      {cartOpen && (
        <motion.div
          key="cart-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cart-drawer-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAndReset();
          }}
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
        >
          <motion.div
            key="cart-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 id="cart-drawer-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
                {step === 'cart' ? 'Shopping Cart' : step === 'checkout' ? 'Checkout' : 'Order Confirmation'}
              </h2>
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.92 }}
                aria-label="Close cart drawer"
                onClick={closeAndReset}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </motion.button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {step === 'receipt' && receipt ? (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Order Reference</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                      {receipt.order.order_number}
                    </div>
                    <div className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                      Status: <span className="uppercase">{receipt.order.status}</span> · Total:{' '}
                      <span className="font-mono tabular-nums">{formatMoney(receipt.order.total_cents)}</span>
                    </div>
                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{receipt.message}</p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      closeAndReset();
                      setActiveView('dashboard');
                    }}
                    className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    View Order in Dashboard
                  </motion.button>
                </motion.div>
              ) : !cart || cart.items.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Your cart is empty.</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Add products from the Pedro Hall marketplace to begin checkout.
                  </p>
                </div>
              ) : step === 'cart' ? (
                <div className="space-y-4">
                  <AnimatePresence initial={false}>
                    {cart.items.map((item) => (
                      <motion.div
                        key={item.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: 40 }}
                        className="flex gap-3 border-b border-slate-200 pb-4 dark:border-slate-800"
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-16 w-20 rounded-md border border-slate-200 object-cover dark:border-slate-700"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {item.variantName} · {item.sku}
                          </div>
                          <div className="mt-2 flex items-center justify-between">
                            <div className="flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700">
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.85 }}
                                aria-label={`Decrease quantity of ${item.title}`}
                                onClick={() => updateQty(item.id, item.quantity - 1)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 cursor-pointer"
                              >
                                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                              </motion.button>
                              <span className="px-2 font-mono text-xs tabular-nums">{item.quantity}</span>
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.85 }}
                                aria-label={`Increase quantity of ${item.title}`}
                                onClick={() => updateQty(item.id, item.quantity + 1)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              </motion.button>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {formatMoney(item.unitPriceCents * item.quantity)}
                              </span>
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.85 }}
                                aria-label={`Remove ${item.title}`}
                                onClick={() => removeItem(item.id)}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </motion.button>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>

                  <form onSubmit={applyPromo} className="flex gap-2 pt-2">
                    <input
                      type="text"
                      aria-label="Promo code"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="Promo code (e.g. PEDRO10)"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.96 }}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Apply
                    </motion.button>
                  </form>

                  <div className="space-y-1.5 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatMoney(cart.totals.subtotalCents)}</span>
                    </div>
                    {cart.totals.discountCents > 0 && (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>Discount ({cart.totals.appliedPromo})</span>
                        <span className="font-mono tabular-nums">-{formatMoney(cart.totals.discountCents)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Shipping (Free over $150)</span>
                      <span className="font-mono tabular-nums">
                        {cart.totals.shippingCents === 0 ? 'Free' : formatMoney(cart.totals.shippingCents)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                      <span>Total</span>
                      <span className="font-mono tabular-nums">{formatMoney(cart.totals.totalCents)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Payment Method</div>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setPaymentMethod('wallet')}
                        className={`flex flex-col items-start rounded-xl border p-3 text-left text-xs transition-all cursor-pointer ${
                          paymentMethod === 'wallet'
                            ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-cyan-100'
                            : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Pedro Hall Wallet</span>
                        </div>
                        <span className="mt-1 font-mono text-[11px] tabular-nums opacity-85">
                          Bal: {formatMoney(walletBalanceCents)}
                        </span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => setPaymentMethod('card')}
                        className={`flex flex-col items-start rounded-xl border p-3 text-left text-xs transition-all cursor-pointer ${
                          paymentMethod === 'card'
                            ? 'border-blue-600 bg-blue-50/70 text-blue-900 dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-cyan-100'
                            : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-semibold">
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Card / Stripe</span>
                        </div>
                        <span className="mt-1 text-[11px] opacity-85">Direct card billing</span>
                      </motion.button>
                    </div>
                  </div>

                  {walletShortfall && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      <span>Wallet balance is {formatMoney(totalCents - walletBalanceCents)} short.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCartOpen(false);
                          setWalletModalOpen(true);
                        }}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 whitespace-nowrap cursor-pointer"
                      >
                        Top Up Wallet
                      </button>
                    </div>
                  )}

                  <div>
                    <label htmlFor="ship-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Recipient Full Name
                    </label>
                    <input
                      id="ship-name"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label htmlFor="ship-line1" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Street Address
                    </label>
                    <input
                      id="ship-line1"
                      required
                      value={line1}
                      onChange={(e) => setLine1(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="ship-city" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        City
                      </label>
                      <input
                        id="ship-city"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="ship-state" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        State
                      </label>
                      <input
                        id="ship-state"
                        required
                        value={stateCode}
                        onChange={(e) => setStateCode(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="ship-zip" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Postal Code
                      </label>
                      <input
                        id="ship-zip"
                        required
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="ship-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Delivery Notes
                    </label>
                    <input
                      id="ship-notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  {paymentMethod === 'card' && (
                    <label className="flex items-center gap-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={simulateDecline}
                        onChange={(e) => setSimulateDecline(e.target.checked)}
                      />
                      <span>Simulate declined card (`payment_failed` test state)</span>
                    </label>
                  )}
                </form>
              )}
            </div>

            {cart && cart.items.length > 0 && step !== 'receipt' && (
              <div className="border-t border-slate-200 px-6 py-4 dark:border-slate-800">
                {step === 'cart' ? (
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setStep('checkout')}
                    className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
                  >
                    Proceed to Checkout ({formatMoney(cart.totals.totalCents)})
                  </motion.button>
                ) : (
                  <div className="flex gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => setStep('cart')}
                      className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Back
                    </motion.button>
                    <motion.button
                      type="submit"
                      form="checkout-form"
                      disabled={busy || walletShortfall}
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.98 }}
                      className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? 'Processing...' : `Pay ${formatMoney(cart.totals.totalCents)}`}
                    </motion.button>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
