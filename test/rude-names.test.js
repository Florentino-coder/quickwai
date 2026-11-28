const test = require('node:test');
const assert = require('node:assert');
const { rudeWordIn, fillName } = require('../desktop/ui/shared.js');

test('a name with a rude word is caught, also with spaces, dots or repeated letters', () => {
  assert.equal(rudeWordIn('ไอ้เหี้ย'), 'เหี้ย');
  assert.equal(rudeWordIn('พี่ ค ว ย'), 'ควย');
  assert.equal(rudeWordIn('ค.ว.ย'), 'ควย');
  assert.equal(rudeWordIn('สัสสสส'), 'สัส');
  assert.equal(rudeWordIn('Fuck you'), 'fuck');
  assert.equal(rudeWordIn('พี่ขี้โกง'), 'ขี้โกง');
});

test('ordinary names pass, even when they hold a rude word inside', () => {
  for (const name of ['พี่ต้น', 'พี่บราวน์', 'คุณมายด์', 'กากี', 'น้องหีบ', 'พี่บ้านนา', 'เฮียห่าน', '']) {
    assert.equal(rudeWordIn(name), '', name);
  }
});

test('the shop can add its own words', () => {
  assert.equal(rudeWordIn('พี่ขี้เหนียว'), '');
  assert.equal(rudeWordIn('พี่ขี้เหนียว', ['ขี้เหนียว']), 'ขี้เหนียว');
  assert.equal(rudeWordIn('พี่ขี้ เหนียว', [' ขี้เหนียว ']), 'ขี้เหนียว');
});

test('a blocked name leaves the reply as if the note had no name', () => {
  assert.equal(fillName('สวัสดีค่ะคุณ {ชื่อ} ยินดีให้บริการค่ะ', ''), 'สวัสดีค่ะ ยินดีให้บริการค่ะ');
});
