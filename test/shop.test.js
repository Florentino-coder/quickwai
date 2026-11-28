const test = require('node:test');
const assert = require('node:assert');
const { normalizeShop, isEmptyShop } = require('../desktop/shop.js');

test('normalizeShop trims text, drops empty rows and unknown fields', () => {
  const shop = normalizeShop({
    facts: [{ key: ' ค่าส่ง ', value: ' 50  บาท ' }, { key: 'เวลาทำการ', value: '' }, { key: '', value: 'x' }],
    products: [{ name: 'เสื้อ', price: '290', extra: 'drop me' }, { name: '  ' }],
  }, {}, 1000);
  assert.equal(shop.facts.length, 1);
  assert.equal(shop.facts[0].key, 'ค่าส่ง');
  assert.equal(shop.facts[0].value, '50 บาท');
  assert.equal(shop.facts[0].updatedAt, 1000);
  assert.equal(shop.products.length, 1);
  assert.deepEqual(Object.keys(shop.products[0]).sort(), ['aliases', 'id', 'name', 'note', 'price', 'updatedAt']);
});

test('normalizeShop keeps updatedAt for rows that did not change', () => {
  const first = normalizeShop({ facts: [{ key: 'ค่าส่ง', value: '50 บาท' }, { key: 'จ่าย', value: 'โอน' }] }, {}, 1000);
  const [a, b] = first.facts;
  const second = normalizeShop({ facts: [{ ...a }, { ...b, value: 'โอน หรือ พร้อมเพย์' }] }, first, 2000);
  assert.equal(second.facts[0].updatedAt, 1000);
  assert.equal(second.facts[1].updatedAt, 2000);
  assert.equal(second.facts[0].id, a.id);
});

test('normalizeShop handles missing or bad input', () => {
  assert.deepEqual(normalizeShop(undefined), { facts: [], products: [] });
  assert.deepEqual(normalizeShop({ facts: 'x', products: null }), { facts: [], products: [] });
  assert.equal(isEmptyShop({ facts: [], products: [] }), true);
  assert.equal(isEmptyShop(normalizeShop({ products: [{ name: 'a' }] })), false);
  assert.match(normalizeShop({ facts: [{ id: '../evil', key: 'a', value: 'b' }] }).facts[0].id, /^[0-9a-f-]{36}$/);
});
