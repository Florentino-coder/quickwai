const test = require('node:test');
const assert = require('node:assert');
const { redact, readMessages } = require('../extension/chat-messages.js');

test('redact removes phone, account, parcel and ID numbers', () => {
  assert.equal(redact('โทร 081-234-5678 นะคะ'), 'โทร [เบอร์] นะคะ');
  assert.equal(redact('0812345678'), '[เบอร์]');
  assert.equal(redact('+66 81 234 5678'), '[เบอร์]');
  assert.equal(redact('บัญชี 123-4-56789-0'), 'บัญชี [เลข]');
  assert.equal(redact('เลขพัสดุ TH12345678901'), 'เลขพัสดุ TH[เลข]');
  assert.equal(redact('ID 1-2345-67890-12-3'), 'ID [เลข]');
});

test('redact removes emails and links but keeps amounts', () => {
  assert.equal(redact('mail a.b@x.co'), 'mail [อีเมล]');
  assert.equal(redact('ดูที่ https://x.com/a?t=1 ค่ะ'), 'ดูที่ [ลิงก์] ค่ะ');
  assert.equal(redact('โอน 2,000 บาท'), 'โอน 2,000 บาท');
  assert.equal(redact('ส่ง 3 วัน 500 บาท'), 'ส่ง 3 วัน 500 บาท');
  assert.equal(redact('x'.repeat(900)).length, 500);
});

// A small stand-in for the page, shaped like chat.line.biz: only what readMessages touches.
function node(classes, { text = '', children = [], tag = 'div' } = {}) {
  const el = {
    tag, text, children, parent: null,
    classList: { contains: (c) => classes.includes(c) },
    get innerText() { return text || children.map((c) => c.innerText).join(''); },
    get textContent() { return this.innerText; },
    matches(selector) { return selector.split(',').some((s) => matchOne(el, s.trim())); },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    querySelectorAll(selector) { return all(el).filter((d) => d !== el && d.matchesPath(selector)); },
    matchesPath(selector) {
      return selector.split(',').some((s) => {
        const parts = s.trim().split(/\s*>\s*|\s+/);
        if (!matchOne(this, parts[parts.length - 1])) return false;
        let p = this.parent;
        for (let i = parts.length - 2; i >= 0; i--) {
          while (p && !matchOne(p, parts[i])) p = p.parent;
          if (!p) return false;
          p = p.parent;
        }
        return true;
      });
    },
  };
  for (const c of children) c.parent = el;
  function matchOne(n, simple) {
    const [tagPart, ...cls] = simple.split('.');
    if (tagPart && tagPart !== n.tag) return false;
    return cls.every((c) => n.classList.contains(c));
  }
  return el;
}
const all = (el) => [el, ...el.children.flatMap(all)];

function block(from, bubbles, time) {
  return node(['chat', ...(from === 'shop' ? ['chat-reverse'] : [])], { children: [
    node(['chat-content'], { children: [
      node(['chat-body'], { children: [
        node(['chat-main'], { children: bubbles }),
        node(['chat-sub'], { children: [node([], { tag: 'span', text: time })] }),
      ] }),
    ] }),
  ] });
}
const textBubble = (text) => node(['chat-item'], { children: [node(['chat-item-text'], { children: [node([], { tag: 'span', text })] })] });

test('readMessages tells customer from shop and removes personal data', () => {
  const room = node(['chatroom'], { children: [node(['date-group'], { children: [
    node(['chat', 'chatsys'], { text: 'วันนี้' }),
    block('customer', [textBubble('โอนแล้วค่ะ เบอร์ 0812345678')], '11.45 น.'),
    block('customer', [node(['chat-item', 'image'], { children: [node([], { tag: 'img' })] })], '11.45 น.'),
    block('shop', [textBubble('ตรวจสอบให้สักครู่นะคะ')], '11.46 น.'),
  ] })] });
  const doc = { querySelectorAll: (s) => room.querySelectorAll(s) };
  assert.deepEqual(readMessages(doc), [
    { from: 'customer', time: '11.45 น.', type: 'text', text: 'โอนแล้วค่ะ เบอร์ [เบอร์]' },
    { from: 'customer', time: '11.45 น.', type: 'image', text: '' },
    { from: 'shop', time: '11.46 น.', type: 'text', text: 'ตรวจสอบให้สักครู่นะคะ' },
  ]);
  assert.equal(readMessages(doc, 2).length, 2);
});
