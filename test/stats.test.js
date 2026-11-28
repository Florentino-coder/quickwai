const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStats, summarize, cleanQuery, dayKey } = require('../desktop/stats.js');

const DAY_MS = 86400000;
// Noon on 28 Nov 2026, local time.
const NOW = new Date(2026, 10, 28, 12, 0, 0).getTime();
const used = (ts, replyId, via = 'panel') => ({ shopId: 'A', ts, event: 'reply_used', data: { replyId, setId: 's', via } });
const miss = (ts, query) => ({ shopId: 'A', ts, event: 'search_miss', data: { query } });

test('cleanQuery removes long numbers and trims', () => {
  assert.equal(cleanQuery('  เบอร์ 081-234-5678 ครับ '), 'เบอร์ # ครับ');
  assert.equal(cleanQuery('ส่ง 3 วัน'), 'ส่ง 3 วัน');
  assert.equal(cleanQuery('x'.repeat(80)).length, 50);
});

test('summarize counts uses per day, hour, reply and channel', () => {
  const events = [
    used(NOW - 1000, 'r1', 'hotkey'),
    used(NOW - 2000, 'r1'),
    used(NOW - DAY_MS, 'r2'),
    used(NOW - 10 * DAY_MS, 'r3'),
    miss(NOW - 500, 'ผ่อนได้ไหม'),
    miss(NOW - 400, 'ผ่อนได้ไหม'),
    miss(NOW - 300, 'ส่งต่างประเทศ'),
  ];
  const s = summarize(events, { days: 7, now: NOW });
  assert.equal(s.uses, 3);
  assert.deepEqual(s.via, { hotkey: 1, panel: 2 });
  assert.equal(s.perDay.length, 7);
  assert.deepEqual(s.perDay.at(-1), { day: dayKey(NOW), count: 2 });
  assert.equal(s.perDay.at(-2).count, 1);
  assert.equal(s.perHour[11], 2);
  assert.deepEqual(s.topReplies[0], { replyId: 'r1', count: 2 });
  assert.deepEqual(s.misses, [{ query: 'ผ่อนได้ไหม', count: 2 }, { query: 'ส่งต่างประเทศ', count: 1 }]);
});

test('the log appends lines, skips broken ones and prunes old events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-stats-'));
  const file = path.join(dir, 'events.jsonl');
  const stats = createStats(file, 'SHOP1');
  stats.log('reply_used', { replyId: 'r1', via: 'panel' });
  fs.appendFileSync(file, 'not json\n');
  fs.appendFileSync(file, JSON.stringify(used(Date.now() - 100 * DAY_MS, 'old')) + '\n');
  assert.equal(stats.read().length, 2);
  assert.equal(stats.read()[0].shopId, 'SHOP1');
  stats.prune();
  const left = stats.read();
  assert.equal(left.length, 1);
  assert.equal(left[0].data.replyId, 'r1');
});

test('summarize counts AI suggestions, picks and misses', () => {
  const ev = (event, data) => ({ shopId: 'A', ts: NOW - 1000, event, data });
  const s = summarize([ev('ai_suggest', { miss: false }), ev('ai_suggest', { miss: true }), ev('ai_pick', { kind: 'draft' })], { days: 7, now: NOW });
  assert.deepEqual(s.ai, { suggested: 2, picked: 1, misses: 1 });
});
