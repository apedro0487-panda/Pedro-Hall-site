import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, getAuthToken, setAuthToken } from '../lib/api';
import type { AuthUser, CartPayload, DemoAccount, NotificationItem, ViewId, WalletTransaction } from '../types';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface WsEventPayload {
  event: string;
  data: Record<string, unknown>;
}

interface PlatformContextValue {
  activeView: ViewId;
  setActiveView: (v: ViewId) => void;
  isAdminRoute: boolean;
  navigateToAdmin: () => void;
  navigateToStorefront: (view?: ViewId) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  user: AuthUser | null;
  token: string | null;
  demoAccounts: DemoAccount[];
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    name: string;
    email: string;
    password: string;
    accountType: 'user' | 'seller' | 'advertiser';
    storeName?: string;
    brandName?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  walletBalanceCents: number;
  walletTransactions: WalletTransaction[];
  refreshWallet: () => Promise<void>;
  topUpWallet: (amountCents: number, paymentMethod: string, note?: string) => Promise<void>;
  walletModalOpen: boolean;
  setWalletModalOpen: (open: boolean) => void;
  cart: CartPayload | null;
  refreshCart: () => Promise<void>;
  addToCart: (productId: number, variantId?: number | null, quantity?: number) => Promise<void>;
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: number) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  onlineUserIds: number[];
  wsConnected: boolean;
  sendWsEvent: (payload: Record<string, unknown>) => void;
  subscribeWs: (listener: (ev: WsEventPayload) => void) => () => void;
  toasts: ToastMessage[];
  pushToast: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  notificationsOpen: boolean;
  setNotificationsOpen: (open: boolean) => void;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return /^\/admin(?:\/|$)/.test(window.location.pathname);
}

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const [activeView, setActiveView] = useState<ViewId>('marketplace');
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminPath);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('pedrohall_theme') || localStorage.getItem('meridian_theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => getAuthToken());
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [walletBalanceCents, setWalletBalanceCents] = useState<number>(0);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [cart, setCart] = useState<CartPayload | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<number[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<(ev: WsEventPayload) => void>>(new Set());

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(checkIsAdminPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToAdmin = useCallback(() => {
    if (window.location.pathname !== '/admin') {
      window.history.pushState({}, '', '/admin');
    }
    setIsAdminRoute(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToStorefront = useCallback((view?: ViewId) => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
    if (view) setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('pedrohall_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  }, []);

  const pushToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    apiFetch<DemoAccount[]>('/api/v1/demo-accounts')
      .then(setDemoAccounts)
      .catch(() => {});
  }, []);

  const refreshWallet = useCallback(async () => {
    if (!token) {
      setWalletBalanceCents(0);
      setWalletTransactions([]);
      return;
    }
    try {
      const data = await apiFetch<{ balanceCents: number; transactions: WalletTransaction[] }>('/api/v1/wallet');
      setWalletBalanceCents(Number(data.balanceCents || 0));
      setWalletTransactions(data.transactions || []);
      setUser((prev) => (prev ? { ...prev, walletBalanceCents: Number(data.balanceCents || 0) } : prev));
    } catch {
      // ignore
    }
  }, [token]);

  const refreshCart = useCallback(async () => {
    if (!token) {
      setCart(null);
      return;
    }
    try {
      const data = await apiFetch<CartPayload>('/api/v1/cart');
      setCart(data);
    } catch {
      // ignore
    }
  }, [token]);

  const refreshNotifications = useCallback(async () => {
    if (!token) {
      setNotifications([]);
      return;
    }
    try {
      const data = await apiFetch<{ items: NotificationItem[] }>('/api/v1/notifications');
      setNotifications(data.items);
    } catch {
      // ignore
    }
  }, [token]);

  const refreshUser = useCallback(async () => {
    if (!token) return;
    try {
      const me = await apiFetch<AuthUser>('/api/v1/auth/me');
      setUser(me);
      setWalletBalanceCents(Number(me.walletBalanceCents || 0));
    } catch {
      setAuthToken(null);
      setToken(null);
      setUser(null);
    }
  }, [token]);

  useEffect(() => {
    if (token && !user) {
      refreshUser();
    }
    // Run on initial mount to restore persisted session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (token) {
      refreshCart();
      refreshNotifications();
      refreshWallet();
    } else {
      setCart(null);
      setNotifications([]);
      setWalletBalanceCents(0);
      setWalletTransactions([]);
    }
  }, [token, refreshCart, refreshNotifications, refreshWallet]);

  // Real-time WebSocket connection for authenticated users
  useEffect(() => {
    if (!token) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      setOnlineUserIds([]);
      return;
    }

    let closedIntentionally = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token!)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WsEventPayload;
          if (parsed.event === 'presence:update' && Array.isArray(parsed.data?.onlineUserIds)) {
            setOnlineUserIds(parsed.data.onlineUserIds as number[]);
          } else if (parsed.event === 'notification:created') {
            const notif = parsed.data as unknown as NotificationItem;
            setNotifications((prev) => [notif, ...prev]);
            if (notif.type === 'wallet') {
              refreshWallet();
              if (!notif.title.startsWith('Wallet topped up')) {
                pushToast('info', notif.title);
              }
            } else {
              pushToast('info', notif.title);
            }
          }
          for (const listener of listenersRef.current) {
            listener(parsed);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedIntentionally) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();

    return () => {
      closedIntentionally = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [token, pushToast, refreshWallet]);

  const sendWsEvent = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const subscribeWs = useCallback((listener: (ev: WsEventPayload) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.token);
      setToken(res.token);
      setUser(res.user);
      setWalletBalanceCents(Number(res.user.walletBalanceCents || 0));
      setAuthModalOpen(false);
      pushToast('success', `Signed in as ${res.user.name}`);
    },
    [pushToast]
  );

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      accountType: 'user' | 'seller' | 'advertiser';
      storeName?: string;
      brandName?: string;
    }) => {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      setToken(res.token);
      setUser(res.user);
      setWalletBalanceCents(Number(res.user.walletBalanceCents || 0));
      setAuthModalOpen(false);
      pushToast('success', `Account created for ${res.user.name}`);
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    try {
      if (token) {
        await apiFetch('/api/v1/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore
    }
    setAuthToken(null);
    setToken(null);
    setUser(null);
    setWalletBalanceCents(0);
    setWalletTransactions([]);
    setCart(null);
    setNotifications([]);
    pushToast('info', 'Signed out');
  }, [token, pushToast]);

  const topUpWallet = useCallback(
    async (amountCents: number, paymentMethod: string, note?: string) => {
      const res = await apiFetch<{ balanceCents: number; transaction: WalletTransaction }>('/api/v1/wallet/top-up', {
        method: 'POST',
        body: JSON.stringify({ amountCents, paymentMethod, note }),
      });
      setWalletBalanceCents(Number(res.balanceCents || 0));
      setWalletTransactions((prev) => [res.transaction, ...prev]);
      setUser((prev) => (prev ? { ...prev, walletBalanceCents: Number(res.balanceCents || 0) } : prev));
      pushToast('success', `Added $${(amountCents / 100).toFixed(2)} to Pedro Hall Wallet`);
    },
    [pushToast]
  );

  const addToCart = useCallback(
    async (productId: number, variantId?: number | null, quantity = 1) => {
      if (!token) {
        setAuthModalOpen(true);
        pushToast('info', 'Sign in to add items to your cart');
        return;
      }
      try {
        const nextCart = await apiFetch<CartPayload>('/api/v1/cart/items', {
          method: 'POST',
          body: JSON.stringify({ productId, variantId: variantId ?? null, quantity }),
        });
        setCart(nextCart);
        setCartOpen(true);
        pushToast('success', 'Added to cart');
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to add item to cart');
      }
    },
    [token, pushToast]
  );

  const markNotificationRead = useCallback(async (id: number) => {
    await apiFetch(`/api/v1/notifications/${id}/read`, { method: 'POST' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    await apiFetch('/api/v1/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  }, []);

  const unreadNotificationsCount = notifications.filter((n) => !n.is_read).length;

  return (
    <PlatformContext.Provider
      value={{
        activeView,
        setActiveView,
        isAdminRoute,
        navigateToAdmin,
        navigateToStorefront,
        theme,
        toggleTheme,
        user,
        token,
        demoAccounts,
        login,
        register,
        logout,
        refreshUser,
        walletBalanceCents,
        walletTransactions,
        refreshWallet,
        topUpWallet,
        walletModalOpen,
        setWalletModalOpen,
        cart,
        refreshCart,
        addToCart,
        notifications,
        unreadNotificationsCount,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        onlineUserIds,
        wsConnected,
        sendWsEvent,
        subscribeWs,
        toasts,
        pushToast,
        dismissToast,
        authModalOpen,
        setAuthModalOpen,
        cartOpen,
        setCartOpen,
        notificationsOpen,
        setNotificationsOpen,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
