import { describe, it, expect } from 'vitest'
import { pickCompactionCut, summaryRequest, compactedMessage } from '../electron/agent/compact.js'

const u = (c) => ({ role: 'user', content: c })
const a = (c, calls) => ({ role: 'assistant', content: c, toolCalls: calls })
const t = (c) => ({ role: 'tool', toolCallId: 'x', toolName: 'read_file', content: c })

describe('pickCompactionCut', () => {
  it('cuts at a user message, keeping at least keepLast messages', () => {
    const msgs = [u('1'), a('r1'), u('2'), a('r2'), u('3'), a('r3'), u('4'), a('r4'), u('5'), a('r5')]
    const cut = pickCompactionCut(msgs, 4)
    expect(cut).toBeLessThanOrEqual(msgs.length - 4)
    expect(msgs[cut].role).toBe('user')
  })

  it('never splits an assistant/tool-result group', () => {
    const msgs = [u('1'), a('', [{ id: 'c', name: 'read_file', args: {} }]), t('data'), a('r'), u('2'), a('r2'), u('3'), a('r3')]
    const cut = pickCompactionCut(msgs, 3)
    expect(msgs[cut].role).toBe('user') // cut lands on a user boundary, groups stay intact
  })

  it('returns 0 when there is no safe cut', () => {
    expect(pickCompactionCut([u('only'), a('r')], 6)).toBe(0)
    expect(pickCompactionCut([], 6)).toBe(0)
  })
})

describe('summaryRequest / compactedMessage', () => {
  it('includes roles, tool names, and instructions', () => {
    const req = summaryRequest([u('build an app'), a('ok', [{ name: 'write_file' }]), t('done')])
    expect(req).toContain('user: build an app')
    expect(req).toContain('[called: write_file]')
    expect(req).toContain('[tool read_file result]')
    expect(req).toMatch(/summarize/i)
  })

  it('wraps the summary as a clearly-labeled user message', () => {
    const m = compactedMessage('the summary')
    expect(m.role).toBe('user')
    expect(m.content).toContain('the summary')
    expect(m.content).toMatch(/compaction/i)
  })
})
