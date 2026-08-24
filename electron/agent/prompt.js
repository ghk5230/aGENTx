// Prompt assembly shared by the Chat and Agent runners. PURE (no electron, no
// network) and imported by both, so neither runner has to import the other —
// loop.js <-> chat.js would otherwise be a cycle.

const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

// Expands a stored message into plain text for providers: the user's text followed
// by clearly delimited attachment sections. Read errors and truncation are stated
// in-band so the model never silently reasons over a partial file.
export function expandChatContent(m) {
  if (!m.attachments?.length) return m.content
  const parts = [m.content || '(no message text)', '', 'Attached files:']
  for (const a of m.attachments) {
    parts.push('', `===== FILE: ${a.name} (${a.mime}, ${fmtSize(a.size || 0)}) =====`)
    if (a.error) parts.push(`[file could not be read: ${a.error}]`)
    else parts.push(a.text || '(empty file)')
    if (a.truncated) parts.push(`[NOTE: file content truncated at 1 MB — the text above is incomplete]`)
    parts.push(`===== END FILE: ${a.name} =====`)
  }
  return parts.join('\n')
}
