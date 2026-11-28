// Owner-only tool. Paste into Chrome's console (F12) on a LINE OA chat page (chat.line.biz) with a customer chat open.
// It reports how the page lays out chat messages so the extension can learn to read them.
// It never reports message text: every letter and digit becomes "x" or "9", so the result is safe to share.
// The result is copied to the clipboard.
(() => {
  const mask = (s) => (s || '').trim().replace(/\d/g, '9').replace(/[^\s9]/g, 'x').slice(0, 60);
  const KEEP_VALUE = /^(role|data-testid|data-type|data-direction|data-message-type|data-sender|aria-label)$/;
  const sig = (el) => el.tagName.toLowerCase()
    + [...el.classList].slice(0, 5).map((c) => '.' + c).join('')
    + [...el.attributes].filter((a) => a.name.startsWith('data-') || a.name === 'role' || a.name.startsWith('aria-'))
      .map((a) => `[${a.name}${KEEP_VALUE.test(a.name) && a.name !== 'aria-label' ? '=' + a.value.slice(0, 30) : ''}]`).join('');

  // Words that page builders use for chat parts, counted across the page.
  const words = {};
  for (const el of document.querySelectorAll('[class]')) {
    for (const c of el.classList) {
      if (/message|msg|chat|bubble|balloon|talk|item|sender|me|mine|own|left|right|incoming|outgoing|reverse|time/i.test(c)) words[c] = (words[c] || 0) + 1;
    }
  }

  // The message list: a tall box with many children that hold text.
  let best = null;
  for (const el of document.querySelectorAll('div,ul,ol,section,main')) {
    const kids = [...el.children];
    if (kids.length < 4) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 250 || r.height < 150) continue;
    const texty = kids.filter((k) => (k.innerText || '').trim()).length;
    const score = texty + kids.length / 10;
    if (!best || score > best.score) best = { el, score };
  }
  if (!best) return console.log('ไม่พบรายการข้อความ เปิดแชทลูกค้าก่อน');

  const box = best.el.getBoundingClientRect();
  const chain = [];
  for (let n = best.el, i = 0; n && n !== document.body && i < 6; n = n.parentElement, i++) chain.push(sig(n));

  const items = [...best.el.children].slice(-15).map((kid) => {
    const r = kid.getBoundingClientRect();
    const leaves = [...kid.querySelectorAll('*')].filter((e) => !e.children.length && (e.textContent || '').trim()).slice(0, 6);
    const imgs = kid.querySelectorAll('img').length;
    return {
      sig: sig(kid),
      left: Math.round(r.left - box.left),
      right: Math.round(box.right - r.right),
      width: Math.round(r.width),
      imgs,
      parts: leaves.map((leaf) => {
        const lr = leaf.getBoundingClientRect();
        return { sig: sig(leaf), left: Math.round(lr.left - box.left), right: Math.round(box.right - lr.right), text: mask(leaf.textContent) };
      }),
    };
  });

  const result = JSON.stringify({ url: location.pathname.replace(/[^/]{12,}/g, 'ID'), list: chain, listSize: [Math.round(box.width), Math.round(box.height)], words, items }, null, 1);
  copy(result);
  console.log('คัดลอกผลแล้ว วางในแชทกับ Claude ได้เลย (' + result.length + ' ตัวอักษร)');
})();
