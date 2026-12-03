const CACHE_DATABASE = 'gpt-watermark-processed-image';
const CACHE_STORE = 'results';
const LATEST_RESULT_KEY = 'latest';

interface ProcessedImageResult {
  fingerprint: string;
  scope: string;
  blob: Blob;
  removed: number;
}

function openCacheDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(CACHE_DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) {
        request.result.createObjectStore(CACHE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function fingerprintImage(file: File) {
  if (!globalThis.crypto?.subtle || typeof indexedDB === 'undefined') {
    throw new Error('This browser cannot remember cleaned images between visits.');
  }

  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export async function getCachedProcessedImage(fingerprint: string, scope: string) {
  const database = await openCacheDatabase();
  try {
    return await new Promise<ProcessedImageResult | null>((resolve, reject) => {
      const request = database
        .transaction(CACHE_STORE, 'readonly')
        .objectStore(CACHE_STORE)
        .get(LATEST_RESULT_KEY);
      request.onsuccess = () => {
        const result = request.result as Partial<ProcessedImageResult> | undefined;
        resolve(
          result &&
            result.fingerprint === fingerprint &&
            result.scope === scope &&
            result.blob instanceof Blob &&
            typeof result.removed === 'number' &&
            Number.isInteger(result.removed)
            ? {
                fingerprint: result.fingerprint,
                scope: result.scope,
                blob: result.blob,
                removed: result.removed,
              }
            : null,
        );
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export async function rememberProcessedImage(result: ProcessedImageResult) {
  const database = await openCacheDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(CACHE_STORE, 'readwrite');
      transaction.objectStore(CACHE_STORE).put(result, LATEST_RESULT_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}
