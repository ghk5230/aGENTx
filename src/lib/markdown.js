import { marked } from 'marked'
import DOMPurify from 'dompurify'
import hljs from 'highlight.js'

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

marked.setOptions({ gfm: true, breaks: true })
marked.use({
  renderer: {
    code(token) {
      const text = token?.text ?? ''
      const lang = token?.lang || ''
      let html
      try {
        if (lang && hljs.getLanguage(lang)) html = hljs.highlight(text, { language: lang }).value
        else if (text.length < 8000) html = hljs.highlightAuto(text).value
        else html = escapeHtml(text)
      } catch {
        html = escapeHtml(text)
      }
      const label = lang ? `<div class="code-lang">${escapeHtml(lang)}</div>` : ''
      return `<div class="code-block">${label}<pre><code class="hljs">${html}</code></pre></div>`
    },
  },
})

export function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text || ''))
}
