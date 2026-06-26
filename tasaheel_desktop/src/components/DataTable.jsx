export default function DataTable({ columns, data, emptyMessage = 'لا توجد بيانات', getRowTitle, wide = false }) {
  return (
    <div className={`max-w-full rounded-xl border border-slate-700/50 ${wide ? 'overflow-x-auto overscroll-x-contain' : 'overflow-x-auto'}`}>
      <table className={`text-sm text-slate-200 ${wide ? 'w-max min-w-full' : 'w-full'}`}>
        <thead>
          <tr className="border-b border-slate-700 bg-slate-800/60">
            {columns.map((col) => (
              <th key={col.key} className={`text-right p-3 font-medium text-slate-300 ${col.headerClassName || ''}`}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
            {data.map((row, i) => (
            <tr
              key={row.id ?? i}
              className="group border-b border-slate-800 hover:bg-slate-800/30 transition-colors"
              title={typeof getRowTitle === 'function' ? (getRowTitle(row) || '') : undefined}
            >
              {columns.map((col) => (
                <td key={col.key} className={`p-3 ${col.cellClassName || ''}`}>
                  {col.render ? col.render(row[col.key], row) : row[col.key] ?? '-'}
                </td>
              ))}
            </tr>
          ))}
          {(!data || data.length === 0) && (
            <tr>
              <td colSpan={columns.length} className="p-8 text-center text-slate-400">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
