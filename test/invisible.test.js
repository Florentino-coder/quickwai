const test = require('node:test');
const assert = require('node:assert');
const { extractName } = require('../extension/extract-name.js');
const { cleanText, fillName } = require('../desktop/ui/shared.js');
const { redact } = require('../extension/chat-messages.js');

// U+200B (zero-width space) and its garbled form: its UTF-8 bytes E2 80 8B read as Windows-1252.
const ZWSP = String.fromCharCode(0x200b);
const GARBLED = String.fromCharCode(0xe2, 0x20ac, 0x2039);
const BOM = String.fromCharCode(0xfeff);

test('a name copied with a zero-width space, plain or garbled, comes out clean', () => {
  assert.equal(extractName('พี่ขอจรศักดิ์' + GARBLED), 'พี่ขอจรศักดิ์');
  assert.equal(extractName('พี่ขอจร' + ZWSP + 'ศักดิ์'), 'พี่ขอจรศักดิ์');
  assert.equal(extractName(BOM + 'ชื่อ มายด์' + ZWSP), 'มายด์');
});

test('pasted text never carries zero-width or garbled characters', () => {
  assert.equal(cleanText('ยินดีให้บริการค่ะ ' + GARBLED), 'ยินดีให้บริการค่ะ ');
  assert.equal(cleanText('ก' + ZWSP + 'ข' + BOM), 'กข');
  assert.equal(cleanText(fillName('นะคะ{ชื่อ}', cleanText('พี่ต้น' + GARBLED))), 'นะคะพี่ต้น');
  // Thai, emoji and ordinary punctuation stay.
  const plain = 'สวัสดีค่ะ 💗 JINBAO356 ยินดีให้บริการค่ะ - 7.30น. "ค่ะ"';
  assert.equal(cleanText(plain), plain);
});

test('chat text read for the AI drops them too', () => {
  assert.equal(redact('ค่าส่งเท่าไหร่' + GARBLED), 'ค่าส่งเท่าไหร่');
});
