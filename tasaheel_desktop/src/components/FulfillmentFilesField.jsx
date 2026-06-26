import {
  FULFILLMENT_FILE_ACCEPT,
  isFulfillmentPdf,
  readFilesAsDataUrls,
} from '../utils/fulfillmentFiles'

export default function FulfillmentFilesField({
  files = [],
  onAdd,
  onRemove,
  hint = 'يمكنك رفع أكثر من صورة أو PDF',
  className = '',
}) {
  const handleChange = async (e) => {
    const selected = Array.from(e.target.files || [])
    e.target.value = ''
    if (!selected.length || !onAdd) return
    const results = await readFilesAsDataUrls(selected)
    if (results.length) onAdd(results)
  }

  return (
    <div className={`flex-1 min-w-[200px] ${className}`.trim()}>
      <input
        type="file"
        accept={FULFILLMENT_FILE_ACCEPT}
        multiple
        onChange={handleChange}
        className="w-full px-3 py-1.5 rounded-lg bg-slate-700/50 border border-slate-600/50 text-white text-sm file:mr-2 file:rounded file:border-0 file:bg-cyan-600 file:px-2 file:py-1 file:text-white file:text-xs file:cursor-pointer"
      />
      {hint ? <p className="text-slate-500 text-xs mt-1">{hint}</p> : null}
      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {files.map((src, idx) => (
            <div key={`${idx}-${String(src).slice(0, 24)}`} className="relative">
              {isFulfillmentPdf(src) ? (
                <a
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center rounded-lg min-h-[5rem] min-w-[5rem] px-2 border border-slate-600/50 bg-slate-700/60 text-cyan-300 text-xs font-medium hover:bg-slate-700"
                  title="اضغط لفتح PDF"
                >
                  PDF {idx + 1}
                </a>
              ) : (
                <a
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block cursor-pointer"
                  title="اضغط لفتح الصورة"
                >
                  <img
                    src={src}
                    alt={`ملف ${idx + 1}`}
                    className="rounded-lg max-h-20 object-cover border border-slate-600/50 hover:opacity-90"
                  />
                </a>
              )}
              {onRemove ? (
                <button
                  type="button"
                  onClick={() => onRemove(idx)}
                  className="absolute -top-1 -right-1 bg-rose-500 text-white rounded-full w-5 h-5 text-xs leading-none hover:bg-rose-600"
                  aria-label="حذف الملف"
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
