import { normalizeNotesLog } from '../utils/timestampedNotes'

const formatAt = (iso) => {
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return String(iso || '')
    return d.toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return String(iso || '')
  }
}

/**
 * عرض سجل ملاحظات بتاريخ ثابت + مسودة للملاحظة التالية (تُدمج عند حفظ الطلب من الـ parent).
 */
export default function TimestampedNotesBlock({
  label = 'ملاحظات',
  entries = [],
  draftValue = '',
  onDraftChange,
  onRemoveNote,
  disabled,
  removeDisabled,
  hint = 'تُسجَّل الملاحظات الجديدة عند حفظ الطلب مع تاريخ ووقت لا يتغيران بعد ذلك.',
}) {
  const list = [...normalizeNotesLog(entries)].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()
  )

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-slate-400 mb-1">{label}</label>
      {list.length > 0 && (
        <ul className="space-y-2 mb-2 max-h-52 overflow-y-auto rounded-xl border border-slate-600/50 bg-slate-900/40 p-3">
          {list.map((n) => (
            <li key={n.id} className="text-sm border-b border-slate-700/50 pb-2 last:border-0 last:pb-0">
              <div className="flex justify-between gap-2 items-start">
                <div className="flex-1 whitespace-pre-wrap text-slate-200">{n.text}</div>
                <button
                  type="button"
                  disabled={disabled || removeDisabled}
                  onClick={() => onRemoveNote?.(n.id)}
                  className="shrink-0 text-xs text-rose-400 hover:text-rose-300 hover:underline disabled:opacity-40"
                >
                  حذف
                </button>
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {formatAt(n.at)}
                {n.by ? ` · ${n.by}` : ''}
              </div>
            </li>
          ))}
        </ul>
      )}
      <textarea
        value={draftValue}
        onChange={(e) => onDraftChange?.(e.target.value)}
        disabled={disabled}
        rows={3}
        placeholder="اكتب ملاحظة جديدة هنا (تُضاف مع تاريخ الحفظ عند حفظ الطلب)"
        className="w-full px-4 py-2 rounded-xl bg-slate-700/50 border border-slate-600/50 text-white placeholder:text-slate-500"
      />
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}
