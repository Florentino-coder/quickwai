// Run: deno test supabase/functions/ai-reply/
// Uses a key pair made here, never the real signing key.
import {
  b64urlEncode,
  cleanResult,
  codeId,
  type Deps,
  ERR,
  handle,
  importPublicKey,
  parseGeminiResponse,
  PUBLIC_KEY_PEM,
  quotaDay,
  thinkingConfigFor,
  validateBody,
  verifyAiCode,
} from './lib.ts';

function eq(actual: unknown, expected: unknown, msg = '') {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
}

const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const DAY = 24 * 3600_000;
const NOW = Date.UTC(2026, 10, 28, 3, 0, 0);

// Same layout as issueAi() in desktop/license.js.
async function issue(prefix: string, data: Record<string, unknown>, key = keys.privateKey) {
  const payload = b64urlEncode(new TextEncoder().encode(JSON.stringify(data)));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, new TextEncoder().encode(payload)));
  return `${prefix}${payload}.${b64urlEncode(sig)}`;
}
const aiCode = (over: Record<string, unknown> = {}) =>
  issue('QA1.', { n: 'ร้านทดสอบ', e: NOW + 30 * DAY, m: 'PC-1', q: 50, ...over });

Deno.test('embedded public key imports', async () => {
  const key = await importPublicKey(PUBLIC_KEY_PEM);
  eq(key.algorithm.name, 'Ed25519');
});

Deno.test('valid QA1 code passes', async () => {
  const r = await verifyAiCode(keys.publicKey, await aiCode(), 'PC-1', NOW);
  eq(r.ok, true);
  if (r.ok) eq([r.name, r.quota], ['ร้านทดสอบ', 50]);
});

Deno.test('code without machine works on any machine, whitespace ignored', async () => {
  const code = await aiCode({ m: '' });
  const r = await verifyAiCode(keys.publicKey, ` ${code.slice(0, 20)}\n${code.slice(20)} `, 'ANY', NOW);
  eq(r.ok, true);
});

Deno.test('QR1 license code is refused', async () => {
  const code = await issue('QR1.', { n: 'x', e: NOW + DAY, m: '' });
  eq(await verifyAiCode(keys.publicKey, code, 'PC-1', NOW), { ok: false, status: 401, error: ERR.oldCode });
});

Deno.test('expired code is 403', async () => {
  const code = await aiCode({ e: NOW - 1 });
  eq(await verifyAiCode(keys.publicKey, code, 'PC-1', NOW), { ok: false, status: 403, error: ERR.expired });
});

Deno.test('wrong machine is 403', async () => {
  eq(await verifyAiCode(keys.publicKey, await aiCode(), 'PC-2', NOW), { ok: false, status: 403, error: ERR.otherMachine });
});

Deno.test('tampered payload, bad signature, other key and junk are 401', async () => {
  const code = await aiCode();
  const [, payload, sig] = code.split('.');
  const forged = b64urlEncode(new TextEncoder().encode(JSON.stringify({ n: 'x', e: NOW + DAY, m: 'PC-1', q: 99999 })));
  const other = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const cases = [
    `QA1.${forged}.${sig}`,
    `QA1.${payload}.${sig.slice(0, -2)}AA`,
    await issue('QA1.', { n: 'x', e: NOW + DAY, m: '', q: 5 }, other.privateKey),
    await aiCode({ q: 0 }),
    'QA1.abc',
    '',
    undefined,
  ];
  for (const c of cases) eq(await verifyAiCode(keys.publicKey, c, 'PC-1', NOW), { ok: false, status: 401, error: ERR.badCode }, String(c));
});

Deno.test('codeId is 16 hex chars and stable', async () => {
  const id = await codeId('QA1.a.b');
  eq(/^[0-9a-f]{16}$/.test(id), true);
  eq(id, await codeId('QA1.a.b'));
});

Deno.test('cleanResult drops unknown and repeated setIds, keeps 3, cuts draft', () => {
  const replies = [1, 2, 3, 4].map((i) => ({ id: `r${i}`, name: `n${i}`, text: 't' }));
  const r = cleanResult(
    { setIds: ['r9', 'r2', 'r2', 'r1', 'r3', 'r4'], draft: 'ก'.repeat(1500), intent: 'ถามราคา', sources: ['ค่าส่ง'], miss: 'yes' },
    replies,
  );
  eq(r.setIds, ['r2', 'r1', 'r3']);
  eq(r.draft.length, 1000);
  eq(r.miss, false);
  eq(cleanResult(null, replies), { setIds: [], draft: '', intent: '', sources: [], miss: false });
});

Deno.test('validateBody', () => {
  const ok = validateBody({
    code: 'x',
    machineId: 'PC-1',
    messages: [{ from: 'customer', type: 'text', text: 'ราคาเท่าไหร่', time: '10:00' }],
    shop: { facts: [{ key: 'ค่าส่ง', value: '50 บาท' }], products: [{ name: 'เสื้อ', aliases: ['tee'], price: '199', note: '' }] },
    replies: [{ id: 7, name: 'ราคา', text: 'x'.repeat(500) }],
  });
  eq(ok.ok, true);
  if (ok.ok) eq([ok.body.replies[0].id, ok.body.replies[0].text.length], ['7', 300]);
  eq(validateBody({ messages: [] }).ok, false);
  eq(validateBody({ messages: Array(11).fill({ from: 'customer', text: 'a' }) }).ok, false);
  eq(validateBody({ messages: [{ from: 'bot', text: 'a' }] }).ok, false);
  eq(validateBody({ messages: [{ from: 'shop', text: 'a' }], replies: Array(201).fill({ id: 'a' }) }).ok, false);
});

Deno.test('thinking config per model generation', () => {
  eq(thinkingConfigFor('gemini-2.5-flash'), { thinkingBudget: 0 });
  eq(thinkingConfigFor('gemini-3.6-flash'), { thinkingLevel: 'minimal' });
  eq(thinkingConfigFor('gemini-3.8-flash'), { thinkingLevel: 'low' });
});

Deno.test('parseGeminiResponse skips thought parts', () => {
  const r = parseGeminiResponse({ candidates: [{ content: { parts: [{ thought: true, text: '{"no":1}' }, { text: '{"draft":"ok"}' }] } }] });
  eq(r, { draft: 'ok' });
});

Deno.test('quota day uses Bangkok time', () => {
  eq(quotaDay(Date.UTC(2026, 10, 28, 18, 0, 0)), '2026-11-29');
});

// ---------- handler ----------

function fakeDeps(over: Partial<Deps> = {}) {
  const logs: unknown[] = [];
  const deps: Deps = {
    publicKey: keys.publicKey,
    now: () => NOW,
    takeQuota: () => Promise.resolve(3),
    ask: () => Promise.resolve({ setIds: ['a', 'zzz'], draft: 'ค่าส่ง 50 บาทค่ะ', intent: 'ถามค่าส่ง', sources: ['ค่าส่ง'], miss: false }),
    log: (row) => {
      logs.push(row);
      return Promise.resolve();
    },
    ...over,
  };
  return { deps, logs };
}
const post = (data: unknown) => new Request('http://x/ai-reply', { method: 'POST', body: JSON.stringify(data) });
const goodBody = async () => ({
  code: await aiCode(),
  machineId: 'PC-1',
  messages: [{ from: 'customer', type: 'text', text: 'ค่าส่งเท่าไหร่คะ', time: '10:00' }],
  shop: { facts: [{ key: 'ค่าส่ง', value: '50 บาท' }], products: [] },
  replies: [{ id: 'a', name: 'ค่าส่ง', text: 'ค่าส่ง 50 บาทค่ะ' }],
});

Deno.test('handler 200 returns cleaned result and remaining, logs labels only', async () => {
  const { deps, logs } = fakeDeps();
  const res = await handle(post(await goodBody()), deps);
  eq(res.status, 200);
  const data = await res.json();
  eq(data, { setIds: ['a'], draft: 'ค่าส่ง 50 บาทค่ะ', intent: 'ถามค่าส่ง', sources: ['ค่าส่ง'], miss: false, remaining: 47 });
  eq(Object.keys(logs[0] as object), ['code_id', 'machine_id', 'intent', 'set_ids', 'miss', 'ms']);
});

Deno.test('handler 401 / 403 / 429 / 400 / 413 / 502', async () => {
  const { deps } = fakeDeps();
  eq((await handle(post({ ...(await goodBody()), code: 'nope' }), deps)).status, 401);
  eq((await handle(post({ ...(await goodBody()), machineId: 'PC-9' }), deps)).status, 403);
  eq((await handle(post({ ...(await goodBody()), messages: [] }), deps)).status, 400);
  eq((await handle(new Request('http://x', { method: 'POST', body: '{bad' }), deps)).status, 400);
  eq((await handle(post({ ...(await goodBody()), pad: 'x'.repeat(110_000) }), deps)).status, 413);
  const full = fakeDeps({ takeQuota: () => Promise.resolve(-1) }).deps;
  const res429 = await handle(post(await goodBody()), full);
  eq([res429.status, (await res429.json()).error], [429, ERR.quota]);
  const broken = fakeDeps({ ask: () => Promise.reject(new Error('down')) }).deps;
  eq((await handle(post(await goodBody()), broken)).status, 502);
  eq((await handle(new Request('http://x', { method: 'OPTIONS' }), deps)).status, 204);
  eq((await handle(new Request('http://x', { method: 'GET' }), deps)).status, 405);
});
