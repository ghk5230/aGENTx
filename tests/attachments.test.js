import { describe, it, expect } from 'vitest'
import { expandChatContent } from '../electron/agent/chat.js'

describe('expandChatContent', () => {
  it('returns plain content when there are no attachments', () => {
    expect(expandChatContent({ content: 'hello' })).toBe('hello')
  })

  it('wraps attachments in clear delimiters', () => {
    const out = expandChatContent({
      content: 'summarize this',
      attachments: [{ name: 'notes.txt', mime: 'text/plain', size: 2048, text: 'line one' }],
    })
    expect(out).toContain('summarize this')
    expect(out).toContain('Attached files:')
    expect(out).toContain('===== FILE: notes.txt (text/plain, 2 KB) =====')
    expect(out).toContain('line one')
    expect(out).toContain('===== END FILE: notes.txt =====')
  })

  it('marks truncated files in the prompt', () => {
    const out = expandChatContent({
      content: 'q',
      attachments: [{ name: 'big.log', mime: 'text/plain', size: 5e6, text: 'partial', truncated: true }],
    })
    expect(out).toMatch(/truncated at 1 MB/i)
  })

  it('surfaces per-file errors instead of dropping the file silently', () => {
    const out = expandChatContent({
      content: 'q',
      attachments: [{ name: 'x.exe', mime: 'application/octet-stream', size: 100, error: 'binary file type is not supported' }],
    })
    expect(out).toContain('[file could not be read: binary file type is not supported]')
  })

  it('handles attachment-only messages', () => {
    const out = expandChatContent({ content: '', attachments: [{ name: 'a.md', mime: 'text/markdown', size: 10, text: 'hi' }] })
    expect(out).toContain('(no message text)')
  })
})

// Agent turns carry attachments too (Chat is not the only mode any more). The
// transcript keeps the user's words; file text is folded in only for the provider.
describe('providerMessages (agent path)', () => {
  it('expands attachments on user messages and strips the raw field', async () => {
    const { providerMessages } = await import('../electron/agent/loop.js')
    const out = providerMessages([
      { role: 'user', content: 'review this', attachments: [{ name: 'a.txt', mime: 'text/plain', size: 12, text: 'HELLO' }] },
      { role: 'assistant', content: 'ok', toolCalls: [] },
    ])
    expect(out[0].content).toContain('review this')
    expect(out[0].content).toContain('HELLO')
    expect(out[0].content).toContain('===== FILE: a.txt')
    expect(out[0].attachments).toBeUndefined()
    expect(out[1]).toEqual({ role: 'assistant', content: 'ok', toolCalls: [] })
  })

  it('leaves messages without attachments untouched', async () => {
    const { providerMessages } = await import('../electron/agent/loop.js')
    const input = [{ role: 'user', content: 'plain' }]
    expect(providerMessages(input)[0]).toBe(input[0])
  })
})
