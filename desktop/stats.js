// Usage log for the stats page. One JSON object per line in events.jsonl inside the data folder.
// It never holds chat text or customer names: only which reply was used, how, and searches that found nothing.
// Each line carries shopId, ts, event and data, so the log can later go to a shared server as it is.
const fs = require('fs');

const KEEP_DAYS = 90;
const DAY_MS = 86400000;
const MAX_QUERY = 50;

// Long digit runs can be phone, account or parcel numbers; they never go in the log.
function cleanQuery(query) {
  return String(query || '').replace(/\d[\d\s-]{5,}\d/g, '#').trim().slice(0, MAX_QUERY);
}

// Local day as YYYY-MM-DD, so a day starts at midnight on this computer, not in UTC.
function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readEvents(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch {}
  }
  return events;
}

function createStats(file, shopId) {
  return {
    log(event, data = {}) {
      const line = JSON.stringify({ shopId, ts: Date.now(), event, data });
      try { fs.appendFileSync(file, line + '\n'); } catch {}
    },
    // Drops events older than KEEP_DAYS. Runs once at start.
    prune(now = Date.now()) {
      const events = readEvents(file);
      const kept = events.filter((e) => now - e.ts < KEEP_DAYS * DAY_MS);
      if (kept.length === events.length) return;
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, kept.map((e) => JSON.stringify(e) + '\n').join(''));
      fs.renameSync(tmp, file);
    },
    read: () => readEvents(file),
  };
}

const countTop = (map, limit) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);

// Sums the events of the last `days` days, today included.
function summarize(events, { days = 7, now = Date.now(), limit = 10 } = {}) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const from = start.getTime();

  const perDay = new Map();
  for (let i = 0; i < days; i++) perDay.set(dayKey(from + i * DAY_MS + DAY_MS / 2), 0);
  const perHour = Array(24).fill(0);
  const replies = new Map();
  const misses = new Map();
  const via = { hotkey: 0, panel: 0 };
  const ai = { suggested: 0, picked: 0, misses: 0 };
  let uses = 0;

  for (const e of events) {
    if (!(e.ts >= from && e.ts <= now)) continue;
    if (e.event === 'reply_used') {
      uses++;
      const day = dayKey(e.ts);
      if (perDay.has(day)) perDay.set(day, perDay.get(day) + 1);
      perHour[new Date(e.ts).getHours()]++;
      replies.set(e.data.replyId, (replies.get(e.data.replyId) || 0) + 1);
      if (e.data.via in via) via[e.data.via]++;
    } else if (e.event === 'ai_suggest') {
      ai.suggested++;
      if (e.data.miss) ai.misses++;
    } else if (e.event === 'ai_pick') {
      ai.picked++;
    } else if (e.event === 'search_miss') {
      const query = cleanQuery(e.data.query).toLowerCase();
      if (query) misses.set(query, (misses.get(query) || 0) + 1);
    }
  }

  return {
    days,
    uses,
    via,
    ai,
    perDay: [...perDay.entries()].map(([day, count]) => ({ day, count })),
    perHour,
    topReplies: countTop(replies, limit).map(([replyId, count]) => ({ replyId, count })),
    misses: countTop(misses, limit).map(([query, count]) => ({ query, count })),
  };
}

module.exports = { createStats, summarize, cleanQuery, dayKey, KEEP_DAYS };
