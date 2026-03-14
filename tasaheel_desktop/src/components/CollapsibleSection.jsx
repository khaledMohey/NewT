import { useState } from 'react'

export default function CollapsibleSection({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="rounded-xl border border-slate-700/50 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 bg-slate-800/50 hover:bg-slate-700/50 text-right font-semibold text-cyan-200 border-b border-slate-700/50"
      >
        {title}
        <span className="text-slate-400">{open ? '▼' : '▶'}</span>
      </button>
      {open && <div className="p-4 bg-slate-900/30">{children}</div>}
    </div>
  )
}
