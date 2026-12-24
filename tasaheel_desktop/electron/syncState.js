// Decides what a sync cycle has to download. Kept in memory only, so every app start pulls everything.
const FULL_PULL_EVERY_MS = 60 * 60 * 1000 // safety net: reconcile everything at least hourly

function createPullPlanner(now = () => Date.now()) {
  let last = null // { key, cursor, fullAt }

  return async function plan({ key, hasPendingWrites, force, fetchState }) {
    const usable = last && last.key === key && now() - last.fullAt < FULL_PULL_EVERY_MS
    let state = null
    try {
      state = await fetchState(usable ? last.cursor : null)
    } catch {
      // Old server or network trouble: behave as before and pull everything.
    }
    const full = force || hasPendingWrites || !usable || !state || state.full !== false
    const changed = new Set(full ? [] : state.changed)
    return {
      full,
      wants: (group) => full || changed.has(group),
      // Call only when every wanted pull succeeded; otherwise the next cycle asks for the same changes again.
      commit() {
        if (state && state.cursor != null) last = { key, cursor: state.cursor, fullAt: full ? now() : last.fullAt }
        else last = null
      },
    }
  }
}

module.exports = { createPullPlanner, FULL_PULL_EVERY_MS }
