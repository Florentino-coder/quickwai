// Client for the AI reply helper: a Supabase Edge Function that checks the AI code, applies the daily quota
// and asks Gemini. Chat text reaches this file already stripped of personal data by the extension.
//
// Request:  { code, machineId, messages: [{ from, type, text, time }], shop: { facts, products }, replies: [{ id, name, text }] }
// Response: { setIds: [reply id, up to 3], draft, intent, sources, miss, remaining }   or   { error } with status 4xx/5xx
const { fillName } = require('./ui/shared.js');

// The ai-reply Edge Function in the QuickWai Supabase project. QUICKWAI_AI_URL points a development copy at a test server.
const AI_URL = process.env.QUICKWAI_AI_URL || 'https://pdsyzubibhbcdmaxdrpy.supabase.co/functions/v1/ai-reply';
const TIMEOUT_MS = 8000;
const MAX_REPLIES = 200;
const MAX_REPLY_CHARS = 300;
const MAX_DRAFT_CHARS = 1000;

const enabled = () => !!AI_URL;

// What the AI sees of the shop: replies by id with their first message, facts and products without IDs or dates.
// {ชื่อ} is dropped from reply text: the AI does not need the customer's name.
function buildRequest({ code, machineId, messages, shop, replies }) {
  return {
    code,
    machineId,
    messages: (messages || []).slice(-10),
    shop: {
      facts: (shop?.facts || []).map(({ key, value }) => ({ key, value })),
      // Aliases are typed as one text, "ตัวดอก, เสื้อดอก"; the server takes a list.
      products: (shop?.products || []).map(({ name, aliases, price, note }) => ({
        name,
        aliases: String(aliases || '').split(/[,،、]/).map((a) => a.trim()).filter(Boolean).slice(0, 20),
        price,
        note,
      })),
    },
    replies: (replies || []).slice(0, MAX_REPLIES).map((r) => ({
      id: r.id,
      name: r.name,
      text: fillName(r.sets?.[0]?.text || r.text || '', '').slice(0, MAX_REPLY_CHARS),
    })),
  };
}

// Keeps only reply IDs that exist, at most 3, and a draft of sane length.
function cleanResult(result, replyIds) {
  const known = new Set(replyIds);
  const setIds = [...new Set(Array.isArray(result?.setIds) ? result.setIds : [])].filter((id) => known.has(id)).slice(0, 3);
  return {
    setIds,
    draft: String(result?.draft || '').trim().slice(0, MAX_DRAFT_CHARS),
    intent: String(result?.intent || '').trim().slice(0, 40),
    miss: !!result?.miss,
    remaining: Number.isFinite(result?.remaining) ? result.remaining : null,
  };
}

// Resolves to { ok: true, result } or { ok: false, error } and never throws.
async function askAi(input) {
  if (!enabled()) return { ok: false, error: 'ยังไม่ได้ตั้งค่า server ของ AI' };
  const body = buildRequest(input);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || `AI ตอบไม่ได้ (${res.status})`, status: res.status };
    return { ok: true, result: cleanResult(data, body.replies.map((r) => r.id)) };
  } catch (error) {
    return { ok: false, error: error.name === 'TimeoutError' ? 'AI ตอบช้าเกินไป' : 'ต่อ AI ไม่ได้ ตรวจอินเทอร์เน็ต' };
  }
}

module.exports = { askAi, buildRequest, cleanResult, enabled, AI_URL };
