/**
 * SpendRight AI — Pure undo history stack for safe scenario exploration.
 */

/**
 * Push a deep-enough immutable snapshot of the previous workspace state.
 * @param {any[]} history
 * @param {any} state
 * @param {number} maxDepth
 */
export function pushSnapshot(history, state, maxDepth = 15) {
  if (!state.constraints || !state.currentPlan) return history;
  const snapshot = {
    constraints: structuredClone(state.constraints),
    currentPlan: state.currentPlan,
    lastDiff: state.lastDiff,
    lastPushbackLabel: state.lastPushbackLabel,
    inspected: state.inspected,
  };
  const next = [...history, snapshot];
  return next.length > maxDepth ? next.slice(next.length - maxDepth) : next;
}

/**
 * Pop the most recent snapshot and return { snapshot, remainingHistory }.
 * @param {any[]} history
 */
export function popSnapshot(history) {
  if (!Array.isArray(history) || history.length === 0) {
    return { snapshot: null, remainingHistory: [] };
  }
  const remainingHistory = history.slice(0, -1);
  const snapshot = history[history.length - 1];
  return { snapshot, remainingHistory };
}
