import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { isModelFile, shouldSkipDir, deepScan, detectOllamaModelsPath } from '../electron/model-scan.js'

describe('isModelFile', () => {
  it('accepts model extensions above the size threshold', () => {
    expect(isModelFile('llama.gguf', 200, 100)).toBe(true)
    expect(isModelFile('weights.SAFETENSORS', 200, 100)).toBe(true)
  })
  it('rejects small files and other extensions', () => {
    expect(isModelFile('llama.gguf', 50, 100)).toBe(false)
    expect(isModelFile('video.mp4', 1e12, 100)).toBe(false)
    expect(isModelFile('model.bin', 1e12, 100)).toBe(false)
  })
})

describe('shouldSkipDir', () => {
  it('skips system and junk directories case-insensitively', () => {
    for (const d of ['Windows', 'node_modules', '$Recycle.Bin', 'WinSxS', 'TEMP', '.git']) {
      expect(shouldSkipDir(d)).toBe(true)
    }
  })
  it('does not skip normal or cache directories', () => {
    for (const d of ['Projects', '.cache', 'huggingface', 'Ollama Models']) {
      expect(shouldSkipDir(d)).toBe(false)
    }
  })
})

describe('deepScan (fixture)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentx-scan-'))
  beforeAll(() => {
    fs.mkdirSync(path.join(root, 'models'), { recursive: true })
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(root, 'models', 'tiny-llm.gguf'), Buffer.alloc(512))
    fs.writeFileSync(path.join(root, 'models', 'too-small.gguf'), Buffer.alloc(8))
    fs.writeFileSync(path.join(root, 'models', 'notes.txt'), 'not a model')
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'hidden.gguf'), Buffer.alloc(512))
  })
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

  it('finds model files, applies the size floor, and skips junk dirs', async () => {
    const results = await deepScan({ roots: [root], minSize: 100 })
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ name: 'tiny-llm.gguf', format: 'gguf', source: 'Found on disk', size: 512 })
    expect(results[0].path).toBe(path.join(root, 'models', 'tiny-llm.gguf'))
  })

  it('reports progress and honors cancellation', async () => {
    let progressed = false
    await deepScan({ roots: [root], minSize: 100, onProgress: () => { progressed = true } })
    expect(progressed).toBe(true)

    const ac = new AbortController()
    ac.abort()
    await expect(deepScan({ roots: [root], signal: ac.signal })).rejects.toThrow(/cancelled/i)
  })
})

describe('detectOllamaModelsPath', () => {
  it('returns a non-empty string path', async () => {
    const p = await detectOllamaModelsPath()
    expect(typeof p).toBe('string')
    expect(p.length).toBeGreaterThan(3)
  })
})
