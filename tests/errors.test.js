import { describe, it, expect } from 'vitest'
import { friendlyError } from '../electron/agent/errors.js'

// The real payload TokenRa (a new-api gateway) returns when the account balance
// hits zero — the case that motivated this mapping.
const QUOTA_403 = 'HTTP 403 Forbidden: {"error":{"message":"用户额度不足, 剩余额度: ＄0.000000 ' +
  '(request id: 20260824180816)","type":"new_api_error","param":"","code":"insufficient_user_quota"}}'

describe('friendlyError', () => {
  it('explains an exhausted account balance in English', () => {
    const msg = friendlyError(new Error(QUOTA_403))
    expect(msg).toMatch(/out of credit/i)
    expect(msg).toMatch(/top up/i)
    expect(msg).not.toMatch(/^HTTP 403/)
  })

  it('keeps the provider text so the failure is still diagnosable', () => {
    expect(friendlyError(new Error(QUOTA_403))).toContain('用户额度不足')
  })

  it('unwraps the JSON message rather than dumping the whole envelope', () => {
    const msg = friendlyError(new Error(QUOTA_403))
    expect(msg).not.toContain('new_api_error')
    expect(msg).not.toContain('{"error"')
  })

  it('maps a rejected key and points at the base-URL mistake', () => {
    const msg = friendlyError(new Error('HTTP 401 Unauthorized: {"error":{"message":"Invalid token"}}'))
    expect(msg).toMatch(/rejected the API key/i)
    expect(msg).toMatch(/\/v1/)
  })

  it('maps rate limits, unknown models and server errors', () => {
    expect(friendlyError(new Error('HTTP 429 Too Many Requests: slow down'))).toMatch(/rate-limiting/i)
    expect(friendlyError(new Error('HTTP 404: model_not_found'), { model: 'ox-alpha' }))
      .toMatch(/does not recognise the model "ox-alpha"/i)
    expect(friendlyError(new Error('HTTP 502 Bad Gateway: upstream'))).toMatch(/server error/i)
  })

  it('tailors connection failures to the provider', () => {
    expect(friendlyError(new Error('fetch failed ECONNREFUSED'), { provider: 'ollama' }))
      .toMatch(/Could not reach Ollama/i)
    expect(friendlyError(new Error('fetch failed ECONNREFUSED'), { provider: 'openai-compat' }))
      .toMatch(/Could not reach the provider/i)
  })

  it('keeps the existing tools-unsupported guidance', () => {
    const msg = friendlyError(new Error('model does not support tools'), { model: 'qwythos' })
    expect(msg).toMatch(/can't use tools/i)
    expect(msg).toContain('qwythos')
  })

  it('passes unrecognised errors through untouched', () => {
    expect(friendlyError(new Error('something weird happened'))).toBe('something weird happened')
  })

  it('never returns an empty string', () => {
    for (const bad of [undefined, null, new Error(''), '']) {
      expect(friendlyError(bad).length).toBeGreaterThan(0)
    }
  })
})
