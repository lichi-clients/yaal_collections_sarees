// Editable website content, grouped for the admin "Website Content" screen.
module.exports = [
  { title: 'Online shop', fields: [
    { key: 'upi_id', label: 'UPI ID for payments', help: 'e.g. yaalcollections@okaxis. When filled, customers can choose "UPI" at checkout and see this ID after ordering. Leave empty to hide UPI.' },
    { key: 'upi_name', label: 'UPI account name', help: 'The name customers see in their UPI app.' },
    { key: 'cod_enabled', label: 'Cash on delivery', type: 'select', options: [['1', 'Allowed'], ['0', 'Not allowed']] },
    { key: 'shipping_fee', label: 'Shipping charge per order (₹)', type: 'number', help: '0 = free shipping on every order.' },
    { key: 'free_shipping_above', label: 'Free shipping above (₹)', type: 'number', help: 'Orders at or above this amount ship free. 0 = no threshold.' },
    { key: 'low_stock_alert', label: 'Low-stock warning at', type: 'number', help: 'Products with this many pieces or fewer show as "low stock" in Inventory and "only N left" in the shop.' },
    { key: 'shop_delivery_text', label: 'Delivery information', type: 'textarea', help: 'Shown on every product page.' },
    { key: 'shop_returns_text', label: 'Returns / damage policy', type: 'textarea', help: 'Shown on every product page.' },
  ] },
  { title: 'Business details', fields: [
    { key: 'business_name', label: 'Business name' },
    { key: 'tagline', label: 'Tagline' },
    { key: 'owner_name', label: 'Founder name' },
    { key: 'phone', label: 'Phone number (display)' },
    { key: 'phone2', label: 'Second phone number (optional)' },
    { key: 'whatsapp', label: 'WhatsApp number', help: 'Country code + number, digits only. e.g. 919876543210' },
    { key: 'email', label: 'Email' },
    { key: 'address', label: 'Store address (optional)', type: 'textarea', help: 'Leave empty if you sell online only — the address and map are then hidden.' },
    { key: 'hours', label: 'Opening hours', type: 'textarea', help: 'One line per row.' },
    { key: 'map_query', label: 'Google Maps search text (optional)', help: 'Used for the map on the contact page, e.g. your business name as it appears on Google Maps.' },
  ] },
  { title: 'Home page hero', fields: [
    { key: 'announcement', label: 'Top announcement bar', help: 'Leave empty to hide.' },
    { key: 'hero_title', label: 'Hero headline' },
    { key: 'hero_subtitle', label: 'Hero text', type: 'textarea' },
    { key: 'hero_video', label: 'Hero background video', type: 'video' },
    { key: 'hero_poster', label: 'Hero poster image (shown while video loads)', type: 'image' },
  ] },
  { title: 'About section', fields: [
    { key: 'about_title', label: 'About headline' },
    { key: 'about_text', label: 'About text', type: 'textarea', help: 'Blank line = new paragraph.' },
  ] },
  { title: 'Social links', fields: [
    { key: 'instagram', label: 'Instagram URL' },
    { key: 'facebook', label: 'Facebook URL' },
    { key: 'youtube', label: 'YouTube URL' },
  ] },
];
