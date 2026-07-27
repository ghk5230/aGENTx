import { useMemo } from 'react'
import { diffLines } from 'diff'

function DiffView({ oldText, newText }) {
  const rows = useMemo(() => {
    const parts = diffLines(oldText || '', newText || '')
    const out = []
    let total = 0
    for (const part of parts) {
      if (total > 500) { out.push({ type: 'note', text: '… diff truncated …' }); break }
      const lines = part.value.replace(/\n$/, '').split('\n')
      const type = part.added ? 'add' : part.removed ? 'del' : 'ctx'
      if (type === 'ctx' && lines.length > 8) {
        for (const l of lines.slice(0, 3)) out.push({ type, text: l })
        out.push({ type: 'note', text: `… ${lines.length - 6} unchanged lines …` })
        for (const l of lines.slice(-3)) out.push({ type, text: l })
        total += 7
      } else {
        for (const l of lines) out.push({ type, text: l })
        total += lines.length
      }
    }
    return out
  }, [oldText, newText])

  return (
    <pre className="diff">
      {rows.map((r, i) => (
        <div key={i} className={`diff-line ${r.type}`}>
          <span className="diff-sign">{r.type === 'add' ? '+' : r.type === 'del' ? '-' : ' '}</span>
          {r.text}
        </div>
      ))}
    </pre>
  )
}

const TITLES = { run_command: 'Run this command?', write_file: 'Write this file?', edit_file: 'Apply this edit?' }

export default function PermissionModal({ request, onRespond }) {
  const { name, args = {}, preview } = request
  return (
    <div className="overlay">
      <div className="modal permission">
        <div className="modal-title">
          {TITLES[name] || `Allow ${name}?`}
          {preview?.path && <span className="modal-path">{preview.path}</span>}
          {preview?.kind === 'command' && preview.shell && (
            <span className="modal-path">{preview.shell}</span>
          )}
        </div>
        <div className="modal-body">
          {preview?.kind === 'command' && <pre className="cmd-preview">{preview.command}</pre>}
          {preview?.kind === 'diff' && <DiffView oldText={preview.oldText} newText={preview.newText} />}
          {preview?.kind === 'text' && <pre className="cmd-preview">{preview.text}</pre>}
          {!preview && <pre className="cmd-preview">{JSON.stringify(args, null, 2)}</pre>}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => onRespond('deny')}>Deny</button>
          <button className="btn subtle" onClick={() => onRespond('allow-always')}
            title="Scoped to this session — commands must match exactly; file edits are allowed only for this file">
            {name === 'run_command' ? 'Always allow this exact command'
              : name === 'write_file' || name === 'edit_file' ? 'Always allow edits to this file'
              : `Always allow ${name}`} (this session)
          </button>
          <button className="btn primary" onClick={() => onRespond('allow')}>Allow once</button>
        </div>
      </div>
    </div>
  )
}
