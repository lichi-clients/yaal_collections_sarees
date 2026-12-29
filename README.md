# Yaal Collections: Boutique Website, Online Store + Admin Panel

Yaal Collections (sarees and kurti sets, Tamil Nadu, sells online and on Instagram @yaal.collections).
Tagline: *Timeless style, uniquely you.*

## Run locally
```bash
npm install
npm start            # http://localhost:3000   admin: http://localhost:3000/admin
```
Default admin login: **admin / yaal@123**. Change it right away in *Admin → Change Password*.
(Or set `ADMIN_USER` / `ADMIN_PASSWORD` env vars **before the first start** to seed different credentials.)

## Design
- Taken from the logo: cream `#f4ead9` / ivory `#fbf6ee`, espresso `#3b2719` (the "Y"), antique gold `#a9824a` /
  `#e3cb98` (used as a metallic gradient) and peacock teal `#1f6461` (from the feather's eye) for prices and sale tags.
- Fonts: Cormorant Garamond (headings, the serif "Y"), Pinyon Script (the "aal" script), Marcellus (spaced capitals,
  like "COLLECTIONS"), Montserrat (body text).
- **Hand-drawn SVG art** (`views/partials/art.ejs`): peacock feather in line art and colour, the leaf sprig, the
  diamond rule, a yaal harp (the ancient Tamil instrument the brand is named after), lotus, saree stack, gift box,
  bag and chat icons.
- **Loading screen:** the logo builds itself: the gold ring draws in, the feather draws and fills with colour,
  the serif "Y" rises, "aal" is written in shimmering gold, COLLECTIONS and the tagline settle in. Once per visit.
- **Between sections:** soft wave dividers with a gold line and a peacock-eye medallion; a temple (gopuram) zari
  border under every page title and above the footer; faint feather patterns on light and dark sections.
- **Home:** light hero with the headline split serif/script, video in an arched frame inside a gold ring (like the
  logo) with a colour feather and a rotating badge; ribbon; trust bar; round collection frames; the Yaal edit;
  our story (with the yaal harp); Yaal Stories (reels + lookbook); leaf-shaped lookbook strip; shop by budget
  (gold coins); new arrivals; how it works; offers; reviews (shown once added); WhatsApp CTA; Instagram circles.
- **Yaal Stories (`/stories`):** 3 reels (floral saree, festive silks, purple kurti set) + 1 cotton lookbook,
  each with "Shop this look".

**Customer accounts and checkout:** sign up with mobile + password, saved bag, saved addresses, checkout with UPI
or Cash on delivery, My Orders with a progress tracker. Order numbers start at YC10001.

**Admin panel (`/admin`):** dashboard, orders (status, payment, courier/tracking, WhatsApp messages, invoice, CSV),
inventory with stock history, products & categories, customers, enquiries, Yaal Stories, Gallery, Offers, Reviews
and Website Content (UPI/COD/shipping, business details, hero, about, social links).

There is no payment gateway. UPI is paid manually to the shop's UPI ID and the admin marks it paid.

## Content notes
- **Products:** the client's Products folder is the same 40-image stock set used for earlier boutiques, so the
  cleaned copies were reused. Names (Mayil Neelam, Kili Pachai, Manjal Mangalagiri…), descriptions, prices
  (₹1,499–₹6,999), categories and featured picks are new for this shop. **Their real stock (from Instagram) is
  silk cotton / cotton sarees and kurti sets**, so they will probably want to replace these: Admin → Shop Products.
- **Logo:** cut out of the Instagram logo post (`public/img/logo-round.png`, `logo-badge.png`, `logo-ink.png`
  transparent, `logo-light.png` for dark backgrounds, `og.jpg`, favicons). A vector logo would be sharper.
- **Photos:** 10 Instagram photos in `public/media/photos/`, plus frames from the reels in `public/media/frames/`.
- **Reels:** `public/media/videos/` holds 540p H.264 copies of the 3 reels (trimmed before the end card) plus
  `hero.mp4` (silent 18-second montage). `./encode.sh <ffmpeg> ../Photos` rebuilds videos, frames and photos.
- **Reviews:** none are seeded; the section stays hidden until real reviews are added in Admin → Reviews.

## Before going live: confirm with the client
- **Name of the owner:** not provided (the story is signed "Yaal Collections").
- **Phone / WhatsApp:** +91 63742 81294 (from the lead sheet). **Email:** none yet.
- **Location:** only "Tamil Nadu" is known, so the contact page shows no map. Add a city or address if they want one.
- **Hours:** placeholder (Mon–Sat 10–8, Sunday WhatsApp only).
- **Products, prices and stock counts** (see above). **UPI ID:** empty, so only COD is offered until set.
- **Shipping / COD:** free shipping across India and COD on. **Delivery/returns text** (48-hour damage claims).

## Deploying (VPS / Render / Railway)
```bash
NODE_ENV=production PORT=3000 SESSION_SECRET=<long-random-string> npm start
```
- Put it behind Nginx/Caddy with HTTPS (secure cookies are on in production).
- Persist `data/` (database) and `public/uploads/` (admin uploads) across deploys.
- `pm2 start server.js --name yaal` keeps it running. Nginx: `client_max_body_size 200m;` for videos.
- **Backups:** copy `data/yaal.db` and `public/uploads/` daily.

## Vercel
Deploys with the Express preset. Env vars: `NODE_ENV=production`, `SESSION_SECRET`, `ADMIN_PASSWORD`.
On Vercel the SQLite DB and uploads live in `/tmp`, which is **not persistent**: orders, accounts, stock and
admin edits are lost when the instance recycles, and uploads are capped at 4.5 MB. Use a host with a persistent
disk (or move to Turso/Postgres + Blob storage) before taking real orders.
