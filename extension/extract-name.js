// Finds the name staff call the customer by in LINE OA note text.
// A line that starts with a title ("พี่น้ำ") wins; otherwise the word after "ชื่อ".
// "ชื่อ - นามสกุล" is the legal name on the bank account, so it never counts.
(function (root) {
  const NAME = /ชื่อ(?!\s*(?:[-\/]?\s*(?:นาม)?สกุล|บัญชี|ผู้ใช้|ไลน์|ธนาคาร|เฟส|ยูส|line|user|id))(?:\s*เล่น)?\s*[:：=\-]?\s*([^\s,;:：\/|()\[\]{}]{1,30})/i;

  // A note line that starts with "พี่", for example "พี่บราวน์". The title stays part of the name.
  const TITLED = /^[ \t]*(พี่[ \t]?[^\s,;:：\/|()\[\]{}]{1,30})/m;

  // Other titles count only when the short name is the whole line, because these words also start ordinary sentences.
  const TITLED_LINE = /^[ \t]*((?:คุณ|เฮีย|เจ๊)[ \t]?[^\s,;:：\/|()\[\]{}]{1,12})[ \t]*$/m;

  // Zero-width characters (U+200B-U+200F, U+2060, U+FEFF) and their garbled form, for example "â€‹" for U+200B,
  // ride along when a name is copied from another app. They would end up in every reply that uses {ชื่อ}.
  const INVISIBLE = /[\u200b-\u200f\u2060\ufeff]|\u00e2\u20ac[\u2039\u0152\u017d\u008b-\u008f\u201a-\u201e]|\u00ef\u00bb\u00bf/g;

  function extractName(noteText) {
    const text = (noteText || '').replace(INVISIBLE, '');
    const titled = TITLED.exec(text) || TITLED_LINE.exec(text);
    if (titled) return titled[1].replace(/[ \t]/g, '');
    const match = NAME.exec(text);
    return match ? match[1] : '';
  }

  root.QRExtractName = extractName;
  if (typeof module !== 'undefined') module.exports = { extractName, INVISIBLE };
})(typeof globalThis !== 'undefined' ? globalThis : this);
