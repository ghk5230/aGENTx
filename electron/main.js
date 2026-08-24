import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import * as store from './store.js'
import * as ollama from './providers/ollama.js'
import * as openaiCompat from './providers/openai.js'
import * as modelScan from './model-scan.js'
import { runTurn } from './agent/loop.js'
import { runTeamTurn } from './agent/team.js'
import { runChatTurn } from './agent/chat.js'
import * as attachments from './attachments.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

let win = null
const runs = new Map() // sessionId -> { controller }
const pendingPermissions = new Map() // permId -> { resolve, sessionId }

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#0b0d12',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b0d12', symbolColor: '#9aa1b5', height: 42 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setMenuBarVisibility(false)
  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })

const emit = (payload) => win?.webContents.send('chat:event', payload)

// ---- settings ----
ipcMain.handle('settings:get', () => store.loadSettings())
// Returns the normalized settings so the renderer adopts derived fields (openaiCompat)
// rather than keeping the raw object it sent.
ipcMain.handle('settings:save', (_e, s) => store.saveSettings(s))

// ---- sessions ----
ipcMain.handle('sessions:list', () => store.listSessions())
ipcMain.handle('sessions:create', (_e, opts) => store.createSession(opts || {}))
ipcMain.handle('sessions:get', (_e, id) => store.loadSession(id))
ipcMain.handle('sessions:delete', (_e, id) => { store.deleteSession(id); return true })
ipcMain.handle('sessions:update', (_e, { id, patch }) => {
  // While a turn is running, patch the live in-memory session — otherwise the
  // running loop's next save would overwrite (revert) this change.
  const s = runs.get(id)?.session || store.loadSession(id)
  if (!s) return null
  for (const key of ['title', 'provider', 'model', 'cwd']) {
    if (patch[key] !== undefined) s[key] = patch[key]
  }
  s.updatedAt = Date.now()
  store.saveSession(s)
  return s
})

// ---- chat ----
ipcMain.handle('chat:send', (_e, { sessionId, text, team, mode, attachments: atts }) => {
  if (runs.has(sessionId)) return { error: 'A turn is already running for this session.' }
  const session = store.loadSession(sessionId)
  if (!session) return { error: 'Session not found.' }
  const settings = store.loadSettings()

  const chatMode = mode === 'chat'
  // Attachments ride on the stored message in BOTH modes; the runners expand them
  // into prompt text at call time (see expandChatContent) so the transcript keeps
  // the user's actual words rather than a wall of file content.
  const msg = { role: 'user', content: text }
  if (Array.isArray(atts) && atts.length) msg.attachments = atts
  if (chatMode) session.chatMessages.push(msg)
  else session.messages.push(msg)
  if (session.title === 'New session') session.title = text.slice(0, 48)
  store.saveSession(session)

  const controller = new AbortController()
  runs.set(sessionId, { controller, session })
  const sEmit = (payload) => emit({ sessionId, mode: chatMode ? 'chat' : 'agent', ...payload })

  const run = chatMode ? runChatTurn
    : team && settings.teamEnabled !== false ? runTeamTurn
    : runTurn
  run({
    session,
    settings,
    signal: controller.signal,
    emit: sEmit,
    save: () => store.saveSession(session),
    requestPermission: (req) =>
      new Promise((resolve) => {
        const permId = crypto.randomUUID()
        pendingPermissions.set(permId, { resolve, sessionId })
        sEmit({ type: 'permission_request', permId, ...req })
      }),
  }).finally(() => runs.delete(sessionId))

  return { ok: true }
})

// Undo every file change made by the most recent agent turn, using the
// checkpoints captured before each write/edit. Refuses while a turn is running.
ipcMain.handle('chat:undoLastTurn', async (_e, sessionId) => {
  if (runs.has(sessionId)) return { error: 'Wait for the current turn to finish (or stop it) before undoing.' }
  const session = store.loadSession(sessionId)
  if (!session?.checkpoints?.length) return { error: 'Nothing to undo.' }

  const lastTurn = session.checkpoints[session.checkpoints.length - 1].turn
  const entries = session.checkpoints.filter((c) => c.turn === lastTurn)
  const restored = []
  for (const c of [...entries].reverse()) {
    try {
      if (c.prev === null) await fs.unlink(c.path)
      else await fs.writeFile(c.path, c.prev, 'utf8')
      restored.push(path.basename(c.path))
    } catch (err) {
      return { error: `Failed while restoring ${c.path}: ${err?.message || err}`, restored }
    }
  }
  session.checkpoints = session.checkpoints.filter((c) => c.turn !== lastTurn)
  session.updatedAt = Date.now()
  store.saveSession(session)
  return { restored }
})

ipcMain.handle('chat:cancel', (_e, sessionId) => {
  runs.get(sessionId)?.controller.abort()
  // Deny any permission prompt that turn is blocked on, so the loop can unwind.
  for (const [permId, p] of pendingPermissions) {
    if (p.sessionId === sessionId) {
      pendingPermissions.delete(permId)
      p.resolve('deny')
    }
  }
  return true
})

ipcMain.handle('permission:respond', (_e, { permId, result }) => {
  const p = pendingPermissions.get(permId)
  if (p) {
    pendingPermissions.delete(permId)
    p.resolve(result)
  }
  return true
})

// ---- ollama management ----
ipcMain.handle('ollama:models', async () => {
  const settings = store.loadSettings()
  try {
    return { models: await ollama.listModels(settings.ollama) }
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

// Where Ollama stores pulled models (detection lives in model-scan.js).
ipcMain.handle('ollama:modelsPath', () => modelScan.detectOllamaModelsPath())

// ---- local model discovery ----
let scanController = null

ipcMain.handle('models:quickScan', async () => {
  try {
    return { results: await modelScan.quickScan() }
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

ipcMain.handle('models:deepScan', async () => {
  if (scanController) return { error: 'A scan is already running.' }
  scanController = new AbortController()
  try {
    const results = await modelScan.deepScan({
      signal: scanController.signal,
      onProgress: (p) => win?.webContents.send('models:scanProgress', p),
    })
    return { results }
  } catch (err) {
    return err?.name === 'AbortError' ? { cancelled: true } : { error: String(err?.message || err) }
  } finally {
    scanController = null
  }
})

ipcMain.handle('models:cancelScan', () => {
  scanController?.abort()
  return true
})

// Live model list from the configured OpenAI-compatible endpoint (/models).
ipcMain.handle('compat:models', async () => {
  const settings = store.loadSettings()
  try {
    return { models: await openaiCompat.listModels(settings.openaiCompat) }
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

ipcMain.handle('ollama:pull', async (_e, name) => {
  const settings = store.loadSettings()
  try {
    for await (const p of ollama.pull(settings.ollama, name)) {
      win?.webContents.send('ollama:pullProgress', { name, ...p })
    }
    return { ok: true }
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

// ---- chat attachments (files are read here in main; renderer has no Node) ----
ipcMain.handle('chat:pickFiles', () => attachments.pickAndRead(win))
ipcMain.handle('chat:readFiles', (_e, paths) => attachments.readMany(paths))

// ---- filesystem / dialogs ----
ipcMain.handle('fs:listDir', async (_e, dirPath) => {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    return entries
      .map((e) => ({ name: e.name, dir: e.isDirectory() }))
      .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name))
  } catch (err) {
    return { error: String(err?.message || err) }
  }
})

ipcMain.handle('dialog:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})
