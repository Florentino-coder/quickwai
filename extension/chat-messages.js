// Reads the last messages of the open LINE OA chat, for the AI reply helper.
// Personal data is removed here, in the browser, before any text leaves the page.
//
// Page layout seen on chat.line.biz (Nov 2026):
//   .chatroom > .date-group > .chat               one message block; .chat-reverse = sent by the shop
//     .chat-header span                           admin name (shop blocks only)
//     .chat-main .chat-item                       one bubble: .chat-item-text, .image, .chat-item-sticker
//     .chat-sub span:last-child                   time, for example "11.45 น."
//   .chatsys                                      date rows and system notices, not messages
(function (root) {
  const MAX_MESSAGES = 10;
  const MAX_CHARS = 500;

  const RULES = [
    // Email addresses.
    [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[อีเมล]'],
    // Links can carry IDs and tokens.
    [/https?:\/\/\S+/g, '[ลิงก์]'],
    // Thai phone numbers: 0 and 8 or 9 more digits, with optional spaces or dashes. +66 too.
    [/(?:\+66|0)(?:[\s-]?\d){8,9}(?!\d)/g, '[เบอร์]'],
    // Any other run of 6 or more digits: bank accounts, parcel and ID numbers. Spaces and dashes inside count.
    [/\d(?:[\s-]?\d){5,}/g, '[เลข]'],
    // Thai national ID written with dashes, for example 1-2345-67890-12-3, is caught above.
  ];

  // Removes data that can identify a person. Amounts such as "2,000" or "500 บาท" stay.
  function redact(text) {
    // Zero-width characters and their garbled form ("â€‹" for U+200B) carry no meaning for the AI.
    let out = String(text || '').replace(/[\u200b-\u200f\u2060\ufeff]|\u00e2\u20ac[\u2039\u0152\u017d\u008b-\u008f\u201a-\u201e]|\u00ef\u00bb\u00bf/g, '');
    for (const [pattern, label] of RULES) out = out.replace(pattern, label);
    return out.replace(/[ \t]+/g, ' ').trim().slice(0, MAX_CHARS);
  }

  // Text comes first: a text bubble can hold LINE emoji images.
  function bubbleOf(item) {
    const textBox = item.querySelector('.chat-item-text') || (item.matches('.chat-item-text') ? item : null);
    if (textBox) return { type: 'text', text: redact(textBox.innerText || textBox.textContent) };
    if (item.matches('.chat-item-sticker, .sticker')) return { type: 'sticker', text: '' };
    if (item.matches('.video') || item.querySelector('video')) return { type: 'video', text: '' };
    if (item.matches('.image') || item.querySelector('img')) return { type: 'image', text: '' };
    return { type: 'other', text: '' };
  }

  // Returns up to `limit` messages, oldest first: { from: 'customer' | 'shop', type, text, time }.
  function readMessages(doc, limit = MAX_MESSAGES) {
    const blocks = [...doc.querySelectorAll('.chatroom .chat')].filter((el) => !el.matches('.chatsys'));
    const messages = [];
    for (const block of blocks) {
      const from = block.classList.contains('chat-reverse') ? 'shop' : 'customer';
      const spans = block.querySelectorAll('.chat-sub > span');
      const time = spans.length ? (spans[spans.length - 1].textContent || '').trim().slice(0, 20) : '';
      const items = block.querySelectorAll('.chat-main .chat-item');
      for (const item of items) messages.push({ from, time, ...bubbleOf(item) });
    }
    return messages.slice(-limit);
  }

  const api = { redact, readMessages, MAX_MESSAGES, MAX_CHARS };
  root.QRChatMessages = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
