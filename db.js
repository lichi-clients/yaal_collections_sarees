// SQLite database: schema + first-run seed data.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

// Vercel's filesystem is read-only except /tmp (and /tmp is wiped between instances).
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/yaal-data' : path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'yaal.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
-- "services" holds the Yaal Stories: showcase reels, each linked to part of the shop
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, summary TEXT DEFAULT '',
  description TEXT DEFAULT '', video TEXT DEFAULT '', poster TEXT DEFAULT '', shop_link TEXT DEFAULT '',
  sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY, title TEXT DEFAULT '', media_type TEXT DEFAULT 'image', file TEXT NOT NULL,
  poster TEXT DEFAULT '', tag TEXT DEFAULT '', sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT DEFAULT '', badge TEXT DEFAULT '',
  image TEXT DEFAULT '', valid_till TEXT DEFAULT '', active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, rating INTEGER DEFAULT 5, text TEXT NOT NULL,
  active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY, kind TEXT DEFAULT 'inquiry', name TEXT NOT NULL, phone TEXT NOT NULL,
  email TEXT DEFAULT '', service TEXT DEFAULT '', product TEXT DEFAULT '', preferred_date TEXT DEFAULT '',
  message TEXT DEFAULT '', status TEXT DEFAULT 'new', notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- ---------- online shop ----------
CREATE TABLE IF NOT EXISTS shop_categories (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, description TEXT DEFAULT '',
  sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS shop_products (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL,
  category_id INTEGER REFERENCES shop_categories(id) ON DELETE SET NULL,
  description TEXT DEFAULT '', regular_price INTEGER DEFAULT 0, sale_price INTEGER DEFAULT 0,
  fabric TEXT DEFAULT '', colour TEXT DEFAULT '', length TEXT DEFAULT '', set_details TEXT DEFAULT '',
  sizes TEXT DEFAULT '', blouse_piece TEXT DEFAULT '', stock INTEGER DEFAULT 0,
  image TEXT DEFAULT '', image2 TEXT DEFAULT '', image3 TEXT DEFAULT '', image4 TEXT DEFAULT '', image5 TEXT DEFAULT '',
  is_featured INTEGER DEFAULT 0, is_new INTEGER DEFAULT 0, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, email TEXT DEFAULT '',
  password_hash TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_login TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL, phone TEXT NOT NULL, line1 TEXT NOT NULL, line2 TEXT DEFAULT '', landmark TEXT DEFAULT '',
  city TEXT NOT NULL, state TEXT NOT NULL, pincode TEXT NOT NULL, is_default INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS cart_items (
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
  size TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, added_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, product_id, size)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, order_no TEXT UNIQUE, customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  status TEXT DEFAULT 'placed', payment_method TEXT DEFAULT 'cod', payment_status TEXT DEFAULT 'pending', payment_ref TEXT DEFAULT '',
  ship_name TEXT DEFAULT '', ship_phone TEXT DEFAULT '', ship_line1 TEXT DEFAULT '', ship_line2 TEXT DEFAULT '', ship_landmark TEXT DEFAULT '',
  ship_city TEXT DEFAULT '', ship_state TEXT DEFAULT '', ship_pincode TEXT DEFAULT '',
  subtotal INTEGER DEFAULT 0, shipping INTEGER DEFAULT 0, total INTEGER DEFAULT 0,
  customer_note TEXT DEFAULT '', admin_notes TEXT DEFAULT '', courier TEXT DEFAULT '', tracking_no TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES shop_products(id) ON DELETE SET NULL,
  code TEXT DEFAULT '', name TEXT NOT NULL, image TEXT DEFAULT '', size TEXT DEFAULT '',
  price INTEGER NOT NULL, mrp INTEGER DEFAULT 0, qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL, note TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES shop_products(id) ON DELETE CASCADE,
  change INTEGER NOT NULL, stock_after INTEGER NOT NULL, reason TEXT DEFAULT '', ref TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_moves(product_id);
CREATE INDEX IF NOT EXISTS idx_addr_customer ON addresses(customer_id);
`);

const DEFAULT_SETTINGS = {
  business_name: 'Yaal Collections',
  tagline: 'Sarees & Kurti Sets · Tamil Nadu',
  hero_title: 'Timeless style, uniquely you.',
  hero_subtitle: 'Handpicked silk, silk cotton and cotton sarees, kurti sets and festive wear from Tamil Nadu, delivered across India. Shop online from ₹1,499 or order on WhatsApp.',
  hero_video: '/media/videos/hero.mp4',
  hero_poster: '/media/videos/hero.jpg',
  about_title: 'Yaal is the music of what you wear',
  about_text: 'The yaal is the ancient Tamil harp, an instrument of soft, timeless music. That is the feeling we want every piece at Yaal Collections to carry: graceful, rooted in tradition and still completely you.\n\nWe handpick every saree and kurti set ourselves: soft silks and silk cottons for festivals and weddings, breathable cottons for everyday, and light florals and organzas for the celebrations in between. Each one is draped and filmed before it reaches you, so you can see the real colour and fall.\n\nLike something? Message us on WhatsApp for prices, more photos or a video. We are always happy to help you choose.',
  owner_name: '',
  phone: '+91 63742 81294',
  phone2: '',
  whatsapp: '916374281294',
  email: '',
  address: 'Tamil Nadu',
  hours: 'Mon – Sat: 10:00 AM – 8:00 PM\nSunday: WhatsApp messages only',
  map_query: '',
  instagram: 'https://www.instagram.com/yaal.collections/',
  facebook: '',
  youtube: '',
  announcement: 'Free shipping across India · Cash on delivery available',
  // online shop
  shipping_fee: '0',
  free_shipping_above: '0',
  cod_enabled: '1',
  upi_id: '',
  upi_name: 'Yaal Collections',
  low_stock_alert: '3',
  shop_delivery_text: 'Usually dispatched within 2–3 working days from Tamil Nadu. Delivery across India; time depends on your location.',
  shop_returns_text: 'Received a damaged or wrong item? Message us on WhatsApp within 48 hours of delivery with photos and an unboxing video, and we will make it right.',
};

function seed() {
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);

  if (!db.prepare('SELECT 1 FROM users').get()) {
    const pw = process.env.ADMIN_PASSWORD || 'yaal@123';
    db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
      .run(process.env.ADMIN_USER || 'admin', bcrypt.hashSync(pw, 10));
  }

  if (db.prepare("SELECT value FROM settings WHERE key='_seeded'").get()) return; // already seeded
  db.prepare("INSERT INTO settings (key, value) VALUES ('_seeded', '1')").run();

  const V = (s) => `/media/videos/${s}.mp4`;
  const P = (s) => `/media/videos/${s}.jpg`;
  const F = (s, t) => `/media/frames/${s}-${t}.jpg`;
  const PH = (s) => `/media/photos/${s}.jpg`;

  // "Yaal Stories": reels and lookbooks, each linked to a part of the shop
  const stories = [
    ['The Floral Saree', 'the-floral-saree', 'Soft pink with painted leaves and a mint blouse, part of our festive series.',
      'Pastel pink, hand-painted-look leaves and a fresh mint blouse: this floral saree is light, pretty and so easy to wear. In the reel we also show its sunny yellow sister.\n\nPerfect for day functions, valaikaapu and temple visits. Watch the reel, then shop our light florals below.',
      V('floral-saree'), P('floral-saree'), '/shop?c=organza-georgette'],
    ['Festive Silks, Unfolded', 'festive-silks-unfolded', 'A rani pink silk and a rust gold zari saree, opened up and draped for you.',
      'Festive season calls for silk. In this reel we unfold a rani pink silk with zari buttas and a rust saree with a broad gold border, and drape both so you can see the pallu and border up close.\n\nThese are the colours of Pongal, Deepavali and family weddings. Message us on WhatsApp for prices and more photos.',
      V('festive-silk'), P('festive-silk'), '/shop?c=wedding-festive'],
    ['The Purple Glow', 'the-purple-glow', 'A purple kurti set with zari stripes and a matching dupatta. Wait for the twirl.',
      'Wait for this purple glow: a straight kurti with a scalloped neckline, matching pants and a dupatta striped in gold zari. Comfortable enough for a full day and festive enough for any function.\n\nAvailable in multiple sizes. Comment or message us "PRICE" for sizes and availability.',
      V('purple-glow'), P('purple-glow'), '/shop?c=ready-to-wear'],
    ['Everyday Cottons', 'everyday-cottons', 'Checks, ikats and block prints: breathable cottons you will reach for every day.',
      'Our everyday edit: a green checked cotton with a thin zari border, a blue cotton with block-printed elephants and a rust saree with a black printed border. Soft, breathable and made for Tamil Nadu weather.\n\nCottons are the heart of Yaal. Pair them with a contrast blouse and you are ready.',
      '', PH('green-checks'), '/shop?c=cotton-silk-cotton'],
  ];
  const svcIns = db.prepare('INSERT INTO services (title, slug, summary, description, video, poster, shop_link, sort) VALUES (?,?,?,?,?,?,?,?)');
  stories.forEach((e, i) => svcIns.run(e[0], e[1], e[2], e[3], e[4], e[5], e[6], i));

  const galIns = db.prepare('INSERT INTO gallery (title, media_type, file, poster, tag, sort) VALUES (?,?,?,?,?,?)');
  let s = 0;
  [['The floral saree', 'floral-saree', 'Sarees'], ['Festive silks, unfolded', 'festive-silk', 'Sarees'], ['The purple glow', 'purple-glow', 'Kurti Sets']]
    .forEach(([t, slug, tag]) => galIns.run(t, 'video', V(slug), P(slug), tag, s++));
  [
    ['Green checked cotton with a red blouse', PH('green-checks'), 'Sarees'],
    ['White floral organza, mid-twirl', PH('white-floral-organza'), 'Sarees'],
    ['Purple checks with a green zari border', PH('purple-checks'), 'Sarees'],
    ['Green and black zari drape', PH('green-zari-drape'), 'Details'],
    ['Olive saree with a printed border', PH('olive-saree'), 'Sarees'],
    ['Block-printed elephants on blue', PH('elephant-print'), 'Details'],
    ['Rust saree with a black printed border', PH('rust-black-border'), 'Details'],
    ['Silk cotton in pink, brown and purple', PH('silk-cotton-folds'), 'Details'],
    ['Festive silks, unboxed', PH('festive-unboxing'), 'Kurti Sets'],
    ['The purple kurti set', F('purple-glow', 12), 'Kurti Sets'],
    ['Zari stripes on the dupatta', F('purple-glow', 18), 'Kurti Sets'],
    ['Rust gold pallu', F('festive-silk', 15), 'Details'],
    ['Pink floral saree', F('floral-saree', 5), 'Sarees'],
  ].forEach(([t, file, tag]) => galIns.run(t, 'image', file, '', tag, s++));

  const offIns = db.prepare('INSERT INTO offers (title, description, badge, image, valid_till, sort) VALUES (?,?,?,?,?,?)');
  offIns.run('Launch prices on our online store', 'Celebrate the new Yaal Collections website with special prices across the collection. Your savings are shown on every product.', 'Launch offer', PH('white-floral-organza'), '', 0);
  offIns.run('Free shipping across India', 'Every order ships free from Tamil Nadu, with cash on delivery available.', 'Free shipping', PH('purple-checks'), '', 1);
  offIns.run('A video before you buy', 'Send us the product code on WhatsApp and we will share a short video so you can see the real colour, border and fall.', 'Personal', F('festive-silk', 15), '', 2);
}

// first run of the online shop: categories + products
function seedShop() {
  if (db.prepare('SELECT 1 FROM shop_products').get()) return;
  const items = require('./shop-seed.json');
  const featured = new Set(['SAR001', 'SAR003', 'SAR006', 'SAR010', 'SAR016', 'SAR020', 'SAR021', 'SAR039']);
  const fresh = new Set(['SAR005', 'SAR011', 'SAR013', 'SAR027', 'SAR028', 'SAR030', 'SAR033', 'SAR035']);
  const CATS = [
    ['Silk Sarees', 'Soft silks and Kanchi-style silks with zari borders and grand pallus.'],
    ['Wedding & Festive', 'Muhurtham silks, festive drapes and pieces for Pongal, Deepavali and family weddings.'],
    ['Cotton & Silk Cotton', 'Breathable cottons, silk cottons and linens for work, pooja and everyday grace.'],
    ['Organza & Georgette', 'Light, flowing sarees in soft florals and pastels, comfortable all day.'],
    ['Designer Sarees', 'Embroidered, sequinned and embellished sarees for receptions and evenings.'],
    ['Ready-to-Wear', 'Pre-draped sarees and kurti sets you can wear in minutes.'],
  ];
  const catIns = db.prepare('INSERT INTO shop_categories (name, slug, description, sort) VALUES (?, ?, ?, ?)');
  const prIns = db.prepare(`INSERT INTO shop_products (code, name, slug, category_id, description, regular_price, sale_price, fabric, colour,
    length, set_details, sizes, blouse_piece, stock, image, is_featured, is_new, sort)
    VALUES (@code, @name, @slug, @category_id, @description, @regular_price, @sale_price, @fabric, @colour,
    @length, @set_details, @sizes, @blouse_piece, @stock, @image, @is_featured, @is_new, @sort)`);
  const mv = db.prepare("INSERT INTO stock_moves (product_id, change, stock_after, reason) VALUES (?, ?, ?, 'Opening stock')");
  db.transaction(() => {
    const catId = {};
    CATS.forEach(([name, desc], i) => { catId[name] = catIns.run(name, uniqueSlug('shop_categories', name), desc, i).lastInsertRowid; });
    items.forEach((p, i) => {
      if (!catId[p.category]) catId[p.category] = catIns.run(p.category, uniqueSlug('shop_categories', p.category), '', 99).lastInsertRowid;
      const id = prIns.run({ ...p, slug: uniqueSlug('shop_products', p.name), category_id: catId[p.category],
        image: `/media/shop/${p.code.toLowerCase()}.jpg`, is_featured: featured.has(p.code) ? 1 : 0, is_new: fresh.has(p.code) ? 1 : 0, sort: i }).lastInsertRowid;
      mv.run(id, p.stock, p.stock);
    });
  })();
}

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim()
    .replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

function uniqueSlug(table, base, excludeId) {
  let slug = slugify(base), n = 1;
  const q = db.prepare(`SELECT id FROM ${table} WHERE slug = ? AND id != ?`);
  while (q.get(slug, excludeId || 0)) slug = `${slugify(base)}-${++n}`;
  return slug;
}

function getSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

seed();
seedShop();

module.exports = { db, getSettings, slugify, uniqueSlug, DEFAULT_SETTINGS };
