const test = require('node:test');
const assert = require('node:assert');
const { buildRequest, cleanResult } = require('../desktop/ai.js');

test('buildRequest sends replies by id with their first message, without the name field', () => {
  const body = buildRequest({
    code: 'QA1.x',
    machineId: 'M1',
    messages: Array.from({ length: 14 }, (_, i) => ({ from: 'customer', type: 'text', text: String(i), time: '' })),
    shop: { facts: [{ id: 'f1', key: 'ค่าส่ง', value: '50 บาท', updatedAt: 1 }], products: [{ id: 'p1', name: 'เสื้อ', aliases: '', price: '290', note: '', updatedAt: 1 }] },
    replies: [{ id: 'r1', name: 'ทักทาย', sets: [{ text: 'สวัสดีค่ะคุณ {ชื่อ} ' + 'ก'.repeat(400) }, { text: 'ชุดสอง' }] }],
  });
  assert.equal(body.messages.length, 10);
  assert.equal(body.messages[0].text, '4');
  assert.deepEqual(body.shop.facts, [{ key: 'ค่าส่ง', value: '50 บาท' }]);
  assert.deepEqual(Object.keys(body.shop.products[0]), ['name', 'aliases', 'price', 'note']);
  assert.deepEqual(buildRequest({ shop: { products: [{ name: 'a', aliases: 'ตัวดอก, เสื้อดอก ,' }] } }).shop.products[0].aliases, ['ตัวดอก', 'เสื้อดอก']);
  assert.equal(body.replies[0].id, 'r1');
  assert.ok(!body.replies[0].text.includes('{ชื่อ}'));
  assert.ok(body.replies[0].text.startsWith('สวัสดีค่ะ'));
  assert.equal(body.replies[0].text.length, 300);
});

test('cleanResult drops unknown and repeated reply ids and caps sizes', () => {
  const out = cleanResult({ setIds: ['r1', 'nope', 'r1', 'r2', 'r3', 'r4'], draft: ' ' + 'x'.repeat(1200), intent: 'ถามราคา', miss: 0, remaining: 41 }, ['r1', 'r2', 'r3', 'r4']);
  assert.deepEqual(out.setIds, ['r1', 'r2', 'r3']);
  assert.equal(out.draft.length, 1000);
  assert.equal(out.intent, 'ถามราคา');
  assert.equal(out.miss, false);
  assert.equal(out.remaining, 41);
  assert.deepEqual(cleanResult(null, []), { setIds: [], draft: '', intent: '', miss: false, remaining: null });
});
