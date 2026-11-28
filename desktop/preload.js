const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (handler) => ipcRenderer.on(channel, (_event, payload) => handler(payload));

contextBridge.exposeInMainWorld('qr', {
  init: () => ipcRenderer.invoke('init'),
  saveReply: (reply) => ipcRenderer.invoke('reply:save', reply),
  deleteReply: (id) => ipcRenderer.invoke('reply:delete', id),
  addImages: () => ipcRenderer.invoke('image:add'),
  useReply: (payload) => ipcRenderer.invoke('panel:use', payload),
  hidePanel: () => ipcRenderer.invoke('panel:hide'),
  useDraft: (text) => ipcRenderer.invoke('panel:useDraft', text),
  aiPick: (replyId) => ipcRenderer.invoke('ai:pick', replyId),
  openDataFolder: () => ipcRenderer.invoke('data:openFolder'),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  setSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  restart: () => ipcRenderer.invoke('app:restart'),
  quit: () => ipcRenderer.invoke('app:quit'),
  copy: (text) => ipcRenderer.invoke('clip:copy', text),
  logMiss: (query) => ipcRenderer.invoke('stats:miss', query),
  getStats: (days) => ipcRenderer.invoke('stats:get', days),
  getShop: () => ipcRenderer.invoke('shop:get'),
  setAiCode: (code) => ipcRenderer.invoke('ai:setCode', code),
  saveShop: (shop) => ipcRenderer.invoke('shop:save', shop),
  onData: on('data'),
  onStatus: on('status'),
  onPanelOpen: on('panel:open'),
  onPanelAi: on('panel:ai'),
});
