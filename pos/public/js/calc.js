// Shared money math: used by the register screen and re-checked by the server,
// so the total a cashier sees is always the total that gets saved.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Calc = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  function r2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function num(n, d) { const v = parseFloat(n); return Number.isFinite(v) ? v : (d || 0); }

  // doc: { lines:[{qty,price,discount_pct,taxable}], discount_pct, discount_amt, shipping, tax_exempt }
  // opts: { tax_rate, tax_shipping }
  function totals(doc, opts) {
    const rate = num(opts.tax_rate);
    let subtotal = 0; let taxableSub = 0;
    for (const l of doc.lines || []) {
      l.ext = r2(num(l.qty) * num(l.price) * (1 - num(l.discount_pct) / 100));
      subtotal = r2(subtotal + l.ext);
      if (l.taxable !== 0 && l.taxable !== false) taxableSub = r2(taxableSub + l.ext);
    }
    let discount = 0;
    if (num(doc.discount_pct)) discount = r2(subtotal * num(doc.discount_pct) / 100);
    else if (num(doc.discount_amt)) discount = r2(num(doc.discount_amt));
    // Keep a receipt discount from going past the subtotal in either direction.
    if (Math.abs(discount) > Math.abs(subtotal)) discount = subtotal;
    const factor = subtotal ? (subtotal - discount) / subtotal : 1;
    const shipping = r2(num(doc.shipping));
    let taxable = r2(taxableSub * factor);
    if (num(opts.tax_shipping) && shipping) taxable = r2(taxable + shipping);
    const tax = doc.tax_exempt ? 0 : r2(taxable * rate / 100);
    const total = r2(subtotal - discount + tax + shipping);
    return { subtotal, discount, taxable: doc.tax_exempt ? 0 : taxable, tax, shipping, total };
  }

  // Price for a price level (1-4); falls back to regular price.
  function priceFor(item, level) {
    const lv = parseInt(level, 10) || 1;
    if (lv > 1) { const p = item['price' + lv]; if (p !== null && p !== undefined && p !== '') return num(p); }
    return num(item.price);
  }

  function money(n) {
    const v = r2(n);
    const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? '-' : '') + '$' + s;
  }

  return { r2, num, totals, priceFor, money };
}));
