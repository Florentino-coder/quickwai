// Shared by the main window, the panel and the main process.
(function (root) {
  const NAME_FIELD = '{ชื่อ}';

  // Thai Kedmanee layout, so a search typed with the wrong layout still matches ("/kd" finds "ฝาก").
  const EN = [..."1234567890-=qwertyuiop[]\\asdfghjkl;'zxcvbnm,./QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>?"];
  const TH = [..."ๅ/-ภถุึคตจขชๆไำพะัีรนยบลฃฟหกดเ้่าสวงผปแอิืทมใฝ๐\"ฎฑธํ๊ณฯญฐ,ฤฆฏโฌ็๋ษศซ.()ฉฮฺ์?ฒฬฦ"];
  const toThaiMap = new Map(EN.map((ch, i) => [ch, TH[i]]));

  function toThaiLayout(text) {
    return [...text].map((ch) => toThaiMap.get(ch) ?? ch).join('');
  }

  function searchReplies(replies, query, category) {
    const q = (query || '').trim();
    const needles = q ? [q.toLowerCase(), toThaiLayout(q).toLowerCase()] : [];
    return replies
      .filter((r) => !category || r.category === category)
      .filter((r) => {
        if (!needles.length) return true;
        const hay = [r.name, r.text, ...(r.sets || []).map((set) => set.text), r.category, r.hotkey].join('\n').toLowerCase();
        return needles.some((n) => hay.includes(n));
      })
      .sort((a, b) =>
        (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) ||
        (b.lastUsedAt || 0) - (a.lastUsedAt || 0) ||
        a.name.localeCompare(b.name, 'th'));
  }

  function needsName(text) {
    return (text || '').includes(NAME_FIELD);
  }

  // Without a name, "คุณ {ชื่อ}" is removed so the sentence still reads well.
  function fillName(text, name) {
    // A name that carries its own title ("พี่บราวน์") replaces "คุณ" instead of following it.
    if (name && /^(พี่|น้อง|คุณ|เฮีย|เจ๊)/.test(name)) return text.replace(/คุณ[ \t]*\{ชื่อ\}/g, name).replaceAll(NAME_FIELD, name);
    if (name) return text.replaceAll(NAME_FIELD, name);
    return text
      .replace(/(คุณ)?[ \t]*\{ชื่อ\}[ \t]*/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .split('\n').map((line) => line.trim()).join('\n');
  }

  // Zero-width characters and their garbled form ("â€‹" for U+200B). Never pasted into a chat.
  const INVISIBLE = /[\u200b-\u200f\u2060\ufeff]|\u00e2\u20ac[\u2039\u0152\u017d\u008b-\u008f\u201a-\u201e]|\u00ef\u00bb\u00bf/g;
  const cleanText = (text) => String(text || '').replace(INVISIBLE, '');

  // Rude words that must never reach a customer as their name. Staff sometimes write what they think of a
  // customer in the note; {ชื่อ} would then paste it into the reply. Shops add their own words in settings.
  // Words that also appear inside ordinary names (for example กาก in กากี) are left out to avoid false alarms.
  const RUDE_WORDS = [
    'ควย', 'เหี้ย', 'เหี้ยม', 'เชี่ย', 'สัส', 'สัด', 'สัตว์', 'เย็ด', 'หี', 'แตด', 'หำ', 'ระยำ', 'จัญไร', 'ชาติหมา',
    'ชิบหาย', 'ฉิบหาย', 'มึง', 'เสือก', 'ส้นตีน', 'ตีน', 'ดอกทอง', 'อีดอก', 'กะหรี่', 'อีตัว', 'แรด', 'ร่าน', 'ตอแหล',
    'สถุน', 'เปรต', 'ไพร่', 'ห่า', 'พ่อง', 'แม่ง', 'ไอ้เวร', 'อีเวร', 'ฟาย', 'ควาย', 'โง่', 'ปัญญาอ่อน', 'บ้า', 'ขี้โกง',
    'โกง', 'หลอกลวง', 'มิจฉาชีพ', 'แบล็คลิสต์', 'blacklist', 'ห้ามคุย', 'ห้ามตอบ',
    'fuck', 'shit', 'bitch', 'dick', 'pussy', 'asshole', 'cunt', 'bastard', 'slut', 'whore', 'idiot', 'stupid',
  ];

  // Lower case, no spaces or marks between letters, no repeated letters: "ค ว ย", "ค.ว.ย" and "ควยยย" all match.
  const squash = (text) => String(text || '').toLowerCase()
    .replace(/[^a-z0-9\u0e00-\u0e7f]/g, '')
    .replace(/(.)\1+/g, '$1');

  // Ordinary words that hold a rude word inside them (บ้าน holds บ้า). They are taken out before the check.
  const SAFE_WORDS = ['บ้าน', 'หีบ', 'ห่าน', 'สัดส่วน', 'โกงกาง', 'ตีนไก่', 'ตีนเป็ด', 'สัตวแพทย์', 'dickens', 'scunthorpe'];

  // The first rude word in the name, or '' when there is none. extra holds the shop's own words.
  function rudeWordIn(name, extra = []) {
    let plain = squash(cleanText(name));
    for (const safe of SAFE_WORDS) plain = plain.split(squash(safe)).join(' ');
    if (!plain) return '';
    return [...RUDE_WORDS, ...extra].find((word) => {
      const w = squash(word);
      return w && plain.includes(w);
    })?.trim() || '';
  }

  function hotkeyLabel(accelerator) {
    return (accelerator || '').replace('Control', 'Ctrl').replace('Super', 'Win').split('+').join(' + ');
  }

  const api = { NAME_FIELD, EN, TH, toThaiLayout, searchReplies, needsName, fillName, hotkeyLabel, cleanText, rudeWordIn, RUDE_WORDS };
  root.QRShared = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
