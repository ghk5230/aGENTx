// Turns raw provider failures into something a user can act on. PURE (no electron,
// no network) so every branch is unit-testable.
//
// ensureOk() throws `HTTP <status> <statusText>: <body>`, and providers relay whatever
// the server sent — which may be JSON, and may not be in English. Left alone that lands
// verbatim in the transcript, so the common failures are mapped here instead.

// Kept short: enough to identify the failure, not the whole payload.
const DETAIL_MAX = 200

const detailOf = (raw) => {
  // Prefer a JSON error message when there is one; fall back to the raw string.
  const m = raw.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)
  const text = (m ? m[1] : raw).replace(/\\"/g, '"').trim()
  return text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX)}…` : text
}

const withDetail = (msg, raw) => {
  const d = detailOf(raw)
  return d && d !== msg ? `${msg}\n\nProvider said: ${d}` : msg
}

export function friendlyError(err, { model, provider } = {}) {
  const raw = String(err?.message ?? err ?? '').trim()
  if (!raw) return 'The request failed for an unknown reason.'

  if (/does not support tools/i.test(raw)) {
    return `The model ${model ? `"${model}" ` : ''}can't use tools, which Agent mode requires. ` +
      'Pick a tool-capable model (e.g. qwen2.5-coder, llama3.1) — or use the Chat tab, which needs no tools.'
  }

  // Credit exhausted. Providers word this very differently; new-api-based gateways
  // answer 403 with insufficient_user_quota and a localized message.
  if (/insufficient_user_quota|insufficient_quota|额度不足|quota exceeded|billing|payment required|HTTP 402/i.test(raw)) {
    return withDetail(
      'The provider accepted your API key but refused the request: the account is out of credit. ' +
      'Top up on the provider\'s dashboard, or switch to another provider or a local Ollama model.',
      raw,
    )
  }

  if (/HTTP 401|invalid token|invalid api key|incorrect api key|unauthorized|authentication/i.test(raw)) {
    return withDetail(
      'The provider rejected the API key. Check the key and the base URL in Settings → Providers — ' +
      'the base URL should end at /v1, without /chat/completions.',
      raw,
    )
  }

  if (/HTTP 429|rate.?limit|too many requests/i.test(raw)) {
    return withDetail('The provider is rate-limiting this key. Wait a moment and try again.', raw)
  }

  if (/HTTP 404|model_not_found|no such model|unknown model/i.test(raw)) {
    return withDetail(
      `The provider does not recognise the model${model ? ` "${model}"` : ''}. ` +
      'Check the model id in Settings, or pick one from the model list in the composer.',
      raw,
    )
  }

  if (/HTTP 5\d\d/.test(raw)) {
    return withDetail('The provider had a server error. This is on their side — try again shortly.', raw)
  }

  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network/i.test(raw)) {
    const local = provider === 'ollama'
    return withDetail(
      local
        ? 'Could not reach Ollama. Start it from the Start menu and check the host in Settings.'
        : 'Could not reach the provider. Check your connection and the base URL in Settings.',
      raw,
    )
  }

  return raw
}
