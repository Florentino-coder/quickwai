const { app, BrowserWindow, Tray, Menu, Notification, globalShortcut, clipboard, nativeImage, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, execFileSync } = require('child_process');
const { checkForUpdate } = require('./updater.js');
const { verifyAi } = require('./license.js');
const { askAi, enabled: aiEnabled } = require('./ai.js');
const { createChannel } = require('./channel.js');
const { fillName, cleanText, rudeWordIn } = require('./ui/shared.js');
const { createStats, summarize, cleanQuery } = require('./stats.js');
const { normalizeShop, isEmptyShop, SUGGESTED_FACTS } = require('./shop.js');

// QUICKWAI_PORT lets a development copy run next to the installed app.
const PORT = Number(process.env.QUICKWAI_PORT) || 38457;
const PANEL_HOTKEY = 'Control+Space';
const EXTENSION_SOURCE = path.join(__dirname, '..', 'extension');
const ASSETS = path.join(__dirname, 'assets');
const ICON = path.join(ASSETS, 'icon.png');
const VERSION = process.env.QR_VERSION || '0.0.0';
const UPDATE_CHECK_MS = 24 * 3600000;
const STARTUP_CHECK_MS = 10000;
const STALE_MS = 4000;
const PASTE_GAP_MS = 450;
const FOCUS_WAIT_MS = 300;
const WINDOW_TITLE = 'QuickWai - Florentino356';
// Windows starts the app with this flag at sign-in; the app then stays in the tray.
const START_HIDDEN = process.argv.includes('--hidden');

let mainWindow = null;
let updateReady = '';
let panel = null;
let tray = null;
let quitting = false;
let paused = false;
let serverError = '';
let panelTarget = '0';
let lastStatus = '';
let registeredHotkeys = [];
let failedHotkeys = [];
const startedAt = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- storage -------------------------------------------------------------

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'quickreply.json');
const imageDir = () => path.join(dataDir(), 'images');
// Chrome loads the extension from this folder. It keeps one path across app updates.
const extensionDir = () => path.join(dataDir(), 'extension');

function extensionVersion(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version; } catch { return ''; }
}

// Copies the extension that came with this app version into the folder Chrome loads from.
// The running extension then sees the new version number and reloads itself.
function syncExtension() {
  if (extensionVersion(EXTENSION_SOURCE) === extensionVersion(extensionDir())) return;
  // Start clean: a leftover subfolder makes users pick the wrong folder in Chrome's folder dialog.
  fs.rmSync(extensionDir(), { recursive: true, force: true });
  fs.cpSync(EXTENSION_SOURCE, extensionDir(), { recursive: true });
}

const SEED = {
  categories: ['ทั่วไป', 'ฝาก', 'ถอน', 'เกม', 'โปรโมชัน', 'บัญชี', 'อื่น ๆ'],
  replies: [
    { name: 'วิธีฝากเงิน', category: 'ฝาก', hotkey: 'Alt+1', favorite: true, text: 'สวัสดีครับคุณ {ชื่อ} ฝากเงินได้ตามขั้นตอนด้านล่างครับ' },
    { name: 'ขอหลักฐานการโอน', category: 'ฝาก', hotkey: 'Alt+2', favorite: false, text: 'คุณ {ชื่อ} รบกวนส่งสลิปการโอนเงินให้หน่อยครับ' },
    { name: 'วิธีเข้าเล่นเกม', category: 'เกม', hotkey: 'Alt+3', favorite: false, text: 'เข้าเล่นเกมได้ตามขั้นตอนด้านล่างครับ' },
  ].map((r) => ({ id: crypto.randomUUID(), images: [], lastUsedAt: 0, usageCount: 0, ...r })),
};

let db = null;
let stats = null;

// Every reply holds one or more message sets. text and images mirror the first set for older readers.
function normalizeReply(reply) {
  if (!Array.isArray(reply.sets) || !reply.sets.length) reply.sets = [{ id: crypto.randomUUID(), text: reply.text || '', images: reply.images || [] }];
  reply.text = reply.sets[0].text;
  reply.images = reply.sets[0].images;
  return reply;
}

function loadDb() {
  fs.mkdirSync(imageDir(), { recursive: true });
  try {
    db = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
  } catch {
    db = SEED;
    saveDb();
  }
  db.settings = { startWithWindows: true, ...db.settings };
  db.shop = normalizeShop(db.shop, db.shop);
  db.replies.forEach(normalizeReply);
}

function applyLoginItem() {
  // Only an installed copy registers itself; a development run would register electron.exe.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: db.settings.startWithWindows, args: ['--hidden'] });
}

function saveDb() {
  const tmp = dataFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, dataFile());
}

const imagePath = (image) => path.join(imageDir(), image.file);

function repliesForUi() {
  const withPath = (img) => ({ ...img, path: imagePath(img) });
  return db.replies.map((r) => {
    const sets = r.sets.map((set) => ({ ...set, images: set.images.map(withPath) }));
    return { ...r, sets, images: sets[0].images };
  });
}

// ---- machine ID ----------------------------------------------------------

// A short ID for this computer, shown in settings and used as the shop ID in the usage log.
function machineId() {
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true });
    const guid = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(out)[1];
    return crypto.createHash('sha256').update(guid).digest('hex').slice(0, 8).toUpperCase();
  } catch {
    return 'UNKNOWN';
  }
}

const MACHINE_ID = machineId();

// ---- AI code ---------------------------------------------------------------

// The public key checks AI codes here; the AI server checks them again with the same key.
const PUBLIC_KEY = fs.readFileSync(path.join(__dirname, 'license-public.pem'), 'utf8');
// Answers left today, as the AI server last reported them. Unknown until the first AI answer.
let aiRemaining = null;

function aiState() {
  if (!db.settings.aiCode) return { ok: false, reason: '' };
  const result = verifyAi(PUBLIC_KEY, db.settings.aiCode, MACHINE_ID);
  return { ok: result.ok, reason: result.reason || '', name: result.name, expiresAt: result.expiresAt, quota: result.quota, remaining: aiRemaining };
}

// ---- updates -------------------------------------------------------------

const fetchUpdate = () => checkForUpdate({
  currentVersion: VERSION,
  publicKey: fs.readFileSync(path.join(__dirname, 'license-public.pem'), 'utf8'),
  updatesDir: path.join(dataDir(), 'updates'),
});

async function runUpdateCheck() {
  if (updateReady) return { status: 'updated', version: updateReady };
  const result = await fetchUpdate();
  if (result.status === 'updated') {
    updateReady = result.version;
    new Notification({ title: 'QuickWai', body: `อัปเดต ${result.version} พร้อมแล้ว ปิดแล้วเปิดโปรแกรมใหม่เพื่อใช้` }).show();
    refresh();
  }
  return result;
}

// Every start checks for an update before the app opens. A found update is installed and the app
// starts again on it. No internet, an error or a slow answer never blocks the start: after
// STARTUP_CHECK_MS the app opens on the current version, and the regular check tries again later.
// A start at Windows sign-in (--hidden) checks too, without the window.
async function startupUpdateCheck() {
  let splash = null;
  const say = (msg) => splash && !splash.isDestroyed() && splash.loadFile(path.join(__dirname, 'ui', 'splash.html'), { query: { msg } });
  if (!START_HIDDEN) {
    splash = new BrowserWindow({ width: 380, height: 130, frame: false, resizable: false, center: true, title: WINDOW_TITLE, icon: ICON, webPreferences: { contextIsolation: true, nodeIntegration: false } });
    splash.removeMenu();
    say(`กำลังตรวจสอบอัปเดต (เวอร์ชัน ${VERSION})`);
  }
  const timeout = sleep(STARTUP_CHECK_MS).then(() => ({ status: 'timeout' }));
  const result = await Promise.race([fetchUpdate(), timeout]);
  if (result.status === 'updated') {
    say(`ติดตั้งอัปเดต ${result.version} แล้ว กำลังเปิดโปรแกรมใหม่`);
    await sleep(800);
    app.relaunch({ args: process.argv.slice(1) });
    app.exit(0);
    return true;
  }
  if (splash) splash.destroy();
  return false;
}

// ---- export / import -----------------------------------------------------

async function exportData() {
  const stamp = new Date().toISOString().slice(0, 10);
  const result = await dialog.showSaveDialog(mainWindow, { defaultPath: `quickreply-${stamp}.qrpack`, filters: [{ name: 'QuickWai', extensions: ['qrpack'] }] });
  if (result.canceled) return null;
  const withData = (img) => ({ ...img, data: fs.readFileSync(imagePath(img)).toString('base64') });
  const pack = {
    format: 'quickreply-pack',
    version: 1,
    categories: db.categories,
    shop: db.shop,
    replies: db.replies.map((r) => ({
      ...r,
      lastUsedAt: 0,
      usageCount: 0,
      images: r.images.map(withData),
      sets: r.sets.map((set) => ({ ...set, images: set.images.map(withData) })),
    })),
  };
  fs.writeFileSync(result.filePath, JSON.stringify(pack));
  return { count: pack.replies.length, file: result.filePath };
}

async function importData() {
  const picked = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: [{ name: 'QuickWai', extensions: ['qrpack'] }] });
  if (picked.canceled) return null;
  let pack;
  try {
    pack = JSON.parse(fs.readFileSync(picked.filePaths[0], 'utf8'));
    if (pack.format !== 'quickreply-pack' || !Array.isArray(pack.replies)) throw new Error('format');
  } catch {
    dialog.showMessageBox(mainWindow, { type: 'error', message: 'ไฟล์นี้ไม่ใช่ไฟล์ QuickWai หรือไฟล์เสีย' });
    return null;
  }
  const choice = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    message: `นำเข้า ${pack.replies.length} Reply`,
    detail: 'รวม: เพิ่มเข้าไป Reply เดิมที่ตรงกันถูกอัปเดต\nแทนที่ทั้งหมด: ลบ Reply เดิมทุกอันก่อน',
    buttons: ['รวม', 'แทนที่ทั้งหมด', 'ยกเลิก'],
    cancelId: 2,
  });
  if (choice.response === 2) return null;
  if (choice.response === 1) db.replies = [];

  const readImages = (list) => (list || []).map((img) => {
    const file = path.basename(String(img.file));
    fs.writeFileSync(path.join(imageDir(), file), Buffer.from(img.data, 'base64'));
    return { id: String(img.id), file, name: String(img.name) };
  });
  for (const incoming of pack.replies) {
    // Packs from before message sets carry one text and one image list.
    const sets = Array.isArray(incoming.sets) && incoming.sets.length
      ? incoming.sets.map((set) => ({ id: String(set.id), text: String(set.text || ''), images: readImages(set.images) }))
      : [{ id: crypto.randomUUID(), text: String(incoming.text || ''), images: readImages(incoming.images) }];
    const reply = normalizeReply({
      id: String(incoming.id),
      name: String(incoming.name),
      category: String(incoming.category),
      hotkey: String(incoming.hotkey || ''),
      favorite: !!incoming.favorite,
      sets,
      lastUsedAt: 0,
      usageCount: 0,
    });
    if (reply.hotkey) for (const other of db.replies) if (other.id !== reply.id && other.hotkey === reply.hotkey) other.hotkey = '';
    const index = db.replies.findIndex((r) => r.id === reply.id);
    if (index >= 0) db.replies[index] = { ...reply, lastUsedAt: db.replies[index].lastUsedAt, usageCount: db.replies[index].usageCount };
    else db.replies.push(reply);
  }
  for (const category of pack.categories || []) if (!db.categories.includes(category)) db.categories.push(String(category));
  // Shop data in the pack replaces this shop's data only when the user says so.
  if (!isEmptyShop(pack.shop)) {
    const incoming = normalizeShop(pack.shop);
    const keep = isEmptyShop(db.shop) ? { response: 0 } : await dialog.showMessageBox(mainWindow, {
      type: 'question',
      message: `ไฟล์นี้มีข้อมูลร้าน ${incoming.facts.length} หัวข้อ และสินค้า ${incoming.products.length} รายการ`,
      detail: 'ใช้ข้อมูลร้านจากไฟล์แทนของเดิมไหม',
      buttons: ['ใช้ของในไฟล์', 'เก็บของเดิม'],
      cancelId: 1,
    });
    if (keep.response === 0) db.shop = incoming;
  }
  saveDb();
  sendData();
  refresh();
  return { count: pack.replies.length };
}

// ---- extension link ------------------------------------------------------

const tabs = new Map();
const channel = createChannel();
let activeTab = null;

// Asks the extension to put the text cursor in the chat box, so a paste lands there without a click first.
// Resolves after FOCUS_WAIT_MS at the latest; the paste then goes ahead as before.
function focusChat() {
  const key = tabs.has(activeTab) ? activeTab : [...tabs.entries()].sort((a, b) => b[1].at - a[1].at)[0]?.[0];
  const tabId = Number(String(key || '').split(':')[1]);
  if (!status().extConnected || !tabId) return Promise.resolve(false);
  return channel.send({ type: 'focusInput', tabId }, FOCUS_WAIT_MS);
}

const READ_CHAT_MS = 1500;

// Asks the extension for the last messages of the open chat, with personal data already removed.
// Resolves to [{ from: 'customer' | 'shop', type, text, time }], or null when the extension does not answer.
// Used by the AI reply helper.
async function readChat() {
  const key = tabs.has(activeTab) ? activeTab : [...tabs.entries()].sort((a, b) => b[1].at - a[1].at)[0]?.[0];
  const tabId = Number(String(key || '').split(':')[1]);
  if (!status().extConnected || !tabId) return null;
  const reply = await channel.send({ type: 'readChat', tabId }, READ_CHAT_MS);
  return Array.isArray(reply?.messages) ? reply.messages : null;
}

function onExtensionState(state) {
  const key = `${state.incognito ? 'i' : 'n'}:${state.tabId}`;
  tabs.set(key, { name: String(state.name || '').slice(0, 60), noteFound: !!state.noteFound, tag: ['set', 'none'].includes(state.tag) ? state.tag : 'unknown', focused: !!state.focused, at: Date.now() });
  if (state.focused) activeTab = key;
  refresh();
}

function status() {
  const now = Date.now();
  for (const [key, tab] of tabs) if (now - tab.at > STALE_MS) tabs.delete(key);
  const current = tabs.get(activeTab) || [...tabs.values()].sort((a, b) => b.at - a.at)[0];
  // A name with a rude word is never pasted; the reply goes out without a name, as when the note has none.
  const noteName = current ? current.name : '';
  const rudeWord = rudeWordIn(noteName, db.settings.blockedWords || []);
  return {
    extConnected: tabs.size > 0,
    name: rudeWord ? '' : noteName,
    blockedName: rudeWord ? noteName : '',
    noteFound: current ? current.noteFound : false,
    tag: current ? current.tag : 'unknown',
    chatFocused: [...tabs.values()].some((tab) => tab.focused),
    paused,
    serverError,
    failedHotkeys,
    panelHotkey: PANEL_HOTKEY,
    startedAt,
    machineId: MACHINE_ID,
    ai: aiState(),
    startWithWindows: db.settings.startWithWindows,
    blockedWords: db.settings.blockedWords || [],
    installed: app.isPackaged,
    version: VERSION,
    updateReady,
  };
}

function startServer() {
  const server = http.createServer((req, res) => {
    const fromExtension = req.headers['x-quickreply'] === '1' && String(req.headers.origin || '').startsWith('chrome-extension://');
    if (req.method !== 'POST' || !['/state', '/wait', '/ack'].includes(req.url) || !fromExtension) {
      res.writeHead(403).end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      // An answer to readChat carries up to 10 messages of 500 characters.
      if (body.length > 40000) req.destroy();
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body || '{}');
        const json = (payload) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
        // /wait stays open until the app has a command for the extension.
        if (req.url === '/wait') return void res.on('close', channel.wait(json));
        if (req.url === '/ack') {
          channel.ack(data.n, data.ok, data.data);
          return void json({});
        }
        onExtensionState(data);
        json({ extensionVersion: extensionVersion(extensionDir()) });
      } catch {
        res.writeHead(400).end();
      }
    });
  });
  server.on('error', (err) => {
    serverError = err.code === 'EADDRINUSE' ? `พอร์ต ${PORT} ถูกใช้อยู่` : err.message;
    refresh();
  });
  server.listen(PORT, '127.0.0.1');
}

// ---- keyboard helper (foreground window + Ctrl+V) ------------------------

let helper = null;
const helperQueue = [];

function startHelper() {
  helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'helper.ps1')], { windowsHide: true });
  readline.createInterface({ input: helper.stdout }).on('line', (line) => {
    const resolve = helperQueue.shift();
    if (resolve) resolve(line.trim());
  });
  helper.on('error', () => {});
  helper.on('exit', () => {
    helper = null;
    helperQueue.splice(0).forEach((resolve) => resolve('fail'));
  });
}

function askHelper(command) {
  return new Promise((resolve) => {
    if (!helper) return resolve('fail');
    helperQueue.push(resolve);
    helper.stdin.write(command + '\n');
  });
}

// ---- paste ---------------------------------------------------------------

// via is 'hotkey' or 'panel', for the stats page.
async function useReply(id, name, imageIds, target, setId, via = 'panel') {
  const reply = db.replies.find((r) => r.id === id);
  if (!reply) return;
  const set = reply.sets.find((s) => s.id === setId) || reply.sets[0];
  await focusChat();
  const text = cleanText(fillName(set.text || '', cleanText(name))).trim();
  const images = set.images.filter((img) => !imageIds || imageIds.includes(img.id));
  const before = clipboard.readText();
  let pasted = 0;

  if (text) {
    clipboard.writeText(text);
    if ((await askHelper(`paste ${target}`)) !== 'ok') return pasteFailed('ข้อความอยู่ใน Clipboard แล้ว กด Ctrl + V เอง');
    pasted++;
  }
  if (images.length) {
    if (pasted) await sleep(PASTE_GAP_MS);
    // All images go in one paste; LINE OA then shows one confirm dialog for the whole set.
    const paths = Buffer.from(images.map(imagePath).join('|'), 'utf8').toString('base64');
    if ((await askHelper(`files ${paths}`)) !== 'ok') return pasteFailed('เตรียมรูปไม่สำเร็จ');
    if ((await askHelper(`paste ${target}`)) !== 'ok') return pasteFailed('วางรูปไม่ได้ รูปอยู่ใน Clipboard แล้ว กด Ctrl + V เอง');
  }

  // Put the earlier clipboard text back. Some clipboard contents cannot be written back; skip those.
  if (before) setTimeout(() => { try { clipboard.writeText(before); } catch {} }, 1500);
  reply.lastUsedAt = Date.now();
  reply.usageCount = (reply.usageCount || 0) + 1;
  stats.log('reply_used', { replyId: reply.id, setId: set.id, via });
  saveDb();
  sendData();
}

// Pastes one text, such as an AI draft, into the chat box. Like useReply, it never presses Enter.
async function pasteText(text, target) {
  await focusChat();
  const before = clipboard.readText();
  clipboard.writeText(cleanText(text));
  if ((await askHelper(`paste ${target}`)) !== 'ok') return pasteFailed('ข้อความอยู่ใน Clipboard แล้ว กด Ctrl + V เอง');
  if (before) setTimeout(() => { try { clipboard.writeText(before); } catch {} }, 1500);
}

function pasteFailed(detail) {
  new Notification({ title: 'QuickWai: วางไม่สำเร็จ', body: detail || 'กลับไปที่หน้าต่างแชทแล้วลองใหม่' }).show();
}

// ---- hotkeys -------------------------------------------------------------

async function onReplyHotkey(id) {
  const reply = db.replies.find((r) => r.id === id);
  if (!reply) return;
  const target = await askHelper('fg');
  // Several message sets: the user picks one from a list first.
  if (reply.sets.length > 1) return openPanel({ pickFor: id, target });
  // A missing name never blocks the paste; fillName drops the field.
  useReply(id, status().name, null, target, null, 'hotkey');
}

// Reply hotkeys are live only while the LINE OA chat tab has focus, so they do not take keys from other apps.
function syncHotkeys() {
  const wanted = !paused && status().chatFocused
    ? db.replies.filter((r) => r.hotkey).map((r) => `${r.hotkey}|${r.id}`)
    : [];
  if (wanted.join() === registeredHotkeys.join()) return;

  for (const entry of registeredHotkeys) globalShortcut.unregister(entry.split('|')[0]);
  registeredHotkeys = wanted;
  failedHotkeys = [];
  for (const entry of wanted) {
    const [accelerator, id] = entry.split('|');
    let ok = false;
    try { ok = globalShortcut.register(accelerator, () => onReplyHotkey(id)); } catch {}
    if (!ok) failedHotkeys.push(accelerator);
  }
}

function syncPanelHotkey() {
  globalShortcut.unregister(PANEL_HOTKEY);
  if (!paused) globalShortcut.register(PANEL_HOTKEY, () => openPanel());
}

// ---- windows -------------------------------------------------------------

const webPreferences = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false };

function createMainWindow() {
  mainWindow = new BrowserWindow({ width: 760, height: 640, minWidth: 560, minHeight: 460, title: WINDOW_TITLE, icon: ICON, autoHideMenuBar: true, show: false, webPreferences });
  mainWindow.loadFile(path.join(__dirname, 'ui', 'main.html'));
  mainWindow.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
}

function createPanel() {
  panel = new BrowserWindow({ width: 680, height: 420, show: false, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, webPreferences });
  // Without this, letting go of Alt after an Alt hotkey moves the keyboard to the hidden window menu.
  panel.removeMenu();
  panel.loadFile(path.join(__dirname, 'ui', 'panel.html'));
  panel.on('blur', () => panel.hide());
  panel.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    panel.hide();
  });
}

// pickFor opens the panel on the message sets of one reply, next to the mouse pointer.
// Each panel opening gets a number. An AI answer for an earlier opening is dropped.
let panelSeq = 0;

// Asks the AI while the panel is open: reads the chat, sends it with the shop data and replies, shows the answer.
// Runs only with a valid AI code, a configured server and the extension connected; otherwise the panel works as before.
async function suggestWithAi() {
  const seq = ++panelSeq;
  const send = (payload) => { if (seq === panelSeq && panel.isVisible()) panel.webContents.send('panel:ai', payload); };
  if (!aiEnabled() || !aiState().ok || !status().extConnected) return;
  send({ state: 'loading' });
  const messages = await readChat();
  if (!messages || !messages.some((m) => m.from === 'customer')) return send({ state: 'off', message: 'ไม่พบข้อความลูกค้าในแชทนี้' });
  const answer = await askAi({ code: db.settings.aiCode, machineId: MACHINE_ID, messages, shop: db.shop, replies: db.replies });
  if (!answer.ok) return send({ state: 'error', message: answer.error });
  const result = answer.result;
  if (result.remaining != null) {
    aiRemaining = result.remaining;
    refresh();
  }
  stats.log('ai_suggest', { intent: result.intent, miss: result.miss, count: result.setIds.length });
  send({ state: 'done', ...result, draft: fillName(result.draft, status().name) });
}

async function openPanel({ pickFor, target } = {}) {
  if (panel.isVisible()) return panel.hide();
  panelTarget = target || (await askHelper('fg'));
  // An Alt hotkey is still held here. A window that opens under a held Alt does not get the keyboard,
  // so wait for the keys to come up first. Ctrl + Space skips this: Ctrl stays down for Ctrl + 1-9.
  if (pickFor) await askHelper('keysup');
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const [width, height] = panel.getSize();
  const clamp = (value, min, max) => Math.round(Math.max(min, Math.min(value, max)));
  const x = pickFor ? cursor.x - width / 2 : area.x + (area.width - width) / 2;
  const y = pickFor ? cursor.y - height / 2 : area.y + (area.height - height) / 3;
  panel.setPosition(clamp(x, area.x, area.x + area.width - width), clamp(y, area.y, area.y + area.height - height));
  panel.webContents.send('panel:open', { status: status(), replies: repliesForUi(), pickFor: pickFor || null });
  panel.show();
  panel.focus();
  panel.webContents.focus();
  const handle = panel.getNativeWindowHandle();
  await askHelper(`focus ${handle.length >= 8 ? handle.readBigUInt64LE(0) : handle.readUInt32LE(0)}`);
  if (!pickFor) suggestWithAi();
}

function showMainWindow() {
  mainWindow.show();
  mainWindow.focus();
}

function trayIcon(connected) {
  return nativeImage.createFromPath(path.join(ASSETS, connected ? 'tray-on.png' : 'tray-off.png'));
}

function updateTray(current) {
  tray.setImage(trayIcon(current.extConnected));
  tray.setToolTip(`${WINDOW_TITLE}\n${current.paused ? 'หยุดชั่วคราว' : 'ทำงานอยู่'} · Extension ${current.extConnected ? 'เชื่อมต่อแล้ว' : 'ไม่ได้เชื่อมต่อ'}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Extension: ${current.extConnected ? 'เชื่อมต่อแล้ว' : 'ไม่ได้เชื่อมต่อ'}`, enabled: false },
    { type: 'separator' },
    { label: 'เปิด QuickWai', click: showMainWindow },
    { label: 'ค้นหาด่วน', click: () => openPanel() },
    { label: 'หยุด Hotkey ชั่วคราว', type: 'checkbox', checked: current.paused, click: (item) => setPaused(item.checked) },
    { type: 'separator' },
    { label: 'ออกจากโปรแกรม', click: quit },
  ]));
}

function quit() {
  quitting = true;
  app.quit();
}

// Starts the app again so a downloaded update takes effect. The window shows even if this run began hidden.
function restart() {
  quitting = true;
  app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--hidden') });
  app.quit();
}

function setPaused(value) {
  paused = value;
  syncPanelHotkey();
  refresh();
}

function sendToWindows(channel, payload) {
  for (const win of [mainWindow, panel]) if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function sendData() {
  sendToWindows('data', { replies: repliesForUi(), categories: db.categories });
}

function refresh() {
  syncHotkeys();
  const current = status();
  const serialized = JSON.stringify(current);
  if (serialized === lastStatus) return;
  lastStatus = serialized;
  sendToWindows('status', current);
  if (tray) updateTray(current);
}

// ---- IPC -----------------------------------------------------------------

ipcMain.handle('init', () => ({ replies: repliesForUi(), categories: db.categories, status: status(), extensionDir: extensionDir(), dataDir: dataDir() }));

ipcMain.handle('reply:save', (_event, input) => {
  const cleanImages = (list) => (list || []).map(({ id, file, name }) => ({ id, file, name }));
  const fields = {
    name: String(input.name || '').trim(),
    category: String(input.category || db.categories[0]),
    hotkey: String(input.hotkey || ''),
    text: String(input.text || ''),
    favorite: !!input.favorite,
    images: cleanImages(input.images),
    sets: (input.sets || []).map((set) => ({ id: String(set.id), text: String(set.text || ''), images: cleanImages(set.images) })),
  };
  if (fields.hotkey) for (const other of db.replies) if (other.id !== input.id && other.hotkey === fields.hotkey) other.hotkey = '';
  const existing = db.replies.find((r) => r.id === input.id);
  if (existing) normalizeReply(Object.assign(existing, fields));
  else db.replies.push(normalizeReply({ id: crypto.randomUUID(), lastUsedAt: 0, usageCount: 0, ...fields }));
  saveDb();
  sendData();
  refresh();
});

ipcMain.handle('reply:delete', (_event, id) => {
  db.replies = db.replies.filter((r) => r.id !== id);
  saveDb();
  sendData();
  refresh();
});

ipcMain.handle('image:add', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'รูปภาพ', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }],
  });
  if (result.canceled) return [];
  return result.filePaths.map((source) => {
    const image = { id: crypto.randomUUID(), name: path.basename(source) };
    image.file = image.id + path.extname(source).toLowerCase();
    fs.copyFileSync(source, imagePath(image));
    return { ...image, path: imagePath(image) };
  });
});

ipcMain.handle('panel:use', async (_event, { id, setId, name, imageIds, via }) => {
  panel.hide();
  await sleep(60);
  await useReply(id, String(name || '').trim(), imageIds || null, panelTarget, setId, via === 'hotkey' ? 'hotkey' : 'panel');
});

// An empty code removes the saved one. Only a code that checks out is saved.
ipcMain.handle('ai:setCode', (_event, code) => {
  const clean = String(code || '').trim();
  if (!clean) {
    delete db.settings.aiCode;
    saveDb();
    refresh();
    return { ok: false, reason: '' };
  }
  const result = verifyAi(PUBLIC_KEY, clean, MACHINE_ID);
  if (result.ok) {
    db.settings.aiCode = result.code;
    aiRemaining = null;
    saveDb();
    refresh();
  }
  return { ok: result.ok, reason: result.reason || '' };
});

ipcMain.handle('shop:get', () => ({ shop: db.shop, suggested: SUGGESTED_FACTS }));
ipcMain.handle('shop:save', (_event, input) => {
  db.shop = normalizeShop(input, db.shop);
  saveDb();
  return db.shop;
});

ipcMain.handle('stats:miss', (_event, query) => {
  const clean = cleanQuery(query);
  if (clean.length >= 2) stats.log('search_miss', { query: clean });
});

ipcMain.handle('stats:get', (_event, days) => {
  const summary = summarize(stats.read(), { days: [7, 30, 90].includes(days) ? days : 7 });
  const names = new Map(db.replies.map((r) => [r.id, r.name]));
  summary.topReplies = summary.topReplies.map((row) => ({ ...row, name: names.get(row.replyId) || '(ลบแล้ว)' }));
  return summary;
});

ipcMain.handle('panel:hide', () => panel.hide());

ipcMain.handle('panel:useDraft', async (_event, text) => {
  const clean = String(text || '').trim();
  if (!clean) return;
  panel.hide();
  stats.log('ai_pick', { kind: 'draft' });
  await sleep(60);
  await pasteText(clean, panelTarget);
});

ipcMain.handle('ai:pick', (_event, replyId) => stats.log('ai_pick', { kind: 'reply', replyId: String(replyId) }));
ipcMain.handle('app:quit', quit);
ipcMain.handle('app:restart', restart);
ipcMain.handle('update:check', runUpdateCheck);
ipcMain.handle('data:export', exportData);
ipcMain.handle('data:import', importData);
ipcMain.handle('settings:set', (_event, { startWithWindows, blockedWords }) => {
  if (startWithWindows !== undefined) db.settings.startWithWindows = !!startWithWindows;
  if (Array.isArray(blockedWords)) db.settings.blockedWords = blockedWords.map((w) => String(w).trim().slice(0, 40)).filter(Boolean).slice(0, 200);
  saveDb();
  applyLoginItem();
  refresh();
});
ipcMain.handle('data:openFolder', () => shell.openPath(dataDir()));
ipcMain.handle('clip:copy', (_event, text) => clipboard.writeText(String(text)));

// ---- lifecycle -----------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // During the startup update check the windows do not exist yet.
  app.on('second-instance', () => mainWindow && showMainWindow());
  app.whenReady().then(async () => {
    if (await startupUpdateCheck()) return;
    loadDb();
    stats = createStats(path.join(dataDir(), 'events.jsonl'), MACHINE_ID);
    stats.prune();
    applyLoginItem();
    syncExtension();
    startHelper();
    startServer();
    createMainWindow();
    createPanel();
    tray = new Tray(trayIcon(false));
    tray.on('click', showMainWindow);
    if (!START_HIDDEN) showMainWindow();
    syncPanelHotkey();
    refresh();
    setInterval(refresh, 1000);
    setTimeout(runUpdateCheck, 60000);
    setInterval(runUpdateCheck, UPDATE_CHECK_MS);
  });
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (helper) helper.kill();
  });
}
