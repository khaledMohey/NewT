/**
 * Splits treasury expense rows from the ones that only mirror a request expense.
 * Matched by request id in the notes and equal amount, one row per expense.
 */
const excludeRequestExpenseRows = (treasuryRows, requestExpenses) => {
  const rows = [...treasuryRows]
  const unmatched = []
  requestExpenses.forEach((e) => {
    const i = rows.findIndex((t) => e.request_id
      && String(t.notes || '').includes(`/${e.request_id}`)
      && Math.abs(Number(t.amount || 0) - Number(e.amount || 0)) <= 0.02)
    if (i >= 0) rows.splice(i, 1)
    else unmatched.push(e)
  })
  return { rows, unmatched }
}

export { excludeRequestExpenseRows }
