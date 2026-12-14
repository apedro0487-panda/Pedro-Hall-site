import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './domain/rules';

export function seedDatabase(db: DatabaseSync): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (existingUsers.count > 0) {
    // Backfill initial wallet balances & Pedro Hall branding for pre-existing local SQLite files
    const existingTx = db.prepare('SELECT COUNT(*) as count FROM wallet_transactions').get() as { count: number };
    if (existingTx.count === 0) {
      const rows = db
        .prepare(
          `SELECT u.id, u.wallet_balance_cents, GROUP_CONCAT(r.slug) as roles
           FROM users u
           LEFT JOIN user_roles ur ON ur.user_id = u.id
           LEFT JOIN roles r ON r.id = ur.role_id
           GROUP BY u.id`
        )
        .all() as Array<{ id: number; wallet_balance_cents: number; roles: string | null }>;
      for (const row of rows) {
        if (Number(row.wallet_balance_cents) === 0) {
          const roleList = row.roles ? row.roles.split(',') : [];
          const startBalance = roleList.includes('admin') ? 100000 : roleList.includes('user') ? 25000 : 15000;
          db.prepare('UPDATE users SET wallet_balance_cents = ? WHERE id = ?').run(startBalance, row.id);
          db.prepare(
            'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(
            row.id,
            'top_up',
            startBalance,
            startBalance,
            'Opening Deposit',
            `INIT-${row.id}`,
            'Initial Pedro Hall wallet balance'
          );
        }
      }
    }
    db.prepare("UPDATE publisher_settings SET value = 'Pedro Hall' WHERE key = 'platform_name' AND value = 'Meridian'").run();
    return;
  }

  const demoPasswordHash = hashPassword('MeridianDemo!2026');

  // 1. Roles
  const roles = [
    ['user', 'General User', 'Shop marketplace, join discussions, and chat in real time'],
    ['seller', 'Internal Seller', 'List products, manage inventory, fulfill orders, and promote listings'],
    ['advertiser', 'External Advertiser', 'Create brand campaigns, creatives, and analyze CTR/spend'],
    ['publisher', 'Publisher', 'Manage ad placements, review and approve/reject campaigns'],
    ['admin', 'Administrator', 'Full platform governance, moderation, audit logs, and settings'],
  ] as const;

  const insertRole = db.prepare('INSERT INTO roles (slug, name, description) VALUES (?, ?, ?)');
  for (const [slug, name, desc] of roles) {
    insertRole.run(slug, name, desc);
  }

  // 2. Demo users covering all 5 roles
  const users = [
    {
      name: 'Elena Park',
      email: 'user@meridian.local',
      role: 'user',
      bio: 'Industrial designer & mechanical keyboard enthusiast.',
    },
    {
      name: 'Marcus Vance',
      email: 'seller@meridian.local',
      role: 'seller',
      bio: 'Founder of Atelier Vance — precision anodized studio hardware.',
    },
    {
      name: 'Sophia Chen',
      email: 'advertiser@meridian.local',
      role: 'advertiser',
      bio: 'Growth Director at Nordik Acoustics.',
    },
    {
      name: 'David Mercer',
      email: 'publisher@meridian.local',
      role: 'publisher',
      bio: 'Head of Commercial Inventory & Ad Quality.',
    },
    {
      name: 'Alex Rivera',
      email: 'admin@meridian.local',
      role: 'admin',
      bio: 'Platform Operations & Trust Lead.',
    },
  ];

  const insertUser = db.prepare(
    "INSERT INTO users (name, email, password_hash, bio, wallet_balance_cents, last_seen_at) VALUES (?, ?, ?, ?, ?, datetime('now'))"
  );
  const getRoleId = db.prepare('SELECT id FROM roles WHERE slug = ?');
  const insertUserRole = db.prepare('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)');
  const insertNotifPref = db.prepare('INSERT INTO notification_preferences (user_id) VALUES (?)');

  const userIds: Record<string, number> = {};
  for (const u of users) {
    const startBalance = u.role === 'user' ? 25000 : u.role === 'admin' ? 100000 : 15000;
    const res = insertUser.run(u.name, u.email, demoPasswordHash, u.bio, startBalance);
    const uid = Number(res.lastInsertRowid);
    userIds[u.role] = uid;
    const r = getRoleId.get(u.role) as { id: number };
    insertUserRole.run(uid, r.id);
    insertNotifPref.run(uid);
    db.prepare(
      'INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, payment_method, reference, note) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uid, 'top_up', startBalance, startBalance, 'Opening Deposit', `INIT-${uid}`, 'Initial Pedro Hall wallet balance');
  }

  // Seller & Advertiser profiles
  const sellerRes = db
    .prepare('INSERT INTO sellers (user_id, store_name, slug, description) VALUES (?, ?, ?, ?)')
    .run(
      userIds.seller,
      'Atelier Vance Hardware',
      'atelier-vance',
      'CNC-machined input devices, acoustic studio gear, and architectural desk essentials.'
    );
  const sellerId = Number(sellerRes.lastInsertRowid);

  db.prepare('INSERT INTO advertisers (user_id, brand_name, website_url, industry) VALUES (?, ?, ?, ?)').run(
    userIds.advertiser,
    'Nordik Acoustics',
    'https://nordik-acoustics.example.com',
    'Audio & Studio Hardware'
  );

  // Publisher / Platform settings
  const insertSetting = db.prepare('INSERT INTO publisher_settings (key, value) VALUES (?, ?)');
  insertSetting.run('platform_name', 'Pedro Hall');
  insertSetting.run('free_shipping_threshold_cents', '15000');
  insertSetting.run('flat_shipping_cents', '1200');
  insertSetting.run('ad_auto_expire_enabled', 'true');
  insertSetting.run('allow_new_registrations', 'true');

  // 3. Product Categories
  const categories = [
    ['Audio & Acoustics', 'audio-acoustics', 'Studio headphones, DACs, and acoustic monitors'],
    ['Input Devices', 'input-devices', 'CNC mechanical keyboards, switches, and precision mice'],
    ['Lighting & Desk', 'lighting-desk', 'Architectural task lamps and modular desk organizers'],
    ['Workspace Stands', 'workspace-stands', 'Anodized laptop risers and dual-display arms'],
  ] as const;
  const insertCat = db.prepare('INSERT INTO product_categories (name, slug, description) VALUES (?, ?, ?)');
  const catIds: Record<string, number> = {};
  for (const [name, slug, desc] of categories) {
    const r = insertCat.run(name, slug, desc);
    catIds[slug] = Number(r.lastInsertRowid);
  }

  // 4. Products, Images & Variants
  const products = [
    {
      cat: 'audio-acoustics',
      title: 'Aether Reference Wireless Headphones',
      slug: 'aether-reference-headphones',
      sku: 'AV-AETH-01',
      summary: 'Planar-magnetic wireless studio headphones in matte navy anodized aluminum.',
      description:
        'Engineered for mixing and deep focus work. Features dual-chamber 45mm planar drivers, 48-hour battery life, USB-C lossless audio, and replaceable memory-foam lambskin pads.',
      priceCents: 34900,
      compareAtCents: 39900,
      stock: 28,
      featured: 1,
      image: '/src/assets/images/product_studio_headphones_1797185862594.jpg',
      variants: [
        ['Matte Navy / Brushed Aluminum', 'AV-AETH-01-NVY', 34900, 18],
        ['Slate Silver / Obsidian Pads', 'AV-AETH-01-SLV', 35900, 10],
      ],
    },
    {
      cat: 'input-devices',
      title: 'Nomad 60 CNC Mechanical Keyboard',
      slug: 'nomad-60-cnc-keyboard',
      sku: 'AV-NMD60-02',
      summary: 'Gasket-mounted 60% aluminum keyboard with slate PBT keycaps and hot-swap PCB.',
      description:
        'Milled from a single billet of 6063 aluminum with brass internal weight, QMK/VIA firmware support, pre-lubed linear switches, and double-shot slate and chalk PBT keycaps.',
      priceCents: 22900,
      compareAtCents: null,
      stock: 19,
      featured: 1,
      image: '/src/assets/images/product_mechanical_keyboard_1797185862601.jpg',
      variants: [
        ['Silver Aluminum / Linear Tactile', 'AV-NMD60-LIN', 22900, 12],
        ['Silver Aluminum / Silent Tactile', 'AV-NMD60-SIL', 23900, 7],
      ],
    },
    {
      cat: 'lighting-desk',
      title: 'Solstice Ceramic & Steel Task Lamp',
      slug: 'solstice-ceramic-task-lamp',
      sku: 'AV-SOLS-03',
      summary: 'Warm 2700K–4500K architectural desk lamp with hand-cast matte ceramic shade.',
      description:
        'Provides CRI 97+ glare-free illumination across wide studio desks. Features a weighted slip-cast porcelain base, stepless rotary brass dimmer, and articulated stainless stem.',
      priceCents: 18500,
      compareAtCents: 21500,
      stock: 14,
      featured: 1,
      image: '/src/assets/images/product_ceramic_lamp_1797185863471.jpg',
      variants: [
        ['Chalk Ceramic / Brushed Steel', 'AV-SOLS-CHK', 18500, 14],
      ],
    },
    {
      cat: 'workspace-stands',
      title: 'Monolith Leather Organizer & Riser Kit',
      slug: 'monolith-leather-riser-kit',
      sku: 'AV-MONO-04',
      summary: 'Full-grain slate leather desk valet paired with an anodized aluminum laptop riser.',
      description:
        'Built to unify cables, notebooks, and daily hardware. Includes a stitched Italian full-grain leather caddy and 6mm CNC-bent aluminum ergonomic stand.',
      priceCents: 14500,
      compareAtCents: null,
      stock: 34,
      featured: 0,
      image: '/src/assets/images/product_leather_deskmat_1797185863460.jpg',
      variants: [
        ['Slate Blue Leather + Silver Stand', 'AV-MONO-BLU', 14500, 22],
        ['Charcoal Leather + Space Gray Stand', 'AV-MONO-CHR', 14500, 12],
      ],
    },
    {
      cat: 'input-devices',
      title: 'Vance Coiled Aviator Cable (USB-C)',
      slug: 'vance-coiled-aviator-cable',
      sku: 'AV-CABL-05',
      summary: 'Double-sleeved Techflex USB-C keyboard cable with CNC push-pull connector.',
      description:
        'Hand-terminated 1.8m studio USB-C cable engineered for high-power mechanical keyboards and audio DACs.',
      priceCents: 4800,
      compareAtCents: null,
      stock: 60,
      featured: 0,
      image: '/src/assets/images/product_mechanical_keyboard_1797185862601.jpg',
      variants: [
        ['Graphite / Brushed Chrome', 'AV-CABL-GRP', 4800, 60],
      ],
    },
    {
      cat: 'audio-acoustics',
      title: 'Nordik Acoustic Isolation Pads (Pair)',
      slug: 'nordik-isolation-pads',
      sku: 'AV-ISO-06',
      summary: 'High-density studio monitor decoupling wedges for neutral nearfield response.',
      description:
        'Eliminates desk resonance below 250Hz with dual-angle aluminum and elastomer isolation plates.',
      priceCents: 6400,
      compareAtCents: 7900,
      stock: 5,
      featured: 0,
      image: '/src/assets/images/product_studio_headphones_1797185862594.jpg',
      variants: [
        ['Standard Nearfield Pair', 'AV-ISO-STD', 6400, 5],
      ],
    },
  ];

  const insertProd = db.prepare(`
    INSERT INTO products (seller_id, category_id, title, slug, sku, summary, description, price_cents, compare_at_cents, stock_quantity, status, is_featured, rating_avg, review_count)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?, ?)
  `);
  const insertImg = db.prepare('INSERT INTO product_images (product_id, url, alt_text, sort_order) VALUES (?, ?, ?, ?)');
  const insertVar = db.prepare('INSERT INTO product_variants (product_id, name, sku, price_cents, stock_quantity) VALUES (?, ?, ?, ?, ?)');

  const productIds: number[] = [];
  for (const p of products) {
    const res = insertProd.run(
      sellerId,
      catIds[p.cat],
      p.title,
      p.slug,
      p.sku,
      p.summary,
      p.description,
      p.priceCents,
      p.compareAtCents,
      p.stock,
      p.featured,
      4.8,
      2
    );
    const pid = Number(res.lastInsertRowid);
    productIds.push(pid);
    insertImg.run(pid, p.image, p.title, 0);
    for (const [vName, vSku, vPrice, vStock] of p.variants) {
      insertVar.run(pid, vName, vSku, vPrice, vStock);
    }
  }

  // Reviews
  const insertReview = db.prepare('INSERT INTO reviews (product_id, user_id, rating, title, body) VALUES (?, ?, ?, ?, ?)');
  insertReview.run(
    productIds[0],
    userIds.user,
    5,
    'Dead-neutral imaging for long studio sessions',
    'Clamping force is balanced for 6-hour editing blocks and the USB-C lossless mode has zero noise floor.'
  );
  insertReview.run(
    productIds[1],
    userIds.user,
    5,
    'Solid milled chassis with zero ping',
    'The brass weight and gasket mount make this feel twice the price. VIA keymap synced out of the box.'
  );

  // 5. Initial Order history for General User + Seller analytics
  const orderRes = db
    .prepare(`
      INSERT INTO orders (order_number, user_id, status, subtotal_cents, discount_cents, shipping_cents, total_cents, promo_code, shipping_address_json, billing_name, notes)
      VALUES (?, ?, 'delivered', 34900, 0, 0, 34900, NULL, ?, 'Elena Park', 'Leave at studio concierge')
    `)
    .run(
      'MRD-20261210-00001',
      userIds.user,
      JSON.stringify({
        fullName: 'Elena Park',
        line1: '420 Mercer Street, Suite 4B',
        city: 'Seattle',
        state: 'WA',
        postalCode: '98109',
        country: 'US',
      })
    );
  const order1Id = Number(orderRes.lastInsertRowid);
  db.prepare(`
    INSERT INTO order_items (order_id, product_id, seller_id, title_snapshot, variant_snapshot, sku_snapshot, unit_price_cents, quantity, line_total_cents)
    VALUES (?, ?, ?, 'Aether Reference Wireless Headphones', 'Matte Navy / Brushed Aluminum', 'AV-AETH-01-NVY', 34900, 1, 34900)
  `).run(order1Id, productIds[0], sellerId);
  db.prepare(`
    INSERT INTO payments (order_id, provider, provider_ref, idempotency_key, amount_cents, status, is_test_mode)
    VALUES (?, 'test_mode', 'test_pi_seed_0001', 'seed_order_0001', 34900, 'succeeded', 1)
  `).run(order1Id);

  // 6. Advertising Placements & Hybrid Campaigns
  const placements = [
    ['homepage_hero', 'Homepage Hero Spotlight', 'banner', 'Primary editorial banner at top of marketplace', 1800, 120],
    ['marketplace_sponsored', 'Marketplace Sponsored Grid', 'sponsored_product', 'Featured product placement inside catalog listings', 1400, 95],
    ['community_sponsored', 'Community Sponsored Thread', 'sponsored_content', 'Native sponsored showcase in community forum feed', 1100, 80],
    ['sidebar_promo', 'Workspace Sidebar Unit', 'banner', 'Contextual right-rail showcase across workspace views', 900, 65],
  ] as const;

  const insertPlacement = db.prepare(
    'INSERT INTO advertising_placements (slug, name, slot_type, description, base_cpm_cents, base_cpc_cents) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const placementIds: Record<string, number> = {};
  for (const [slug, name, type, desc, cpm, cpc] of placements) {
    const r = insertPlacement.run(slug, name, type, desc, cpm, cpc);
    placementIds[slug] = Number(r.lastInsertRowid);
  }

  const insertCampaign = db.prepare(`
    INSERT INTO campaigns (owner_user_id, advertiser_type, name, placement_id, product_id, status, bid_model, bid_amount_cents, budget_cents, spent_cents, impressions_count, clicks_count, conversions_count, start_date, end_date, reviewed_by, reviewed_at, review_notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertCreative = db.prepare(`
    INSERT INTO campaign_creatives (campaign_id, headline, body_copy, cta_label, target_url, image_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // Active External Brand Campaign
  const c1 = insertCampaign.run(
    userIds.advertiser,
    'external_brand',
    'Nordik Winter Studio Acoustics 2026',
    placementIds.homepage_hero,
    null,
    'active',
    'cpc',
    120,
    250000,
    42600,
    14200,
    355,
    18,
    '2026-12-01T00:00:00Z',
    '2027-01-31T23:59:59Z',
    userIds.publisher,
    '2026-12-01T09:00:00Z',
    'Brand creative meets editorial contrast & placement guidelines.'
  );
  insertCreative.run(
    Number(c1.lastInsertRowid),
    'Acoustic Clarity for Modern Studios',
    'Discover Nordik nearfield monitors & room calibration kits — 15% studio partner pricing through January.',
    'Explore Nordik',
    'https://nordik-acoustics.example.com',
    '/src/assets/images/hero_unified_commerce_1797185862759.jpg'
  );

  // Active Internal Seller Campaign
  const c2 = insertCampaign.run(
    userIds.seller,
    'internal_seller',
    'Nomad 60 Launch Push',
    placementIds.marketplace_sponsored,
    productIds[1],
    'active',
    'cpc',
    95,
    80000,
    18050,
    6400,
    190,
    24,
    '2026-12-01T00:00:00Z',
    '2027-01-15T23:59:59Z',
    userIds.publisher,
    '2026-12-02T10:30:00Z',
    'Approved for marketplace sponsored grid.'
  );
  insertCreative.run(
    Number(c2.lastInsertRowid),
    'Sponsored · Nomad 60 CNC Keyboard',
    'Billet 6063 aluminum chassis with QMK/VIA support and pre-lubed linear switches.',
    'View Product',
    '/marketplace/nomad-60-cnc-keyboard',
    '/src/assets/images/product_mechanical_keyboard_1797185862601.jpg'
  );

  // Pending Campaign awaiting Publisher approval
  const c3 = insertCampaign.run(
    userIds.advertiser,
    'external_brand',
    'Nordik Acoustic Treatment Community Guide',
    placementIds.community_sponsored,
    null,
    'pending',
    'cpm',
    1100,
    120000,
    0,
    0,
    0,
    0,
    '2026-12-10T00:00:00Z',
    '2027-02-01T23:59:59Z',
    null,
    null,
    ''
  );
  insertCreative.run(
    Number(c3.lastInsertRowid),
    'Sponsored Guide: Treating Small Concrete Studios',
    'Measure RT60 decay times and place broadband absorbers without deadening high frequencies.',
    'Read Technical Guide',
    'https://nordik-acoustics.example.com/rt60-guide',
    '/src/assets/images/product_studio_headphones_1797185862594.jpg'
  );

  // 7. Community Discussion Categories, Threads, Comments & Reactions
  const discCats = [
    ['Hardware & Desk Setups', 'hardware-desk-setups', 'Share keyboard builds, acoustics, and lighting setups'],
    ['Marketplace & Seller Tips', 'marketplace-tips', 'Discuss fulfillment, inventory planning, and storefronts'],
    ['Platform Feedback', 'platform-feedback', 'Feature proposals, release notes, and workflow ideas'],
  ] as const;
  const insertDiscCat = db.prepare('INSERT INTO discussion_categories (name, slug, description) VALUES (?, ?, ?)');
  const discCatIds: Record<string, number> = {};
  for (const [name, slug, desc] of discCats) {
    const r = insertDiscCat.run(name, slug, desc);
    discCatIds[slug] = Number(r.lastInsertRowid);
  }

  const insertDiscussion = db.prepare(
    'INSERT INTO discussions (category_id, user_id, title, body, is_pinned, views_count) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const d1 = insertDiscussion.run(
    discCatIds['hardware-desk-setups'],
    userIds.user,
    'Comparing gasket-mount aluminum 60% boards for quiet studio work',
    'I have been testing the Nomad 60 alongside two custom silicone-sock boards in a shared design studio. With silent tactile switches and a 4mm leather mat underneath, peak resonance drops noticeably. Curious what switch + plate combinations others prefer for all-day typing.',
    1,
    184
  );
  const d2 = insertDiscussion.run(
    discCatIds['marketplace-tips'],
    userIds.seller,
    'How we structured SKU variants and safety stock thresholds for Q4',
    'When we launched the Aether headphones in two finishes, splitting SKU inventory at the variant level prevented overselling on Matte Navy while keeping Slate Silver open for immediate dispatch. Sharing our reorder threshold checklist below.',
    0,
    92
  );
  const d3 = insertDiscussion.run(
    discCatIds['platform-feedback'],
    userIds.publisher,
    'Ad placement transparency standards for Community Sponsored units',
    'All sponsored cards in both Marketplace and Community feeds now require explicit Sponsored labeling, verified destination URLs, and publisher review before delivery begins. Drop feedback on placement density here.',
    0,
    67
  );

  const d1Id = Number(d1.lastInsertRowid);
  const d2Id = Number(d2.lastInsertRowid);
  const insertComment = db.prepare(
    'INSERT INTO comments (discussion_id, user_id, parent_id, body) VALUES (?, ?, ?, ?)'
  );
  const topComment = insertComment.run(
    d1Id,
    userIds.seller,
    null,
    'FR4 or polycarbonate plates pair best with the Nomad 60 if you want a muted bottom-out without sacrificing crispness.'
  );
  insertComment.run(
    d1Id,
    userIds.user,
    Number(topComment.lastInsertRowid),
    'Thanks Marcus! Switched to FR4 this morning and the spacebar pitch is much cleaner.'
  );
  insertComment.run(
    d2Id,
    userIds.admin,
    null,
    'Great breakdown — low-stock alerts trigger automatically when stock drops to 5 units or below.'
  );

  db.prepare("INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (?, 'discussion', ?, 'like')").run(
    userIds.seller,
    d1Id
  );
  db.prepare('INSERT INTO bookmarks (user_id, discussion_id) VALUES (?, ?)').run(userIds.user, d2Id);

  // 8. Real-Time Messaging Conversations & Messages
  const conv1 = db.prepare('INSERT INTO conversations (subject) VALUES (?)').run('Aether Headphones — Custom Studio Order');
  const conv1Id = Number(conv1.lastInsertRowid);
  const insertPart = db.prepare('INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)');
  insertPart.run(conv1Id, userIds.user);
  insertPart.run(conv1Id, userIds.seller);

  const insertMsg = db.prepare('INSERT INTO messages (conversation_id, sender_id, body, read_at) VALUES (?, ?, ?, ?)');
  insertMsg.run(
    conv1Id,
    userIds.user,
    'Hi Marcus, do the Aether headphones include both the braided 3.5mm cable and USB-C DAC cable in the box?',
    new Date().toISOString()
  );
  insertMsg.run(
    conv1Id,
    userIds.seller,
    'Hi Elena! Yes, both cables and the machined aluminum travel case ship standard with every unit.',
    null
  );

  const conv2 = db.prepare('INSERT INTO conversations (subject) VALUES (?)').run('Q1 Banner Campaign Creative Review');
  const conv2Id = Number(conv2.lastInsertRowid);
  insertPart.run(conv2Id, userIds.advertiser);
  insertPart.run(conv2Id, userIds.publisher);
  insertMsg.run(
    conv2Id,
    userIds.advertiser,
    'Hi David, I just submitted the Nordik Acoustic Treatment Community Guide campaign for publisher review.',
    null
  );

  // 9. Notifications & Audit Logs
  const insertNotif = db.prepare(
    'INSERT INTO notifications (user_id, type, title, body, link_view) VALUES (?, ?, ?, ?, ?)'
  );
  insertNotif.run(
    userIds.user,
    'message',
    'New reply from Marcus Vance',
    'Marcus replied regarding Aether Headphones — Custom Studio Order.',
    'messages'
  );
  insertNotif.run(
    userIds.seller,
    'inventory',
    'Low stock warning: Nordik Acoustic Isolation Pads',
    'Only 5 units remaining for SKU AV-ISO-06.',
    'dashboard'
  );
  insertNotif.run(
    userIds.publisher,
    'campaign_pending',
    'Campaign awaiting review',
    'Nordik Acoustic Treatment Community Guide is pending approval.',
    'advertising'
  );

  db.prepare(
    'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?)'
  ).run(
    userIds.admin,
    'platform.initialized',
    'system',
    '1',
    JSON.stringify({ note: 'Seeded initial roles, catalog, hybrid campaigns, community, and messaging' })
  );
}
