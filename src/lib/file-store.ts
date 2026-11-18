/**
 * Client-side file blob store for sandbox mode.
 *
 * In sandbox (mock) mode, uploaded files are not actually sent to a server.
 * Instead, we store the File/Blob in memory keyed by the mock file ID.
 * Preview/download then retrieve the blob from this store instead of
 * hitting a (non-existent) server endpoint.
 *
 * In production, this store is bypassed and files are fetched from FastAPI/R2.
 */

const store = new Map<string, { blob: Blob; name: string }>();

export function storeFileBlob(fileId: string, blob: Blob, name: string) {
  store.set(fileId, { blob, name });
}

export function getFileBlob(fileId: string): { blob: Blob; name: string } | null {
  return store.get(fileId) || null;
}

export function removeFileBlob(fileId: string) {
  store.delete(fileId);
}
