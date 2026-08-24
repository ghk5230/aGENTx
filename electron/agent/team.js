// Agent Team: N independent role-based analysts investigate a problem with
// read-only tools, then a team-lead pass synthesizes their reports into one
// streamed answer. Mutating tools are never exposed to team members.
import os from 'node:os'
import { TOOL_DEFS, READ_ONLY_TOOLS, executeTool } from './tools.js'
import { PROVIDERS, CONFIG_KEYS } from './loop.js'
import { friendlyError } from './errors.js'

const ROLES = [
  ['Architect', 'system design, structure, and long-term maintainability'],
  ['Bug Hunter', 'finding defects, race conditions, and broken edge cases'],
  ['Security Auditor', 'vulnerabilities, unsafe input handling, and data exposure'],
  ['Performance Analyst', 'speed, memory use, and scalability concerns'],
  ['Simplicity Advocate', 'reducing complexity and questioning unnecessary abstraction'],
  ['Test Engineer', 'verifiability, test coverage, and reproduction steps'],
  ['Edge-Case Analyst', 'unusual inputs, failure modes, and error handling'],
  ['DX Reviewer', 'developer experience, API ergonomics, and documentation'],
  ["Devil's Advocate", 'challenging assumptions and arguing the strongest opposing view'],
  ['Pragmatic Shipper', 'the fastest acceptable path to a working solution'],
]

const READ_TOOLS = TOOL_DEFS.filter((t) => READ_ONLY_TOOLS.has(t.name))
const MEMBER_MAX_ROUNDS = 8

const memberSystem = (m, size, session) => `You are "${m.role}", one of ${size} independent analysts on an agent team investigating a problem.
Your focus: ${m.focus}.

Environment:
- Working directory: ${session.cwd}
- OS: Windows ${os.release()}

You have READ-ONLY tools (read_file, list_dir, glob, grep) to investigate the workspace. You cannot modify anything.
Investigate only as much as needed (a handful of tool calls), then STOP calling tools and write your final report in exactly this shape:

FINDINGS: what you discovered (cite file paths when relevant)
RISKS: what could go wrong
RECOMMENDATION: your concrete, specific advice

Stay within your focus — other analysts cover other angles. Under 300 words. Your report goes to the team lead, not the user.`

const leadSystem = (size, session) => `You are the team lead of ${size} analysts who each investigated the user's problem from a different angle.
Working directory: ${session.cwd} (Windows).
Synthesize their reports into ONE answer for the user:
1. Consensus — what the team agrees on.
2. Disagreements or tensions — attribute them by role, and give your ruling.
3. Recommendation — a clear, concrete, actionable plan.
Do not merely list the reports; integrate them. Be concise.`

function synthesisPrompt(problem, reports) {
  const body = reports.map((r) => `## ${r.role}\n${r.report}`).join('\n\n')
  return `The problem under investigation:\n${problem}\n\nThe team's reports:\n\n${body}`
}

// Runs fn over items with at most `limit` in flight; preserves order of results.
async function runPool(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return results
}

async function runMember({ member, size, problem, provider, config, session, emit, signal, addUsage }) {
  const system = memberSystem(member, size, session)
  const messages = [{ role: 'user', content: problem }]
  let lastText = ''
  for (let i = 0; i < MEMBER_MAX_ROUNDS; i++) {
    let text = ''
    let calls = []
    const gen = provider.chat({ messages, tools: READ_TOOLS, model: session.model, system, config, signal })
    for await (const ev of gen) {
      if (ev.type === 'text') text += ev.text
      else if (ev.type === 'tool_calls') calls = ev.calls.filter((c) => c.name)
      else if (ev.type === 'usage') addUsage(ev)
    }
    if (text) lastText = text
    messages.push({ role: 'assistant', content: text, toolCalls: calls })
    if (!calls.length) break
    for (const call of calls) {
      emit({ type: 'team_agent_tool', agentId: member.agentId, name: call.name })
      let result
      if (!READ_ONLY_TOOLS.has(call.name)) {
        result = { ok: false, output: 'Team analysts have read-only access. Finish your written report instead.' }
      } else {
        try {
          result = await executeTool(call.name, call.args || {}, session.cwd, signal)
        } catch (err) {
          result = { ok: false, output: `Error: ${err?.message || err}` }
        }
      }
      messages.push({ role: 'tool', toolCallId: call.id, toolName: call.name, content: result.output })
    }
  }
  return lastText || '(no report produced)'
}

export async function runTeamTurn(ctx) {
  const { session, settings, emit, signal, save } = ctx
  const provider = PROVIDERS[session.provider]
  if (!provider || !session.model) {
    emit({ type: 'error', message: !provider ? `Unknown provider: ${session.provider}` : 'No model selected.' })
    emit({ type: 'turn_end' })
    return
  }
  const config = settings[CONFIG_KEYS[session.provider]]
  const size = Math.min(Math.max(settings.teamSize || 4, 2), 10)
  const problem = session.messages[session.messages.length - 1]?.content || ''

  emit({ type: 'turn_start' })
  try {
    const members = ROLES.slice(0, size).map(([role, focus], i) => ({ agentId: `agent_${i}`, role, focus }))
    emit({ type: 'team_start', size, members: members.map(({ agentId, role }) => ({ agentId, role })) })

    const addUsage = (u) => {
      session.usage.input += u.input
      session.usage.output += u.output
      emit({ type: 'usage', usage: session.usage })
    }

    // Ollama queues requests server-side; cloud endpoints can take real parallelism.
    const limit = session.provider === 'ollama' ? 2 : 4
    const reports = await runPool(members, limit, async (member) => {
      emit({ type: 'team_agent_start', agentId: member.agentId })
      try {
        const report = await runMember({ member, size, problem, provider, config, session, emit, signal, addUsage })
        emit({ type: 'team_agent_end', agentId: member.agentId, ok: true, report })
        return { role: member.role, report }
      } catch (err) {
        if (signal.aborted) throw err
        const report = `(${member.role} failed: ${err?.message || err})`
        emit({ type: 'team_agent_end', agentId: member.agentId, ok: false, report })
        return { role: member.role, report }
      }
    })

    emit({ type: 'team_synthesis_start' })
    let text = ''
    const gen = provider.chat({
      messages: [{ role: 'user', content: synthesisPrompt(problem, reports) }],
      tools: [],
      model: session.model,
      system: leadSystem(size, session),
      config,
      signal,
    })
    for await (const ev of gen) {
      if (ev.type === 'text') {
        text += ev.text
        emit({ type: 'text_delta', text: ev.text })
      } else if (ev.type === 'meta') {
        emit({ type: 'model_info', model: ev.model })
      } else if (ev.type === 'usage') {
        // The synthesis call is the best context-fill signal for a team turn.
        session.usage.input += ev.input
        session.usage.output += ev.output
        const context = ev.input + ev.output
        session.lastContext = { ...(session.lastContext || {}), agent: context }
        emit({ type: 'usage', usage: session.usage, context })
      }
    }

    const message = { role: 'assistant', content: text, toolCalls: [], team: { size, members: reports } }
    session.messages.push(message)
    emit({ type: 'assistant_message', message })
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted) {
      emit({ type: 'error', message: 'Cancelled.', cancelled: true })
    } else {
      emit({ type: 'error', message: friendlyError(err, { model: session.model, provider: session.provider }) })
    }
  } finally {
    session.updatedAt = Date.now()
    save()
    emit({ type: 'turn_end' })
  }
}
