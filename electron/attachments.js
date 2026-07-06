// Chat-tab file attachments: pick/read files in the MAIN process (the renderer
// never gets Node access), extract text, and cap sizes. Text-like files are
// read directly; PDF (pdf-parse) and DOCX (mammoth) are extracted lazily so a
// broken optional dependency can never break app startup.
import fs from 'node:fs/promises'
import path from 'node:path'
import { dialog } from 'electron'

const MAX_RAW_BYTES = 25 * 1024 * 1024 // refuse to even read bigger files
export const MAX_TEXT_PER_FILE = 1024 * 1024 // 1 MB extracted text per file

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.log', '.csv', '.tsv', '.json', '.xml',
  '.yaml', '.yml', '.toml', '.ini', '.env.example',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.rb', '.php',
  '.html', '.htm', '.css', '.scss', '.less', '.sql', '.sh', '.ps1', '.bat',
  '.java', '.c', '.h', '.cpp', '.hpp', '.cs', '.go', '.rs', '.swift', '.kt',
])

const MIME_BY_EXT = {
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv',
  '.json': 'application/json', '.html': 'text/html', '.css': 'text/css',
  '.js': 'text/javascript', '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

const mimeFor = (ext) => MIME_BY_EXT[ext] || (TEXT_EXTS.has(ext) ? 'text/plain' : 'application/octet-stream')

export async function pickAndRead(win) {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents & text', extensions: ['txt', 'md', 'pdf', 'docx', 'json', 'csv', 'log', 'js', 'jsx', 'ts', 'tsx', 'py', 'html', 'css'] },
      { name: 'All files', extensions: ['*'] },
    ],
  })
  if (r.canceled) return []
  return readMany(r.filePaths)
}

export async function readMany(paths) {
  if (!Array.isArray(paths)) return []
  return Promise.all(paths.map(readOne))
}

async function readOne(p) {
  const ext = path.extname(p).toLowerCase()
  const base = { id: crypto.randomUUID(), name: path.basename(p), mime: mimeFor(ext), size: 0 }
  try {
    const st = await fs.stat(p)
    base.size = st.size
    if (st.size > MAX_RAW_BYTES) {
      return { ...base, error: `file is ${(st.size / 1e6).toFixed(1)} MB — the limit is 25 MB` }
    }

    let text
    if (ext === '.pdf') text = await extractPdf(p)
    else if (ext === '.docx') text = await extractDocx(p)
    else {
      const buf = await fs.readFile(p)
      if (buf.subarray(0, 8192).includes(0)) {
        return {
          ...base,
          error: TEXT_EXTS.has(ext)
            ? 'file appears to be binary, not text'
            : 'binary file type is not supported — attach text, code, PDF, or DOCX files',
        }
      }
      text = buf.toString('utf8')
    }

    const truncated = text.length > MAX_TEXT_PER_FILE
    return { ...base, text: truncated ? text.slice(0, MAX_TEXT_PER_FILE) : text, truncated }
  } catch (err) {
    return { ...base, error: String(err?.message || err) }
  }
}

async function extractPdf(p) {
  // pdf-parse v2 API: PDFParse class with getText().
  const { PDFParse } = await import('pdf-parse')
  const parser = new PDFParse({ data: new Uint8Array(await fs.readFile(p)) })
  try {
    const result = await parser.getText()
    return result.text || ''
  } finally {
    await parser.destroy?.()
  }
}

async function extractDocx(p) {
  const { default: mammoth } = await import('mammoth')
  const r = await mammoth.extractRawText({ buffer: await fs.readFile(p) })
  return r.value || ''
}
