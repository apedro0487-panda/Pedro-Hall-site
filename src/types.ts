export type UserRole = 'user' | 'seller' | 'advertiser' | 'publisher' | 'admin';

export type ViewId = 'marketplace' | 'community' | 'messages' | 'advertising' | 'dashboard';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  avatarUrl: string;
  bio: string;
  walletBalanceCents: number;
  roles: UserRole[];
  sellerId: number | null;
  advertiserId: number | null;
}

export interface WalletTransaction {
  id: number;
  user_id: number;
  type: 'top_up' | 'purchase' | 'refund' | 'admin_credit';
  amount_cents: number;
  balance_after_cents: number;
  payment_method: string;
  reference: string;
  note: string;
  created_at: string;
}

export interface DemoAccount {
  id: number;
  name: string;
  email: string;
  roles: UserRole[];
}

export interface ProductCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
}

export interface ProductVariant {
  id: number;
  product_id: number;
  name: string;
  sku: string;
  price_cents: number;
  stock_quantity: number;
}

export interface Product {
  id: number;
  seller_id: number;
  category_id: number;
  category_name: string;
  category_slug: string;
  store_name: string;
  seller_user_id: number;
  title: string;
  slug: string;
  sku: string;
  summary: string;
  description: string;
  price_cents: number;
  compare_at_cents: number | null;
  stock_quantity: number;
  status: string;
  is_featured: number;
  rating_avg: number;
  review_count: number;
  image_url: string;
  variants: ProductVariant[];
}

export interface ProductReview {
  id: number;
  product_id: number;
  user_id: number;
  author_name: string;
  rating: number;
  title: string;
  body: string;
  created_at: string;
}

export interface CartItem {
  id: number;
  productId: number;
  variantId: number | null;
  sellerId: number;
  title: string;
  slug: string;
  variantName: string;
  sku: string;
  unitPriceCents: number;
  availableStock: number;
  quantity: number;
  imageUrl: string;
}

export interface CartPayload {
  cartId: number;
  items: CartItem[];
  totals: {
    subtotalCents: number;
    discountCents: number;
    shippingCents: number;
    totalCents: number;
    appliedPromo: string | null;
  };
  stockWarnings: string[];
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  title_snapshot: string;
  variant_snapshot: string;
  sku_snapshot: string;
  unit_price_cents: number;
  quantity: number;
  line_total_cents: number;
}

export interface Order {
  id: number;
  order_number: string;
  user_id: number;
  customer_name?: string;
  customer_email?: string;
  status: string;
  subtotal_cents: number;
  discount_cents: number;
  shipping_cents: number;
  total_cents: number;
  promo_code: string | null;
  billing_name: string;
  created_at: string;
  items: OrderItem[];
  payment?: {
    provider: string;
    provider_ref: string;
    status: string;
    is_test_mode: number;
  } | null;
}

export interface AdPlacement {
  id: number;
  slug: string;
  name: string;
  slot_type: string;
  description: string;
  base_cpm_cents: number;
  base_cpc_cents: number;
  is_active: number;
}

export interface AdCreativeServed {
  id: number;
  name: string;
  advertiser_type: 'internal_seller' | 'external_brand';
  placement_id: number;
  placement_slug: string;
  placement_name: string;
  product_id: number | null;
  headline: string;
  body_copy: string;
  cta_label: string;
  target_url: string;
  image_url: string;
  owner_name: string;
}

export interface Campaign {
  id: number;
  owner_user_id: number;
  owner_name: string;
  advertiser_type: 'internal_seller' | 'external_brand';
  name: string;
  placement_id: number;
  placement_name: string;
  placement_slug: string;
  product_id: number | null;
  product_title: string | null;
  status: string;
  bid_model: 'cpc' | 'cpm';
  bid_amount_cents: number;
  budget_cents: number;
  spent_cents: number;
  remaining_budget_cents: number;
  impressions_count: number;
  clicks_count: number;
  conversions_count: number;
  ctr: number;
  start_date: string;
  end_date: string;
  review_notes: string;
  headline: string;
  body_copy: string;
  cta_label: string;
  target_url: string;
  image_url: string;
}

export interface DiscussionCategory {
  id: number;
  name: string;
  slug: string;
  description: string;
}

export interface Discussion {
  id: number;
  category_id: number;
  category_name: string;
  category_slug: string;
  user_id: number;
  author_name: string;
  author_bio?: string;
  title: string;
  body: string;
  is_pinned: number;
  is_locked: number;
  views_count: number;
  comments_count: number;
  likes_count: number;
  viewerLiked: boolean;
  viewerBookmarked: boolean;
  created_at: string;
}

export interface DiscussionComment {
  id: number;
  discussion_id: number;
  user_id: number;
  author_name: string;
  parent_id: number | null;
  body: string;
  likes_count: number;
  created_at: string;
}

export interface ConversationPeer {
  id: number;
  name: string;
  email: string;
  online: boolean;
}

export interface Conversation {
  id: number;
  subject: string;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
  peers: ConversationPeer[];
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number;
  sender_name: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  type: string;
  title: string;
  body: string;
  link_view: string;
  is_read: number;
  created_at: string;
}

export interface DashboardData {
  primaryRole: UserRole;
  roles: UserRole[];
  cartItemCount: number;
  unreadNotifications: number;
  unreadMessages: number;
  userMetrics?: {
    orderStats: { count: number; spent_cents: number };
    bookmarkedCount: { count: number };
    discussionCount: { count: number };
  };
  sellerMetrics?: {
    sellerStats: {
      total_products: number;
      low_stock_count: number;
      total_orders: number;
      revenue_cents: number;
    } | null;
    lowStockProducts: Array<{ id: number; title: string; sku: string; stock_quantity: number }>;
    bestSelling: Array<{ id: number; title: string; sku: string; units_sold: number; sales_cents: number }>;
  };
  advertiserMetrics?: {
    total_campaigns: number;
    impressions: number;
    clicks: number;
    spent_cents: number;
    budget_cents: number;
    ctr: number;
    remaining_budget_cents: number;
  };
  publisherMetrics?: {
    pending_campaigns: number;
    active_campaigns: number;
    total_impressions: number;
    total_clicks: number;
    ad_revenue_cents: number;
  };
  adminMetrics?: {
    total_users: number;
    total_sellers: number;
    total_advertisers: number;
    total_products: number;
    total_orders: number;
    gmv_cents: number;
    total_wallet_cents: number;
    pending_approvals: number;
    open_reports: number;
    recent_orders_series?: Array<{
      id: number;
      order_number: string;
      total_cents: number;
      status: string;
      created_at: string;
    }>;
  };
}
