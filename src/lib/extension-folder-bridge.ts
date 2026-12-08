const CHUNK_BYTES = 96 * 1024;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

export interface ExtensionFolderSaveResult {
  fileName: string;
  folderName: string;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 24_576));
  }
  return btoa(binary);
}

function postSaveMessage(message: Record<string, unknown>) {
  window.postMessage(
    { source: 'gpt-watermark-page', ...message },
    window.location.origin,
  );
}

export async function saveImageThroughExtension(
  image: Blob,
  name: string,
): Promise<ExtensionFolderSaveResult> {
  if (image.size < 1 || image.size > MAX_IMAGE_BYTES) {
    throw new Error('The cleaned image is empty or over the 50 MB limit.');
  }

  const id = crypto.randomUUID();
  let timeout = 0;
  let removeResultListener = () => {};
  const resultPromise = new Promise<ExtensionFolderSaveResult>((resolve, reject) => {
    const handleResult = (event: MessageEvent) => {
      if (
        event.source !== window ||
        event.origin !== window.location.origin ||
        event.data?.source !== 'gpt-watermark-clipboard-extension' ||
        event.data?.type !== 'shared-folder-save-result' ||
        event.data.id !== id
      ) {
        return;
      }

      window.clearTimeout(timeout);
      window.removeEventListener('message', handleResult);
      removeResultListener = () => {};
      if (event.data.ok === true) {
        resolve({
          fileName: event.data.fileName,
          folderName: event.data.folderName,
        });
      } else {
        reject(new Error(event.data.message || 'The extension could not save the image.'));
      }
    };

    window.addEventListener('message', handleResult);
    removeResultListener = () => window.removeEventListener('message', handleResult);
    timeout = window.setTimeout(() => {
      window.removeEventListener('message', handleResult);
      removeResultListener = () => {};
      reject(new Error('The extension did not finish saving the image.'));
    }, 60_000);
  });

  try {
    postSaveMessage({
      type: 'shared-folder-save-begin',
      id,
      name,
      mime: image.type || 'image/png',
      size: image.size,
    });

    const bytes = new Uint8Array(await image.arrayBuffer());
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      postSaveMessage({
        type: 'shared-folder-save-chunk',
        id,
        data: bytesToBase64(bytes.subarray(offset, offset + CHUNK_BYTES)),
      });
    }
    postSaveMessage({
      type: 'shared-folder-save-finish',
      id,
    });
  } catch (error) {
    window.clearTimeout(timeout);
    removeResultListener();
    throw error;
  }
  return resultPromise;
}

export function requestSharedFolderSelection() {
  postSaveMessage({ type: 'request-shared-folder-picker' });
}
