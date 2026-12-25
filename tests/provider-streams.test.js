import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import * as openai from '../electron/providers/openai.js'
import * as ollama from '../electron/providers/ollama.js'
import * as anthropic from '../electron/providers/anthropic.js'
import { runTurn } from '../electron/agent/loop.js'
import { TOOL_DEFS } from '../electron/agent/tools.js'

const content = 'def café():\n\treturn "🌱"\n\n    # four spaces\n'
const args = { path: 'sample.py', content }
const base = {
  messages: [], model: 'fixture', system: 'test', tools: TOOL_DEFS,
  config: { baseUrl: 'http://localhost:8888/v1', host: 'http://localhost:11434' },
  signal: new AbortController().signal,
}
const sse = (...events) => events.map((ev) => `data: ${typeof ev === 'string' ? ev : JSON.stringify(ev)}\n\n`).join('')
const ndjson = (...events) => events.map((ev) => JSON.stringify(ev)).join('\n') + '\n'
const delta = (tool_calls) => ({ choices: [{ delta: { tool_calls }, finish_reason: null }] })
const finish = (reason = 'tool_calls') => ({ choices: [{ delta: {}, finish_reason: reason }] })
const call = (index, id, name, argumentsText) => ({
  index, ...(id ? { id } : {}),
  function: { ...(name ? { name } : {}), arguments: argumentsText },
})
const ollamaCall = (value) => ({ message: { tool_calls: [{ function: { name: 'write_file', arguments: value } }] } })
const aStart = {
  type: 'content_block_start', index: 0,
  content_block: { type: 'tool_use', id: 'a', name: 'write_file', input: {} },
}
const aDelta = (partial_json) => ({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json } })
const aStop = { type: 'content_block_stop', index: 0 }
const aEnd = { type: 'message_stop' }
const aReason = (stop_reason) => ({ type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 10 } })

// Fragment raw UTF-8 as well as the provider's JSON argument fragments.
function response(body) {
  const bytes = new TextEncoder().encode(body)
  return new Response(new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
      c.close()
    },
  }), { status: 200 })
}

function mock(body) {
  vi.stubGlobal('fetch', vi.fn(async () => response(body)))
}

async function events(provider) {
  const received = []
  for await (const event of provider.chat(base)) received.push(event)
  return received
}
async function rejectsWithoutCalls(provider, body, pattern) {
  mock(body)
  const received = []
  await expect((async () => {
    for await (const event of provider.chat(base)) received.push(event)
  })()).rejects.toThrow(pattern)
  expect(received.some((event) => event.type === 'tool_calls')).toBe(false)
}

afterEach(() => vi.unstubAllGlobals())

describe('provider stream fidelity', () => {
  it('keeps interleaved OpenAI argument fragments and their IDs distinct', async () => {
    const first = JSON.stringify(args)
    const second = JSON.stringify({ path: 'other.py', content: '  second\n' })
    mock(sse(
      delta([call(0, 'first', 'write_file', first.slice(0, 23)), call(1, 'second', 'write_file', second.slice(0, 16))]),
      delta([call(1, null, null, second.slice(16)), call(0, null, null, first.slice(23))]),
      finish(), '[DONE]',
    ))
    expect((await events(openai)).find((e) => e.type === 'tool_calls').calls).toEqual([
      { id: 'first', name: 'write_file', args },
      { id: 'second', name: 'write_file', args: { path: 'other.py', content: '  second\n' } },
    ])
  })

  it.each([args, JSON.stringify(args)])('keeps Ollama arguments intact in object and string forms', async (value) => {
    mock(ndjson(ollamaCall(value), { done: true, done_reason: 'stop' }))
    expect((await events(ollama)).find((e) => e.type === 'tool_calls').calls[0].args).toEqual(args)
  })

  it('keeps Anthropic fragmented input exactly intact', async () => {
    const raw = JSON.stringify(args)
    mock(sse(aStart, aDelta(raw.slice(0, 25)), aDelta(raw.slice(25)), aStop, aReason('tool_use'), aEnd))
    expect((await events(anthropic)).find((e) => e.type === 'tool_calls').calls[0].args).toEqual(args)
  })

  it('allows a completed OpenAI no-required-arguments call with blank JSON', async () => {
    mock(sse(delta([call(0, 'list', 'list_dir', ' ')]), finish(), '[DONE]'))
    expect((await events(openai)).find((e) => e.type === 'tool_calls').calls[0].args).toEqual({})
  })

  it('accepts an explicit finish reason without [DONE] on compatible gateways', async () => {
    mock(sse(delta([call(0, 'write', 'write_file', JSON.stringify(args))]), finish()))
    expect((await events(openai)).find((e) => e.type === 'tool_calls').calls[0].args).toEqual(args)
  })

  it('accepts complete text-only responses without tool calls', async () => {
    mock(sse({ choices: [{ delta: { content: 'hello' } }] }, finish('stop'), '[DONE]'))
    expect(await events(openai)).toEqual([{ type: 'text', text: 'hello' }])
    mock(ndjson({ message: { content: 'hello' } }, { done: true }))
    expect((await events(ollama))[0]).toEqual({ type: 'text', text: 'hello' })
    mock(sse(
      { type: 'content_block_start', index: 0, content_block: { type: 'text' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hello' } },
      aStop, aReason('end_turn'), aEnd,
    ))
    expect((await events(anthropic))[0]).toEqual({ type: 'text', text: 'hello' })
  })
})

describe('failed or interrupted streams never dispatch pending calls', () => {
  const valid = delta([call(0, 'write', 'write_file', JSON.stringify(args))])
  it('rejects OpenAI EOF with pending calls even if JSON happens to parse', async () => {
    await rejectsWithoutCalls(openai, sse(valid), /ended before completion/)
  })
  it('rejects OpenAI error followed by terminal marker', async () => {
    await rejectsWithoutCalls(openai, sse(valid, { error: { message: 'generation failed' } }, '[DONE]'), /generation failed/)
  })
  it('rejects a malformed OpenAI data frame after a valid pending call', async () => {
    await rejectsWithoutCalls(openai, sse(valid, '{broken', finish(), '[DONE]'), /Invalid OpenAI-compatible stream frame/)
  })
  it('rejects OpenAI output truncation even with valid JSON', async () => {
    await rejectsWithoutCalls(openai, sse(valid, finish('length'), '[DONE]'), /length/)
  })
  it.each(['{"path":', 'null', '[]', '{}', ' '])('rejects invalid OpenAI arguments %s', async (raw) => {
    await rejectsWithoutCalls(openai, sse(delta([call(0, 'write', 'write_file', raw)]), finish(), '[DONE]'), /arguments/i)
  })
  it('rejects duplicate OpenAI tool IDs', async () => {
    await rejectsWithoutCalls(openai, sse(delta([
      call(0, 'same', 'write_file', JSON.stringify(args)),
      call(1, 'same', 'write_file', JSON.stringify(args)),
    ]), finish(), '[DONE]'), /Duplicate/)
  })
  it('rejects Ollama EOF before done', async () => {
    await rejectsWithoutCalls(ollama, ndjson(ollamaCall(args)), /ended before completion/)
  })
  it('rejects Ollama invalid JSON rather than replacing it with {}', async () => {
    await rejectsWithoutCalls(ollama, ndjson(ollamaCall('{"path":'), { done: true }), /Invalid JSON/)
  })
  it('rejects a malformed Ollama NDJSON frame before done', async () => {
    await rejectsWithoutCalls(ollama, ndjson(ollamaCall(args)) + '{broken\n' + ndjson({ done: true }), /Invalid Ollama stream frame/)
  })
  it('rejects Ollama output limit', async () => {
    await rejectsWithoutCalls(ollama, ndjson(ollamaCall(args), { done: true, done_reason: 'length' }), /output limit/)
  })
  it('rejects Anthropic stream missing message_stop', async () => {
    await rejectsWithoutCalls(anthropic, sse(aStart, aDelta(JSON.stringify(args)), aStop), /ended before completion/)
  })
  it('rejects Anthropic unfinished tool block before message_stop', async () => {
    await rejectsWithoutCalls(anthropic, sse(aStart, aDelta(JSON.stringify(args)), aEnd), /ended before completion/)
  })
  it('rejects malformed Anthropic args', async () => {
    await rejectsWithoutCalls(anthropic, sse(aStart, aDelta('{"path":'), aStop, aEnd), /Invalid JSON/)
  })
  it('rejects a malformed Anthropic data frame before message_stop', async () => {
    await rejectsWithoutCalls(anthropic, sse(aStart, aDelta(JSON.stringify(args)), aStop, '{broken', aEnd), /Invalid Anthropic stream frame/)
  })
  it('rejects Anthropic max_tokens even after a completed tool block', async () => {
    await rejectsWithoutCalls(anthropic, sse(aStart, aDelta(JSON.stringify(args)), aStop, aReason('max_tokens'), aEnd), /max_tokens/)
  })
})

describe('agent integration with local synthetic responses', () => {
  it('does a native Ollama read-only round trip against a mocked local endpoint', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'agentx-local-read-'))
    const marker = 'local-sentinel-123'
    const file = path.join(cwd, 'fixture.txt')
    await fs.writeFile(file, marker, 'utf8')
    const first = ndjson(
      { message: { tool_calls: [{ function: { name: 'read_file', arguments: { path: 'fixture.txt' } } }] } },
      { done: true, done_reason: 'stop' },
    )
    const final = ndjson({ message: { content: marker } }, { done: true })
    const fetchMock = vi.fn().mockImplementationOnce(async () => response(first)).mockImplementationOnce(async () => response(final))
    vi.stubGlobal('fetch', fetchMock)
    const session = { cwd, provider: 'ollama', model: 'fixture', messages: [{ role: 'user', content: 'read fixture.txt' }], usage: { input: 0, output: 0 }, allowRules: [], checkpoints: [] }
    const requestPermission = vi.fn()
    const emit = vi.fn()
    try {
      await runTurn({ session, settings: { ollama: base.config, permissionMode: 'ask' }, emit, signal: base.signal, save: vi.fn(), requestPermission })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(fetchMock.mock.calls.every(([url]) => url === 'http://localhost:11434/api/chat')).toBe(true)
      const outbound = JSON.parse(fetchMock.mock.calls[1][1].body).messages
      expect(outbound.find((m) => m.role === 'tool')).toMatchObject({ tool_name: 'read_file', content: expect.stringContaining(marker) })
      expect(requestPermission).not.toHaveBeenCalled()
      expect(session.checkpoints).toEqual([])
      expect(await fs.readFile(file, 'utf8')).toBe(marker)
      expect(emit.mock.calls.some(([ev]) => ev.type === 'error')).toBe(false)
    } finally { await fs.rm(cwd, { recursive: true, force: true }) }
  })

  it.each(['allow', 'deny'])('keeps exact bytes and requires permission before writing (%s)', async (decision) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'agentx-tool-'))
    const file = path.join(cwd, args.path)
    const existing = '# original\n'
    await fs.writeFile(file, existing, 'utf8')
    const stream = sse(delta([call(0, 'write', 'write_file', JSON.stringify(args))]), finish(), '[DONE]')
    const final = sse({ choices: [{ delta: { content: 'done' } }] }, finish('stop'), '[DONE]')
    const fetchMock = vi.fn().mockImplementationOnce(async () => response(stream)).mockImplementationOnce(async () => response(final))
    vi.stubGlobal('fetch', fetchMock)
    const session = { cwd, provider: 'openai-compat', model: 'fixture', messages: [{ role: 'user', content: 'test' }], usage: { input: 0, output: 0 }, allowRules: [], checkpoints: [] }
    const emit = vi.fn()
    const requestPermission = vi.fn(async (request) => {
      expect(request.args).toEqual(args)
      expect(await fs.readFile(file, 'utf8')).toBe(existing)
      return decision
    })
    try {
      await runTurn({
        session, settings: { openaiCompat: base.config, permissionMode: 'ask' },
        emit, signal: base.signal, save: vi.fn(), requestPermission,
      })
      expect(requestPermission).toHaveBeenCalledTimes(1)
      expect(await fs.readFile(file, 'utf8')).toBe(decision === 'allow' ? content : existing)
      expect(session.checkpoints).toHaveLength(decision === 'allow' ? 1 : 0)
      if (decision === 'allow') expect(session.checkpoints[0].prev).toBe(existing)
      const history = JSON.parse(fetchMock.mock.calls[1][1].body).messages
      const assistant = history.find((m) => m.tool_calls)
      expect(JSON.parse(assistant.tool_calls[0].function.arguments)).toEqual(args)
      expect(history.find((m) => m.role === 'tool').tool_call_id).toBe('write')
      expect(emit.mock.calls.some(([ev]) => ev.type === 'error')).toBe(false)
    } finally {
      await fs.rm(cwd, { recursive: true, force: true })
    }
  })

  it('never asks for approval or touches a file when the stream is interrupted', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'agentx-interrupted-'))
    mock(sse(delta([call(0, 'write', 'write_file', JSON.stringify(args))])))
    const session = { cwd, provider: 'openai-compat', model: 'fixture', messages: [], usage: { input: 0, output: 0 }, allowRules: [], checkpoints: [] }
    const requestPermission = vi.fn()
    const emit = vi.fn()
    try {
      await runTurn({ session, settings: { openaiCompat: base.config, permissionMode: 'ask' }, emit, signal: base.signal, save: vi.fn(), requestPermission })
      expect(requestPermission).not.toHaveBeenCalled()
      expect(await fs.readdir(cwd)).toEqual([])
      expect(session.checkpoints).toEqual([])
      expect(emit.mock.calls.some(([ev]) => ev.type === 'error' && /ended before completion/.test(ev.message))).toBe(true)
    } finally { await fs.rm(cwd, { recursive: true, force: true }) }
  })
})
