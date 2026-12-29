// Yaal Collections — boutique: online store + admin panel
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const { db, getSettings, uniqueSlug } = require('./db');
const resources = require('./resources');
const ICONS = require('./icons');
const SqliteStore = require('./session-store');
const C = require('./shop-core');

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.VERCEL ? '/tmp/yaal-uploads' : path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '7d' }));
if (process.env.VERCEL) app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(session({
  name: 'yaal.sid',
  store: new SqliteStore(db),
  secret: process.env.SESSION_SECRET || getOrCreateSecret(),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 7 },
}));

function getOrCreateSecret() {
  const row = db.prepare("SELECT value FROM settings WHERE key='_session_secret'").get();
  if (row) return row.value;
  const s = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('_session_secret', ?)").run(s);
  return s;
}

// ---------- shared locals ----------
const waLink = (num, text) =>
  `https://wa.me/${String(num || '').replace(/\D/g, '')}${text ? '?text=' + encodeURIComponent(text) : ''}`;

app.use((req, res, next) => {
  const s = getSettings();
  res.locals.s = s;
  res.locals.path = req.path;
  res.locals.ist = (d) => d ? new Date(d.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  res.locals.wa = (text) => waLink(s.whatsapp, text);
  res.locals.nl2br = (t) => String(t || '').split(/\n+/).filter(Boolean);
  res.locals.navEdits = db.prepare('SELECT title, slug FROM services WHERE active=1 ORDER BY sort, id').all();
  res.locals.navCats = db.prepare('SELECT name, slug FROM shop_categories WHERE active=1 ORDER BY sort, id').all();
  res.locals.year = new Date().getFullYear();
  res.locals.icon = (n) => ICONS[n] || '';
  res.locals.isVideo = (f) => /\.(mp4|webm|mov)$/i.test(f || '');
  res.locals.initial = (n) => String(n || '?').trim().charAt(0).toUpperCase();
  res.locals.mapsUrl = (s.map_query || s.address) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.map_query || s.address)}` : '';
  next();
});

// online shop: catalogue, cart, customer accounts, checkout, my orders
require('./shop')(app);

// ---------- public site ----------
const activeOffers = () => db.prepare(
  "SELECT * FROM offers WHERE active=1 AND (valid_till='' OR valid_till >= date('now')) ORDER BY sort, id").all();

const edits = () => db.prepare('SELECT * FROM services WHERE active=1 ORDER BY sort, id').all();
const TOPICS = ['A product on the website', 'Help choosing an outfit', 'Order or delivery help', 'Bulk / family order', 'Something else'];

app.get('/', (req, res) => {
  const shop = (where, order, n) => db.prepare(`${C.PRODUCT_SQL} WHERE p.active=1 AND ${where} ORDER BY ${order} LIMIT ${n}`).all();
  res.render('site/home', {
    title: null,
    edits: edits(),
    featured: shop('p.is_featured=1 AND p.stock>0', 'p.sort, p.id', 8),
    newArrivals: shop('p.is_new=1', 'p.created_at DESC, p.id DESC', 8),
    cats: db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM shop_products p WHERE p.category_id=c.id AND p.active=1) cnt,
      (SELECT image FROM shop_products p WHERE p.category_id=c.id AND p.active=1 AND p.image!='' ORDER BY p.is_featured DESC, p.sort, p.id LIMIT 1) cover
      FROM shop_categories c WHERE c.active=1 ORDER BY c.sort, c.id`).all().filter((c) => c.cnt),
    photos: db.prepare("SELECT * FROM gallery WHERE active=1 AND media_type='image' ORDER BY sort, id LIMIT 10").all(),
    offers: activeOffers().slice(0, 3),
    reviews: db.prepare('SELECT * FROM reviews WHERE active=1 ORDER BY sort, id').all(),
    priceRange: db.prepare(`SELECT MIN(CASE WHEN sale_price>0 THEN sale_price ELSE regular_price END) lo,
      MAX(CASE WHEN sale_price>0 THEN sale_price ELSE regular_price END) hi, COUNT(*) n FROM shop_products WHERE active=1`).get(),
  });
});

app.get('/about', (req, res) => res.render('site/about', {
  title: 'About Us',
  reviews: db.prepare('SELECT * FROM reviews WHERE active=1 ORDER BY sort, id LIMIT 3').all(),
  photos: db.prepare("SELECT * FROM gallery WHERE active=1 AND media_type='image' ORDER BY sort, id LIMIT 10").all(),
}));

app.get('/stories', (req, res) => res.render('site/edits', { title: 'Yaal Stories', edits: edits() }));
app.get('/edits', (req, res) => res.redirect(301, '/stories'));

app.get('/stories/:slug', (req, res, next) => {
  const ed = db.prepare('SELECT * FROM services WHERE slug=? AND active=1').get(req.params.slug);
  if (!ed) return next();
  // a few products to shop under the video, picked from the edit's shop link when it names a category
  let picks = [];
  try {
    const u = new URL(ed.shop_link || '/shop', 'http://x');
    const cat = u.searchParams.get('c'); const q = u.searchParams.get('q');
    if (cat) picks = db.prepare(`${C.PRODUCT_SQL} WHERE p.active=1 AND p.stock>0 AND c.slug=? ORDER BY p.is_featured DESC, p.sort LIMIT 4`).all(cat);
    else if (q) picks = db.prepare(`${C.PRODUCT_SQL} WHERE p.active=1 AND p.stock>0 AND (p.name LIKE ? OR p.description LIKE ?) ORDER BY p.sort LIMIT 4`).all(`%${q}%`, `%${q}%`);
  } catch {}
  if (!picks.length) picks = db.prepare(`${C.PRODUCT_SQL} WHERE p.active=1 AND p.stock>0 ORDER BY p.is_featured DESC, p.sort LIMIT 4`).all();
  res.render('site/edit', {
    title: ed.title, ed, picks,
    others: db.prepare('SELECT * FROM services WHERE active=1 AND id!=? ORDER BY sort, id').all(ed.id),
  });
});

// old / alternative paths
app.get('/services', (req, res) => res.redirect(301, '/stories'));
app.get('/collections', (req, res) => res.redirect(301, '/shop'));

app.get('/gallery', (req, res) => {
  const items = db.prepare('SELECT * FROM gallery WHERE active=1 ORDER BY sort, id').all();
  const tags = [...new Set(items.map((i) => i.tag).filter(Boolean))];
  res.render('site/gallery', { title: 'Gallery', items, tags });
});

app.get('/offers', (req, res) => res.render('site/offers', { title: 'Offers', offers: activeOffers() }));

app.get('/contact', (req, res) => res.render('site/contact', {
  title: 'Contact Us', topics: TOPICS,
  sent: req.query.sent === '1', error: null,
  form: { service: req.query.product ? TOPICS[0] : (req.query.topic || ''), product: String(req.query.product || '').slice(0, 160) },
}));

// basic in-memory rate limit for the public form
const hits = new Map();
app.post('/contact', (req, res) => {
  const ip = req.ip; const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  const f = req.body || {};
  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const form = {
    kind: 'inquiry',
    name: clean(f.name, 100), phone: clean(f.phone, 20), email: clean(f.email, 120),
    service: clean(f.service, 120), product: clean(f.product, 160), preferred_date: clean(f.preferred_date, 20), message: clean(f.message, 2000),
  };
  let error = null;
  if (f.website) return res.redirect('/contact?sent=1'); // honeypot
  if (!form.name || !/^[+\d\s-]{7,20}$/.test(form.phone)) error = 'Please enter your name and a valid phone number.';
  else if (recent.length >= 5) error = 'Too many requests. Please try again later or message us on WhatsApp.';
  if (error) return res.status(400).render('site/contact', { title: 'Contact Us', topics: TOPICS, sent: false, error, form });
  recent.push(now); hits.set(ip, recent);
  db.prepare(`INSERT INTO inquiries (kind, name, phone, email, service, product, preferred_date, message)
    VALUES (@kind, @name, @phone, @email, @service, @product, @preferred_date, @message)`).run(form);
  res.redirect('/contact?sent=1#form');
});

// ---------- admin ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /^(image\/(jpeg|png|webp|gif|avif)|video\/(mp4|webm|quicktime))$/.test(file.mimetype)
      && /\.(jpe?g|png|webp|gif|avif|mp4|webm|mov)$/i.test(file.originalname);
    cb(ok ? null : new Error('Only images (jpg, png, webp) and videos (mp4, webm, mov) are allowed.'), ok);
  },
});

const admin = express.Router();
admin.use((req, res, next) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrf = req.session.csrf;
  res.locals.user = req.session.user;
  res.locals.path = req.path;
  res.locals.flash = req.session.flash; delete req.session.flash;
  res.locals.resources = resources;
  res.locals.newCount = db.prepare("SELECT COUNT(*) c FROM inquiries WHERE status='new'").get().c;
  res.locals.newOrders = db.prepare("SELECT COUNT(*) c FROM orders WHERE status='placed'").get().c;
  next();
});
const back = (req) => {
  try { const u = new URL(req.get('Referer') || ''); if (u.host === req.get('host')) return u.pathname + u.search; } catch {}
  return '/admin';
};
const flash = (req, type, msg) => { req.session.flash = { type, msg }; };
const checkCsrf = (req, res, next) => {
  if (req.method === 'POST' && req.body._csrf !== req.session.csrf) return res.status(403).send('Invalid form token. Go back, refresh and try again.');
  next();
};
const requireAuth = (req, res, next) => (req.session.user ? next() : res.redirect('/admin/login'));

admin.get('/login', (req, res) => res.render('admin/login', { error: null }));
const loginFails = new Map();
admin.post('/login', checkCsrf, (req, res) => {
  const key = req.ip; const fails = (loginFails.get(key) || []).filter((t) => Date.now() - t < 15 * 60 * 1000);
  if (fails.length >= 8) return res.status(429).render('admin/login', { error: 'Too many attempts. Try again in 15 minutes.' });
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(String(req.body.username || '').trim());
  if (!u || !bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) {
    fails.push(Date.now()); loginFails.set(key, fails);
    return res.status(401).render('admin/login', { error: 'Incorrect username or password.' });
  }
  req.session.regenerate(() => {
    req.session.user = { id: u.id, username: u.username };
    req.session.cookie.maxAge = 1000 * 60 * 60 * 8; // admin sessions last 8 hours
    res.redirect('/admin');
  });
});
admin.post('/logout', checkCsrf, (req, res) => req.session.destroy(() => res.redirect('/admin/login')));

admin.use(requireAuth);

// multipart forms: parse files first, then verify CSRF from the parsed body
admin.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  if (req.is('multipart/form-data')) {
    return upload.any()(req, res, (err) => {
      if (err) { flash(req, 'error', err.message); return res.redirect(back(req)); }
      checkCsrf(req, res, next);
    });
  }
  checkCsrf(req, res, next);
});

// online shop admin: orders, inventory, customers
require('./shop-admin')(admin, { flash });

admin.get('/', (req, res) => {
  const count = (t, w = '1=1') => db.prepare(`SELECT COUNT(*) c FROM ${t} WHERE ${w}`).get().c;
  const low = Math.max(0, parseInt(res.locals.s.low_stock_alert, 10) || 0);
  res.render('admin/dashboard', {
    shop: {
      newOrders: count('orders', "status='placed'"),
      toShip: count('orders', "status IN ('confirmed','packed')"),
      unpaidUpi: count('orders', "payment_method='upi' AND payment_status='pending' AND status!='cancelled'"),
      month: db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) amt FROM orders WHERE status!='cancelled'
        AND strftime('%Y-%m', created_at, '+330 minutes') = strftime('%Y-%m', 'now', '+330 minutes')`).get(),
      low: count('shop_products', `active=1 AND stock>0 AND stock<=${low}`), out: count('shop_products', 'active=1 AND stock<=0'),
      customers: count('customers'),
    },
    recentOrders: db.prepare('SELECT o.*, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) cnt FROM orders o ORDER BY id DESC LIMIT 6').all(),
    stats: {
      newInq: count('inquiries', "status='new'"), open: count('inquiries', "status IN ('new','contacted')"),
      products: count('shop_products', 'active=1'), gallery: count('gallery', 'active=1'), offers: count('offers', 'active=1'),
      totalInq: count('inquiries'),
    },
    recent: db.prepare('SELECT * FROM inquiries ORDER BY id DESC LIMIT 8').all(),
    placeholderWa: /^9199999/.test(res.locals.s.whatsapp || ''),
  });
});

// --- inquiries ---
const STATUSES = ['new', 'contacted', 'ordered', 'closed'];
admin.get('/inquiries', (req, res) => {
  const { status = '', kind = '', q = '' } = req.query;
  let sql = 'SELECT * FROM inquiries WHERE 1=1'; const a = [];
  if (STATUSES.includes(status)) { sql += ' AND status=?'; a.push(status); }
  if (['inquiry', 'appointment'].includes(kind)) { sql += ' AND kind=?'; a.push(kind); }
  if (q) { sql += ' AND (name LIKE ? OR phone LIKE ? OR message LIKE ?)'; a.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY id DESC LIMIT 500';
  res.render('admin/inquiries', { rows: db.prepare(sql).all(...a), STATUSES, f: { status, kind, q } });
});
admin.get('/inquiries.csv', (req, res) => {
  const rows = db.prepare('SELECT * FROM inquiries ORDER BY id DESC').all();
  const cols = ['id', 'created_at', 'kind', 'status', 'name', 'phone', 'email', 'service', 'product', 'preferred_date', 'message', 'notes'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="yaal-enquiries.csv"' });
  res.send('﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'));
});
admin.get('/inquiries/:id', (req, res, next) => {
  const r = db.prepare('SELECT * FROM inquiries WHERE id=?').get(req.params.id);
  if (!r) return next();
  res.render('admin/inquiry', { r, STATUSES, waReply: waLink(r.phone.replace(/\D/g, '').length === 10 ? '91' + r.phone : r.phone, `Hi ${r.name}, thank you for contacting ${res.locals.s.business_name}!`) });
});
admin.post('/inquiries/:id', (req, res) => {
  const status = STATUSES.includes(req.body.status) ? req.body.status : 'new';
  db.prepare('UPDATE inquiries SET status=?, notes=? WHERE id=?').run(status, String(req.body.notes || '').slice(0, 5000), req.params.id);
  flash(req, 'ok', 'Inquiry updated.');
  res.redirect(`/admin/inquiries/${req.params.id}`);
});
admin.post('/inquiries/:id/delete', (req, res) => {
  db.prepare('DELETE FROM inquiries WHERE id=?').run(req.params.id);
  flash(req, 'ok', 'Inquiry deleted.');
  res.redirect('/admin/inquiries');
});

// --- settings / site content ---
const SETTINGS_GROUPS = require('./settings-schema');
admin.get('/settings', (req, res) => res.render('admin/settings', { groups: SETTINGS_GROUPS,
  videos: db.prepare("SELECT title, file, poster FROM gallery WHERE media_type='video' ORDER BY sort").all() }));
admin.post('/settings', (req, res) => {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const files = Object.fromEntries((req.files || []).map((f) => [f.fieldname, '/uploads/' + f.filename]));
  db.transaction(() => {
    for (const g of SETTINGS_GROUPS) for (const fld of g.fields) {
      if (files[fld.key]) up.run(fld.key, files[fld.key]);
      else if (req.body[fld.key] !== undefined) up.run(fld.key, String(req.body[fld.key]).slice(0, 10000));
    }
  })();
  flash(req, 'ok', 'Website content saved.');
  res.redirect('/admin/settings');
});

admin.get('/password', (req, res) => res.render('admin/password', { error: null }));
admin.post('/password', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.session.user.id);
  const { current, next: nw, confirm } = req.body;
  let error = null;
  if (!bcrypt.compareSync(String(current || ''), u.password_hash)) error = 'Current password is incorrect.';
  else if (String(nw || '').length < 8) error = 'New password must be at least 8 characters.';
  else if (nw !== confirm) error = 'New passwords do not match.';
  if (error) return res.render('admin/password', { error });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(nw, 10), u.id);
  flash(req, 'ok', 'Password changed.');
  res.redirect('/admin');
});

// --- generic CRUD for shop products & categories, edits, gallery, offers, reviews ---
for (const [key, R] of Object.entries(resources)) {
  const optionsFor = () => {
    const o = {};
    for (const f of R.fields) if (f.type === 'select' && f.source) o[f.name] = db.prepare(f.source).all();
    return o;
  };
  admin.get(`/${key}`, (req, res) => {
    res.render('admin/list', { key, R, rows: db.prepare(R.listSql).all() });
  });
  admin.get(`/${key}/new`, (req, res) => res.render('admin/form', { key, R, row: { ...R.defaults }, options: optionsFor() }));
  admin.get(`/${key}/:id`, (req, res, next) => {
    const row = db.prepare(`SELECT * FROM ${R.table} WHERE id=?`).get(req.params.id);
    if (!row) return next();
    res.render('admin/form', { key, R, row, options: optionsFor() });
  });
  admin.post(`/${key}{/:id}`, (req, res) => {
    const id = req.params.id ? Number(req.params.id) : null;
    const existing = id ? db.prepare(`SELECT * FROM ${R.table} WHERE id=?`).get(id) : {};
    const files = Object.fromEntries((req.files || []).map((f) => [f.fieldname, f]));
    const data = {};
    for (const f of R.fields) {
      const v = req.body[f.name];
      if (f.type === 'checkbox') data[f.name] = v ? 1 : 0;
      else if (f.type === 'number') data[f.name] = Number(v) || 0;
      else if (f.type === 'select') data[f.name] = v === '' || v === undefined ? null : (f.source ? Number(v) : String(v));
      else if (f.type === 'file') {
        if (files[f.name]) data[f.name] = '/uploads/' + files[f.name].filename;
        else if (req.body[`${f.name}__clear`]) data[f.name] = '';
        else if (v !== undefined && v !== existing[f.name]) data[f.name] = String(v).trim(); // path typed manually
        else data[f.name] = existing[f.name] ?? '';
      } else data[f.name] = String(v ?? '').slice(0, 10000);
    }
    if (R.required) for (const r of R.required) if (!data[r]) {
      flash(req, 'error', `${R.fields.find((x) => x.name === r).label} is required.`);
      return res.redirect(back(req));
    }
    if (R.beforeSave) R.beforeSave(data, files, existing);
    if (R.validate) {
      const err = R.validate(data, id);
      if (err) { flash(req, 'error', err); return res.redirect(back(req)); }
    }
    if (R.slugFrom) data.slug = uniqueSlug(R.table, data[R.slugFrom], id);
    const cols = Object.keys(data);
    db.transaction(() => {
      let rowId = id;
      if (id) db.prepare(`UPDATE ${R.table} SET ${cols.map((c) => `${c}=@${c}`).join(', ')} WHERE id=@__id`).run({ ...data, __id: id });
      else rowId = db.prepare(`INSERT INTO ${R.table} (${cols.join(',')}) VALUES (${cols.map((c) => '@' + c).join(',')})`).run(data).lastInsertRowid;
      if (R.afterSave) R.afterSave(rowId, data, existing);
    })();
    flash(req, 'ok', `${R.singular} saved.`);
    res.redirect(`/admin/${key}`);
  });
  admin.post(`/${key}/:id/delete`, (req, res) => {
    db.prepare(`DELETE FROM ${R.table} WHERE id=?`).run(req.params.id);
    flash(req, 'ok', `${R.singular} deleted.`);
    res.redirect(`/admin/${key}`);
  });
  admin.post(`/${key}/:id/toggle`, (req, res) => {
    db.prepare(`UPDATE ${R.table} SET active = 1 - active WHERE id=?`).run(req.params.id);
    res.redirect(`/admin/${key}`);
  });
}

app.use('/admin', admin);

app.use((req, res) => {
  // /admin/* skips the shop locals, so give the public header safe defaults
  res.locals.customer ??= null; res.locals.cartCount ??= 0;
  res.status(404).render('site/404', { title: 'Page not found' });
});
app.use((err, req, res, next) => { console.error(err); res.status(500).send('Something went wrong.'); });

if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`Yaal Collections running on http://localhost:${PORT}  (admin: /admin)`));
}
module.exports = app;
