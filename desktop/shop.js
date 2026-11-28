// Shop facts and products: the data the AI reply helper may quote. Numbers in an AI draft must come from here.
// Kept in quickreply.json as db.shop. Plain functions, so they can be tested without Electron.
const crypto = require('crypto');

const LIMITS = { facts: 100, products: 500, key: 60, value: 500, name: 100, aliases: 200, price: 60, note: 300 };

// Topics most shops need. Shown as empty rows the first time, so staff see what to fill in.
const SUGGESTED_FACTS = ['ค่าส่ง', 'วิธีชำระเงิน', 'เวลาตัดรอบส่งของ', 'เวลาทำการ', 'เงื่อนไขคืนสินค้า'];

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Cleans what the window sends: trims text, drops empty rows, keeps known fields only.
// updatedAt changes only for a row whose content changed, so the AI can tell old facts from new ones.
function normalizeShop(input, previous = {}, now = Date.now()) {
  const before = new Map([...(previous.facts || []), ...(previous.products || [])].map((row) => [row.id, row]));
  const stamp = (row, fields) => {
    const old = before.get(row.id);
    const same = old && fields.every((f) => old[f] === row[f]);
    return { ...row, updatedAt: same ? old.updatedAt : now };
  };
  const id = (value) => (typeof value === 'string' && /^[\w-]{1,40}$/.test(value) ? value : crypto.randomUUID());

  const facts = (Array.isArray(input?.facts) ? input.facts : [])
    .map((row) => ({ id: id(row?.id), key: text(row?.key, LIMITS.key), value: text(row?.value, LIMITS.value) }))
    .filter((row) => row.key && row.value)
    .slice(0, LIMITS.facts)
    .map((row) => stamp(row, ['key', 'value']));

  const products = (Array.isArray(input?.products) ? input.products : [])
    .map((row) => ({
      id: id(row?.id),
      name: text(row?.name, LIMITS.name),
      aliases: text(row?.aliases, LIMITS.aliases),
      price: text(row?.price, LIMITS.price),
      note: text(row?.note, LIMITS.note),
    }))
    .filter((row) => row.name)
    .slice(0, LIMITS.products)
    .map((row) => stamp(row, ['name', 'aliases', 'price', 'note']));

  return { facts, products };
}

const isEmptyShop = (shop) => !shop || (!shop.facts?.length && !shop.products?.length);

module.exports = { normalizeShop, isEmptyShop, SUGGESTED_FACTS, LIMITS };
