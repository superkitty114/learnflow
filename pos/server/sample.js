'use strict';
// Optional practice data so staff can try the system before real data is imported.
// It can be wiped later with File > Utilities > "Clear practice data".
module.exports.load = function (db) {
  const dept = (code, name) => db.insert('departments', { code, name });
  const d = {
    tile: dept('TILE', 'Tile'), set: dept('SETTING', 'Setting Materials'), tool: dept('TOOLS', 'Tools & Blades'),
    floor: dept('FLOOR', 'Vinyl & Laminate'), cab: dept('CABINET', 'Cabinets'), door: dept('DOOR', 'Doors & Trim'), svc: dept('SERVICE', 'Services'),
  };
  const v1 = db.insert('vendors', { company: 'Sample Tile Supply Co.', contact: 'Sales Desk', phone: '555-0100', terms: 'Net 30' });
  const v2 = db.insert('vendors', { company: 'Sample Tool Distributors', contact: 'Order Dept', phone: '555-0101', terms: 'Net 30' });
  const v3 = db.insert('vendors', { company: 'Sample Cabinet & Door Mfg.', contact: 'Customer Service', phone: '555-0102', terms: 'COD' });
  let n = 1001;
  const item = (name, dep, ven, cost, price, qty, extra) => db.insert('items', Object.assign({
    item_no: n++, name, department_id: dep, vendor_id: ven, cost, price, price2: Math.round(price * 0.9 * 100) / 100,
    price3: Math.round(price * 0.8 * 100) / 100, qty, reorder_point: Math.max(2, Math.round(qty / 5)), order_up_to: qty, upc: String(400000000000 + n),
  }, extra || {}));
  item('Porcelain Floor Tile 12x24 Gray (sq ft)', d.tile, v1, 1.45, 2.99, 1800, { unit: 'sq ft', size: '12x24' });
  item('Ceramic Wall Tile 3x6 White Subway (sq ft)', d.tile, v1, 0.85, 1.89, 950, { unit: 'sq ft', size: '3x6' });
  item('Marble Mosaic 12x12 Sheet', d.tile, v1, 6.5, 12.99, 140, { unit: 'sheet' });
  item('Polymer-Modified Thinset 50 lb', d.set, v1, 14.25, 24.99, 60, { unit: 'bag' });
  item('Sanded Grout 25 lb - Gray', d.set, v1, 11.0, 19.99, 35, { unit: 'bag', attribute: 'Gray' });
  item('Unsanded Grout 10 lb - White', d.set, v1, 7.0, 13.49, 28, { unit: 'bag', attribute: 'White' });
  item('Cement Backer Board 3x5 1/2"', d.set, v1, 9.75, 15.99, 80, { unit: 'sheet' });
  item('Segmented Diamond Blade 7"', d.tool, v2, 12.0, 29.99, 24, { size: '7"' });
  item('Continuous Rim Diamond Blade 10"', d.tool, v2, 24.0, 54.99, 12, { size: '10"' });
  item('Turbo Diamond Blade 4"', d.tool, v2, 5.5, 14.99, 40, { size: '4"' });
  item('Notched Trowel 1/4 x 3/8', d.tool, v2, 4.25, 9.99, 30);
  item('Rubber Grout Float', d.tool, v2, 3.8, 8.99, 25);
  item('Luxury Vinyl Plank 7x48 Oak (sq ft)', d.floor, v1, 1.6, 3.29, 2400, { unit: 'sq ft' });
  item('Underlayment Foam Roll 100 sq ft', d.floor, v1, 12.0, 24.99, 40, { unit: 'roll' });
  item('Shaker Base Cabinet 30" White', d.cab, v3, 115.0, 229.0, 10, { size: '30"' });
  item('Shaker Wall Cabinet 30x30 White', d.cab, v3, 85.0, 169.0, 12, { size: '30x30' });
  item('Interior Door Jamb 4-9/16" (set)', d.door, v3, 18.0, 39.0, 20, { size: '4-9/16"', notes: 'Standard jamb sizes in stock; other widths custom quote.' });
  item('Interior Door Jamb 6-9/16" (set)', d.door, v3, 22.0, 49.0, 10, { size: '6-9/16"' });
  item('Colonial Casing 2-1/4" x 7ft', d.door, v3, 3.2, 7.49, 150);
  item('Tile Cutting Service (per cut)', d.svc, null, 0, 2.0, 0, { item_type: 'service', upc: null });
  item('Delivery - Local', d.svc, null, 0, 75.0, 0, { item_type: 'service', taxable: 0, upc: null });
  db.setSetting('next_item_no', n);

  const cust = (first, last, extra) => db.insert('customers', Object.assign({ customer_no: db.nextNumber('next_customer_no', 'customers', 'customer_no'), first_name: first, last_name: last }, extra || {}));
  cust('Sample', 'Walk-In', { phone: '555-0110' });
  cust('Sample', 'Contractor', { company: 'Sample Remodeling LLC', phone: '555-0111', price_level: 2, account_enabled: 1, credit_limit: 5000, customer_type: 'Contractor' });
  cust('Sample', 'Homeowner', { phone: '555-0112', email: 'homeowner@example.com' });

  db.insert('notes', { text: 'Welcome! These sticky notes are shared by every register. Click a note to edit it.', color: 'yellow' });
  db.setSetting('pickup_locations', JSON.stringify([
    { name: 'Main Store (counter pickup)', address: '', directions: '' },
    { name: 'Warehouse A', address: '(set address in Preferences)', directions: 'Add turn-by-turn directions in Preferences > Pickup Locations.' },
  ]));
  db.setSetting('has_sample_data', '1');
};
