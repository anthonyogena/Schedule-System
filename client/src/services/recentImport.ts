// Remembers the import batch committed in this browser session so the inline
// "Recent Import" card can scope itself to it. Cleared on logout.
// Uses sessionStorage (per-tab) and is keyed by user id so a shared machine
// never leaks one registrar's batch to another.

const KEY_PREFIX = 'ss_recent_import_';

function key(userId: number) {
  return `${KEY_PREFIX}${userId}`;
}

export function rememberImportBatch(userId: number, batchId: number) {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(key(userId), String(batchId));
}

export function recentImportBatchId(userId: number): number | null {
  if (typeof sessionStorage === 'undefined') return null;
  const parsed = Number(sessionStorage.getItem(key(userId)));
  return Number.isInteger(parsed) ? parsed : null;
}

export function clearRecentImportBatch(userId?: number) {
  if (typeof sessionStorage === 'undefined') return;
  if (userId != null) {
    sessionStorage.removeItem(key(userId));
    return;
  }
  // Logout clears every user's key in this tab.
  for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
    const storedKey = sessionStorage.key(i);
    if (storedKey?.startsWith(KEY_PREFIX)) sessionStorage.removeItem(storedKey);
  }
}
