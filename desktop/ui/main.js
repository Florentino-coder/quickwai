const { searchReplies, hotkeyLabel, NAME_FIELD } = QRShared;
const $ = (id) => document.getElementById(id);
const HOTKEY_HINT = 'ใช้ได้เฉพาะตอนหน้าแชท LINE OA อยู่ด้านหน้า กด Backspace เพื่อลบ';

let replies = [];
let categories = [];
let category = '';
let draft = null;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const fileUrl = (filePath) => 'file:///' + encodeURI(filePath.replace(/\\/g, '/'));

function pill(id, text, tone) {
  $(id).textContent = text;
  $(id).className = 'pill ' + tone;
  $(id).hidden = !text;
}

// Shows the message with {ชื่อ} highlighted.
function textPreview(text) {
  const parts = text.split(NAME_FIELD);
  return parts.flatMap((part, i) => (i < parts.length - 1 ? [part, el('span', { className: 'field', textContent: NAME_FIELD })] : [part]));
}

function renderCategories() {
  const count = (cat) => replies.filter((r) => !cat || r.category === cat).length;
  $('cats').replaceChildren(
    ...['', ...categories].filter((cat) => !cat || count(cat) || cat === category).map((cat) => el('button', {
      className: 'chip' + (cat === category ? ' on' : ''),
      textContent: `${cat || 'ทั้งหมด'} ${count(cat)}`,
      onclick: () => { category = cat; render(); },
    })));
}

function render() {
  renderCategories();
  const found = searchReplies(replies, $('q').value, category);
  if (!found.length) {
    $('list').replaceChildren(el('div', { className: 'empty', textContent: replies.length ? 'ไม่พบ Reply ที่ค้นหา' : 'ยังไม่มี Reply กด "เพิ่ม Reply" เพื่อสร้างอันแรก' }));
    return;
  }
  $('list').replaceChildren(...found.map((reply) => {
    const star = el('button', {
      className: 'star' + (reply.favorite ? ' on' : ''),
      textContent: reply.favorite ? '★' : '☆',
      title: 'รายการโปรด',
      onclick: (event) => { event.stopPropagation(); qr.saveReply({ ...reply, favorite: !reply.favorite }); },
    });
    const body = el('div', { className: 'body' },
      el('div', { className: 'name', textContent: reply.name }),
      el('div', { className: 'text' }, ...(reply.text ? textPreview(reply.text) : ['ไม่มีข้อความ'])));
    if (reply.images.length) {
      body.append(el('div', { className: 'thumbs' }, ...reply.images.map((img) => el('img', { src: fileUrl(img.path), title: img.name }))));
    }
    const imageCount = reply.sets.reduce((sum, set) => sum + set.images.length, 0);
    const meta = [reply.category, reply.sets.length > 1 ? `${reply.sets.length} ชุดข้อความ` : '', imageCount ? `${imageCount} รูป` : '', reply.usageCount ? `ใช้ ${reply.usageCount} ครั้ง` : ''].filter(Boolean).join(' · ');
    body.append(el('div', { className: 'meta', textContent: meta }));
    return el('div', { className: 'card', onclick: () => openEditor(reply) },
      el('kbd', { className: reply.hotkey ? '' : 'none', textContent: reply.hotkey ? hotkeyLabel(reply.hotkey) : 'ไม่มี Hotkey' }), body, star);
  }));
}

function renderStatus(status) {
  const extLabel = status.extConnected ? 'Extension เชื่อมต่อแล้ว' : 'Extension ไม่ได้เชื่อมต่อ';
  pill('extStatus', '● ' + extLabel, status.extConnected ? 'ok' : 'warn');
  pill('guideStatus', '● ' + extLabel, status.extConnected ? 'ok' : 'warn');
  const customer = !status.extConnected ? '' : status.blockedName ? 'ชื่อในโน้ตมีคำไม่สุภาพ ไม่ใส่ชื่อ' : status.name ? `ลูกค้า: ${status.name}` : status.noteFound ? 'ไม่พบชื่อในโน๊ต' : 'ไม่พบแถบโน้ต';
  pill('customer', customer, status.name ? 'info' : 'warn');
  pill('tagNote', status.extConnected && status.tag === 'none' ? 'ยังไม่ใส่แท็ก' : '', 'warn');

  $('panelKey').textContent = status.paused ? 'หยุดชั่วคราว' : hotkeyLabel(status.panelHotkey);

  const notices = [];
  if (status.updateReady) notices.push(`อัปเดต ${status.updateReady} พร้อมแล้ว คลิกที่นี่เพื่อเปิดโปรแกรมใหม่`);
  $('notice').className = status.updateReady ? 'grow clickable' : 'grow';
  $('notice').onclick = status.updateReady ? () => qr.restart() : null;
  if (status.serverError) notices.push(status.serverError);
  if (status.failedHotkeys.length) notices.push(`Hotkey ใช้ไม่ได้: ${status.failedHotkeys.map(hotkeyLabel).join(', ')}`);
  $('notice').textContent = notices.join(' · ');

  $('startWithWindows').checked = status.startWithWindows;
  if (document.activeElement !== $('blockedWords')) $('blockedWords').value = status.blockedWords.join(', ');
  $('startNote').textContent = status.installed ? 'เปิดเองตอนเข้า Windows และอยู่ใน Tray' : 'มีผลเมื่อติดตั้งจากไฟล์ Setup';

  $('aboutMachine').textContent = status.machineId;
  const ai = status.ai || {};
  const until = ai.expiresAt ? new Date(ai.expiresAt).toLocaleDateString('th-TH', { dateStyle: 'medium' }) : '';
  $('aiStatus').textContent = ai.ok
    ? [`ใช้ได้ถึง ${until}`, `วันละ ${ai.quota} ครั้ง`, ai.remaining != null ? `วันนี้เหลือ ${ai.remaining}` : ''].filter(Boolean).join(' · ')
    : ai.reason || 'ยังไม่ได้ใส่โค้ด AI ขอโค้ดจากผู้ดูแล';
  $('aiStatus').className = ai.ok ? '' : 'muted';
  $('aboutVersion').textContent = status.version;
  $('aboutExt').textContent = extLabel.replace('Extension ', '');
  $('aboutStarted').textContent = status.startedAt;
}

// ---- editor --------------------------------------------------------------

const newSet = () => ({ id: crypto.randomUUID(), text: '', images: [] });

function openEditor(reply) {
  draft = reply
    ? { ...reply, sets: reply.sets.map((set) => ({ ...set, images: [...set.images] })) }
    : { name: '', category: category || categories[0], hotkey: '', favorite: false, sets: [newSet()] };
  $('editorTitle').textContent = reply ? 'แก้ไข Reply' : 'เพิ่ม Reply';
  $('name').value = draft.name;
  $('category').replaceChildren(...categories.map((cat) => el('option', { value: cat, textContent: cat })));
  $('category').value = draft.category;
  $('hotkey').value = hotkeyLabel(draft.hotkey);
  $('hotkeyHint').textContent = HOTKEY_HINT;
  $('delete').hidden = !reply;
  renderDraftSets();
  $('editor').showModal();
}

// One box per message set: its text, its images, and buttons to reorder or remove it.
function renderDraftSets() {
  const many = draft.sets.length > 1;
  $('sets').replaceChildren(...draft.sets.map((set, i) => {
    const box = el('textarea', { value: set.text, placeholder: 'สวัสดีครับคุณ {ชื่อ} ...', oninput: () => { set.text = box.value; } });
    const move = (step) => { draft.sets.splice(i + step, 0, draft.sets.splice(i, 1)[0]); renderDraftSets(); };
    const remove = () => {
      if ((set.text.trim() || set.images.length) && !confirm(`ลบชุดที่ ${i + 1} ใช่ไหม`)) return;
      draft.sets.splice(i, 1);
      renderDraftSets();
    };
    const insertName = () => {
      box.setRangeText(NAME_FIELD, box.selectionStart, box.selectionEnd, 'end');
      set.text = box.value;
      box.focus();
    };
    const head = el('div', { className: 'sethead' },
      el('b', { textContent: many ? `ชุดที่ ${i + 1}` : 'ข้อความ' }),
      el('span', { className: 'grow' }),
      el('button', { className: 'link', textContent: 'แทรก {ชื่อ}', onclick: insertName }),
      el('button', { className: 'link', textContent: '↑ ขึ้น', hidden: !many || i === 0, onclick: () => move(-1) }),
      el('button', { className: 'link', textContent: '↓ ลง', hidden: !many || i === draft.sets.length - 1, onclick: () => move(1) }),
      el('button', { className: 'link', textContent: 'ลบชุด', hidden: !many, onclick: remove }));
    const images = el('div', { className: 'thumbs' },
      ...set.images.map((img) => el('div', { className: 'thumb' },
        el('img', { src: fileUrl(img.path), title: img.name }),
        el('button', { textContent: '×', title: 'เอารูปออก', onclick: () => { set.images = set.images.filter((other) => other.id !== img.id); renderDraftSets(); } }))),
      el('button', { textContent: '+ เพิ่มรูป', onclick: async () => { set.images.push(...await qr.addImages()); renderDraftSets(); } }));
    return el('div', { className: 'set' }, head, box, images);
  }));
}

$('addSet').onclick = () => {
  draft.sets.push(newSet());
  renderDraftSets();
  $('sets').lastElementChild.querySelector('textarea').focus();
};

function acceleratorFrom(event) {
  const code = event.code;
  let key = '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-2])$/.test(code)) key = code;
  else if (/^Arrow/.test(code)) key = code.slice(5);
  if (!key) return null;
  const mods = [event.ctrlKey && 'Control', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean);
  return { accelerator: [...mods, key].join('+'), key, mods };
}

$('hotkey').addEventListener('keydown', (event) => {
  if (event.key === 'Tab') return;
  event.preventDefault();
  if (event.key === 'Backspace' || event.key === 'Delete') {
    draft.hotkey = '';
    $('hotkey').value = '';
    return;
  }
  const pressed = acceleratorFrom(event);
  if (!pressed) return;
  const hint = $('hotkeyHint');
  const isFKey = pressed.key.startsWith('F') && pressed.key.length > 1;
  if (pressed.key === 'F12' && !pressed.mods.length) return void (hint.textContent = 'F12 ใช้ไม่ได้ Windows สงวนไว้ เลือกปุ่มอื่น');
  if (!isFKey && !pressed.mods.some((m) => m !== 'Shift')) return void (hint.textContent = 'กดร่วมกับ Ctrl หรือ Alt เช่น Alt + 1');
  hint.textContent = HOTKEY_HINT;
  draft.hotkey = pressed.accelerator;
  $('hotkey').value = hotkeyLabel(pressed.accelerator);
});

$('save').onclick = async () => {
  draft.name = $('name').value.trim();
  draft.category = $('category').value;
  if (!draft.name) return $('name').focus();
  if (draft.hotkey === 'Control+Space') return void ($('hotkeyHint').textContent = 'Ctrl + Space ใช้เปิดค้นหาด่วนอยู่แล้ว เลือกปุ่มอื่น');
  const clash = replies.find((r) => r.id !== draft.id && r.hotkey && r.hotkey === draft.hotkey);
  if (clash && !confirm(`${hotkeyLabel(draft.hotkey)} ใช้อยู่กับ "${clash.name}"\n\nกด OK เพื่อย้าย Hotkey มาที่ Reply นี้`)) return;
  await qr.saveReply(draft);
  $('editor').close();
};

$('delete').onclick = async () => {
  if (!confirm(`ลบ "${draft.name}" ใช่ไหม`)) return;
  await qr.deleteReply(draft.id);
  $('editor').close();
};

$('cancel').onclick = () => $('editor').close();
$('add').onclick = () => openEditor(null);
$('q').oninput = render;

// ---- settings and info ---------------------------------------------------

$('aboutBtn').onclick = () => $('about').showModal();
$('closeAbout').onclick = () => $('about').close();
$('copyMachine').onclick = () => qr.copy($('aboutMachine').textContent);
$('startWithWindows').onchange = (event) => qr.setSettings({ startWithWindows: event.target.checked });
$('blockedWords').onchange = (event) => qr.setSettings({ blockedWords: event.target.value.split(/[,\n]/) });
$('openData').onclick = () => qr.openDataFolder();
$('aiSave').onclick = async () => {
  const result = await qr.setAiCode($('aiCode').value);
  if (result.ok || !$('aiCode').value.trim()) $('aiCode').value = '';
  else alert(result.reason);
};
$('importBtn').onclick = () => qr.importData();
$('quitBtn').onclick = () => qr.quit();

$('exportBtn').onclick = async () => {
  const done = await qr.exportData();
  if (done) alert(`ส่งออก ${done.count} Reply แล้ว\n${done.file}`);
};

$('updateBtn').onclick = async () => {
  $('updateBtn').textContent = 'กำลังตรวจ...';
  const result = await qr.checkUpdate();
  $('updateBtn').textContent = 'ตรวจอัปเดต';
  if (result.status === 'current') alert('ใช้เวอร์ชันล่าสุดอยู่แล้ว');
  if (result.status === 'error') alert(`ตรวจอัปเดตไม่ได้: ${result.message}`);
  if (result.status === 'updated') {
    alert(`โหลดอัปเดต ${result.version} แล้ว โปรแกรมจะเปิดใหม่เอง`);
    qr.restart();
  }
};

// ---- stats -------------------------------------------------------------

let statsDays = 7;

// One bar per value; the tallest bar fills the row height.
function bars(id, rows) {
  const top = Math.max(1, ...rows.map((row) => row.count));
  $(id).replaceChildren(...rows.map((row) => el('div', { className: 'barcol', title: `${row.title}: ${row.count} ครั้ง` },
    el('div', { className: 'barfill', style: `height: ${Math.round((row.count / top) * 100)}%` }),
    el('span', { textContent: row.label }))));
}

function ranks(id, rows, empty, onPick) {
  $(id).replaceChildren(...(rows.length ? rows.map((row) => el('li', {},
    onPick ? el('button', { className: 'link', textContent: row.text, onclick: () => onPick(row.text) }) : el('span', { textContent: row.text }),
    el('span', { className: 'muted', textContent: `${row.count} ครั้ง` }))) : [el('li', { className: 'muted', textContent: empty })]));
}

async function renderStats() {
  $('statsRange').replaceChildren(...[7, 30, 90].map((days) => el('button', {
    className: 'chip' + (days === statsDays ? ' on' : ''),
    textContent: `${days} วัน`,
    onclick: () => { statsDays = days; renderStats(); },
  })));
  const s = await qr.getStats(statsDays);
  $('statsSummary').textContent = s.uses
    ? `ใช้ Reply ${s.uses} ครั้ง · ผ่าน Hotkey ${s.via.hotkey} · ผ่านค้นหาด่วน ${s.via.panel}`
    : 'ยังไม่มีการใช้งานในช่วงนี้';
  if (s.ai.suggested) $('statsSummary').textContent += ` · AI แนะนำ ${s.ai.suggested} ครั้ง ใช้ตาม ${s.ai.picked} (${Math.round((s.ai.picked / s.ai.suggested) * 100)}%) · AI ไม่มีข้อมูลตอบ ${s.ai.misses}`;
  // Thirty or more days: label only some columns, so the labels stay readable.
  const every = s.days > 7 ? Math.ceil(s.days / 10) : 1;
  bars('statsDays', s.perDay.map((row, i) => {
    const [, month, day] = row.day.split('-').map(Number);
    return { count: row.count, title: `${day}/${month}`, label: i % every ? '' : `${day}/${month}` };
  }));
  bars('statsHours', s.perHour.map((count, hour) => ({ count, title: `${hour}:00-${hour}:59`, label: hour % 3 ? '' : String(hour) })));
  ranks('statsTop', s.topReplies.map((row) => ({ text: row.name, count: row.count })), 'ยังไม่มีข้อมูล');
  ranks('statsMiss', s.misses.map((row) => ({ text: row.query, count: row.count })), 'ไม่มี ดีมาก', (query) => {
    $('stats').close();
    openEditor(null);
    $('name').value = query;
  });
}

$('statsBtn').onclick = () => { renderStats(); $('stats').showModal(); };
$('closeStats').onclick = () => $('stats').close();

// ---- extension guide -----------------------------------------------------

const openGuide = () => $('guide').showModal();
$('extStatus').onclick = openGuide;
$('guideBtn').onclick = openGuide;
$('closeGuide').onclick = () => $('guide').close();
// A copy button shows "คัดลอกแล้ว" for a moment, so the user knows the click worked.
function copyButton(id, text) {
  $(id).onclick = () => {
    qr.copy(text());
    $(id).textContent = 'คัดลอกแล้ว ✓';
    setTimeout(() => { $(id).textContent = 'คัดลอก'; }, 1500);
  };
}
copyButton('copyUrl', () => 'chrome://extensions');
copyButton('copyDir', () => $('extDir').textContent);

qr.onData((data) => { replies = data.replies; categories = data.categories; render(); });
qr.onStatus(renderStatus);
qr.init().then((data) => {
  replies = data.replies;
  categories = data.categories;
  $('extDir').textContent = data.extensionDir;
  render();
  renderStatus(data.status);
});
