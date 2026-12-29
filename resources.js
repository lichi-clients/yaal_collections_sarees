// Admin CRUD definitions. Each resource gets list / create / edit / delete / show-hide screens automatically.
const { db } = require('./db');

const img = (n, label, help) => ({ name: n, label, type: 'file', accept: 'image/*', help });

module.exports = {
  'shop-products': {
    title: 'Shop Products', singular: 'Shop product', table: 'shop_products', icon: '🥻', slugFrom: 'name', required: ['code', 'name', 'regular_price'],
    listSql: `SELECT p.*, c.name cat, CASE WHEN p.sale_price>0 THEN p.sale_price ELSE p.regular_price END eff FROM shop_products p
      LEFT JOIN shop_categories c ON c.id=p.category_id ORDER BY p.sort, p.id`,
    columns: [['image', 'Photo', 'thumb'], ['code', 'Code'], ['name', 'Name'], ['cat', 'Category'], ['eff', 'Price', 'inr'], ['stock', 'Stock', 'stock'], ['is_featured', 'Featured', 'bool']],
    publicUrl: (r) => `/shop/${r.slug}`,
    defaults: { active: 1, sort: 0, stock: 0, blouse_piece: 'Included', length: '6.3 Metres' },
    beforeSave: (d) => {
      d.code = String(d.code || '').trim().toUpperCase().replace(/\s+/g, '');
      d.sizes = String(d.sizes || '').split(/[/,]/).map((x) => x.trim().toUpperCase()).filter(Boolean).join('/');
      for (const k of ['regular_price', 'sale_price', 'stock']) d[k] = Math.max(0, Math.round(d[k] || 0));
    },
    validate: (d, id) => {
      if (!/^[A-Z0-9-]{2,20}$/.test(d.code)) return 'Product code can only use letters, numbers and "-" (e.g. SAR041).';
      if (db.prepare('SELECT 1 FROM shop_products WHERE code=? AND id!=?').get(d.code, id || 0)) return `Product code ${d.code} is already used by another product.`;
      if (!d.regular_price) return 'Regular price (MRP) is required.';
      if (d.sale_price && d.sale_price > d.regular_price) return 'Sale price cannot be higher than the regular price.';
      return null;
    },
    // every stock change made in this form is recorded in the inventory history
    afterSave: (id, d, existing) => {
      const before = existing && existing.id ? existing.stock : 0;
      if (d.stock !== before) {
        db.prepare('INSERT INTO stock_moves (product_id, change, stock_after, reason) VALUES (?,?,?,?)')
          .run(id, d.stock - before, d.stock, existing && existing.id ? 'Edited in product form' : 'Opening stock');
      }
    },
    sections: { code: 'Basic details', regular_price: 'Price & stock', fabric: 'Saree details', image: 'Photos', is_featured: 'Display' },
    fields: [
      { name: 'code', label: 'Product code', type: 'text', help: 'Unique code, e.g. SAR041. Shown to customers and on orders.' },
      { name: 'name', label: 'Product name', type: 'text' },
      { name: 'category_id', label: 'Category', type: 'select', source: 'SELECT id value, name label FROM shop_categories ORDER BY sort, id' },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'regular_price', label: 'Regular price / MRP (₹)', type: 'number', help: 'Numbers only, e.g. 5999' },
      { name: 'sale_price', label: 'Sale price (₹)', type: 'number', help: 'Selling price. Leave 0 to sell at the regular price. The discount % is shown automatically.' },
      { name: 'stock', label: 'Stock quantity', type: 'number', help: 'Pieces available. Goes down automatically with every online order. For day-to-day changes use Inventory.' },
      { name: 'fabric', label: 'Fabric', type: 'text' },
      { name: 'colour', label: 'Colour', type: 'text' },
      { name: 'length', label: 'Saree length', type: 'text', help: 'e.g. 6.3 Metres. Leave empty if not applicable.' },
      { name: 'blouse_piece', label: 'Blouse piece', type: 'text', help: 'e.g. Included / Not included' },
      { name: 'set_details', label: 'Set details (optional)', type: 'text', help: 'For sets, e.g. Skirt, Blouse & Dupatta' },
      { name: 'sizes', label: 'Sizes (optional)', type: 'text', help: 'Only for stitched / ready-to-wear items, e.g. S/M/L/XL. Customers must pick one. Leave empty for free-size sarees.' },
      img('image', 'Main photo', 'Portrait photos (3:4) look best.'), img('image2', 'Photo 2'), img('image3', 'Photo 3'), img('image4', 'Photo 4'), img('image5', 'Photo 5'),
      { name: 'is_featured', label: 'Featured (shown first and on the home page)', type: 'checkbox' },
      { name: 'is_new', label: 'New arrival badge', type: 'checkbox' },
      { name: 'active', label: 'Visible in the shop', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number', help: 'Lower numbers show first.' },
    ],
  },
  'shop-categories': {
    title: 'Shop Categories', singular: 'Shop category', table: 'shop_categories', icon: '🗂️', slugFrom: 'name', required: ['name'],
    listSql: `SELECT c.*, (SELECT COUNT(*) FROM shop_products p WHERE p.category_id=c.id) cnt,
      (SELECT COALESCE(SUM(stock),0) FROM shop_products p WHERE p.category_id=c.id) units FROM shop_categories c ORDER BY sort, id`,
    columns: [['name', 'Name'], ['cnt', 'Products'], ['units', 'Pieces in stock'], ['sort', 'Order']],
    publicUrl: (r) => `/shop?c=${r.slug}`,
    defaults: { active: 1, sort: 0 },
    fields: [
      { name: 'name', label: 'Category name', type: 'text' },
      { name: 'description', label: 'Description (optional)', type: 'textarea', help: 'Shown at the top of the category page.' },
      { name: 'active', label: 'Visible in the shop', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number' },
    ],
  },
  services: {
    title: 'Yaal Stories', singular: 'Story', table: 'services', icon: '🎬', slugFrom: 'title', required: ['title'],
    listSql: 'SELECT * FROM services ORDER BY sort, id',
    columns: [['poster', 'Cover', 'thumb'], ['title', 'Edit'], ['shop_link', 'Shop link'], ['video', 'Video', 'bool']],
    publicUrl: (r) => `/stories/${r.slug}`,
    defaults: { active: 1, sort: 0 },
    fields: [
      { name: 'title', label: 'Edit name', type: 'text', help: 'e.g. "Contrast Border Classics"' },
      { name: 'summary', label: 'Short summary (one line)', type: 'text' },
      { name: 'description', label: 'Full description', type: 'textarea', help: 'Blank line = new paragraph.' },
      { name: 'shop_link', label: '"Shop this edit" button link', type: 'text', help: 'Where the button goes, e.g. /shop?c=silk-sarees or /shop?q=kalamkari. Copy it from the address bar after filtering the shop. Leave empty for /shop.' },
      { name: 'video', label: 'Reel video', type: 'file', accept: 'video/*', help: 'Plays on the home page and the edit page. Vertical (reel) videos work best. Keep it under 30 MB.' },
      { name: 'poster', label: 'Cover image', type: 'file', accept: 'image/*', help: 'Shown before the video loads.' },
      { name: 'active', label: 'Visible on website', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number' },
    ],
  },
  gallery: {
    title: 'Gallery', singular: 'Gallery item', table: 'gallery', icon: '🖼️', required: ['file'],
    listSql: 'SELECT * FROM gallery ORDER BY sort, id',
    columns: [['thumb', 'Preview', 'thumb'], ['title', 'Title'], ['media_type', 'Type'], ['tag', 'Tag']],
    publicUrl: () => '/gallery',
    defaults: { active: 1, sort: 0, media_type: 'image' },
    beforeSave: (data) => { if (/\.(mp4|webm|mov)$/i.test(data.file)) data.media_type = 'video'; else data.media_type = 'image'; },
    fields: [
      { name: 'file', label: 'Photo or video', type: 'file', accept: 'image/*,video/*' },
      { name: 'poster', label: 'Video cover image (videos only)', type: 'file', accept: 'image/*' },
      { name: 'title', label: 'Caption', type: 'text' },
      { name: 'tag', label: 'Tag / filter', type: 'text', help: 'e.g. Silks, Prints, Outdoor — used for the gallery filter buttons.' },
      { name: 'active', label: 'Visible on website', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number' },
    ],
  },
  offers: {
    title: 'Offers', singular: 'Offer', table: 'offers', icon: '🏷️', required: ['title'],
    listSql: 'SELECT * FROM offers ORDER BY sort, id',
    columns: [['image', 'Image', 'thumb'], ['title', 'Offer'], ['badge', 'Badge'], ['valid_till', 'Valid till']],
    publicUrl: () => '/offers',
    defaults: { active: 1, sort: 0 },
    fields: [
      { name: 'title', label: 'Offer title', type: 'text' },
      { name: 'description', label: 'Details', type: 'textarea' },
      { name: 'badge', label: 'Badge text', type: 'text', help: 'e.g. "20% OFF", "Festive"' },
      { name: 'image', label: 'Image', type: 'file', accept: 'image/*' },
      { name: 'valid_till', label: 'Valid till (optional)', type: 'date', help: 'Offer hides automatically after this date.' },
      { name: 'active', label: 'Visible on website', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number' },
    ],
  },
  reviews: {
    title: 'Reviews', singular: 'Review', table: 'reviews', icon: '⭐', required: ['name', 'text'],
    listSql: 'SELECT * FROM reviews ORDER BY sort, id',
    columns: [['name', 'Customer'], ['rating', 'Rating'], ['text', 'Review', 'trunc']],
    publicUrl: () => '/#reviews',
    defaults: { active: 1, sort: 0, rating: 5 },
    fields: [
      { name: 'name', label: 'Customer name', type: 'text' },
      { name: 'rating', label: 'Rating (1–5)', type: 'number' },
      { name: 'text', label: 'Review', type: 'textarea' },
      { name: 'active', label: 'Visible on website', type: 'checkbox' },
      { name: 'sort', label: 'Display order', type: 'number' },
    ],
  },
};
