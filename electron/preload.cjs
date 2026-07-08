const { contextBridge, ipcRenderer, webUtils } = require('electron')

const on = (channel) => (cb) => {
  const handler = (_e, data) => cb(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('agentx', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),

  listSessions: () => ipcRenderer.invoke('sessions:list'),
  createSession: (opts) => ipcRenderer.invoke('sessions:create', opts),
  getSession: (id) => ipcRenderer.invoke('sessions:get', id),
  deleteSession: (id) => ipcRenderer.invoke('sessions:delete', id),
  updateSession: (id, patch) => ipcRenderer.invoke('sessions:update', { id, patch }),

  sendMessage: (sessionId, text, opts) => ipcRenderer.invoke('chat:send', { sessionId, text, ...(opts || {}) }),
  cancelTurn: (sessionId) => ipcRenderer.invoke('chat:cancel', sessionId),
  undoLastTurn: (sessionId) => ipcRenderer.invoke('chat:undoLastTurn', sessionId),
  respondPermission: (permId, result) => ipcRenderer.invoke('permission:respond', { permId, result }),

  pickChatFiles: () => ipcRenderer.invoke('chat:pickFiles'),
  readChatFiles: (paths) => ipcRenderer.invoke('chat:readFiles', paths),
  // Dropped File objects have no .path in modern Electron; resolve via webUtils.
  getPathForFile: (file) => webUtils.getPathForFile(file),

  listOllamaModels: () => ipcRenderer.invoke('ollama:models'),
  pullOllamaModel: (name) => ipcRenderer.invoke('ollama:pull', name),
  getOllamaModelsPath: () => ipcRenderer.invoke('ollama:modelsPath'),
  listCompatModels: () => ipcRenderer.invoke('compat:models'),

  scanLocalModels: () => ipcRenderer.invoke('models:quickScan'),
  deepScanLocalModels: () => ipcRenderer.invoke('models:deepScan'),
  cancelModelScan: () => ipcRenderer.invoke('models:cancelScan'),
  onModelScanProgress: on('models:scanProgress'),

  listDir: (dirPath) => ipcRenderer.invoke('fs:listDir', dirPath),
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),

  onChatEvent: on('chat:event'),
  onPullProgress: on('ollama:pullProgress'),
})
