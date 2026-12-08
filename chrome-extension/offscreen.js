const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const CHUNK_BYTES = 96 * 1024;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const port = chrome.runtime.connect({ name: 'clipboard-offscreen' });
let monitoring = false;
let readingClipboard = false;
let lastClipboardSignature = '';
let lastReadError = '';

function reportError(message) {
  if (message === lastReadError) return;
  lastReadError = message;
  port.postMessage({ type: 'clipboard-error', message });
}

async function signatureFor(image) {
  const middle = Math.floor(image.size / 2);
  const sample = new Blob([
    image.slice(0, 4096),
    image.slice(Math.max(0, middle - 2048), middle + 2048),
    image.slice(-4096),
  ]);
  const digest = await crypto.subtle.digest('SHA-256', await sample.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `${image.type}:${image.size}:${hex}`;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 24_576) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 24_576));
  }
  return btoa(binary);
}

async function readClipboard(reportEmpty = false) {
  if (readingClipboard) return;
  readingClipboard = true;
  let timeout;
  try {
    const items = await Promise.race([
      navigator.clipboard.read(),
      new Promise((_, reject) => {
        timeout = window.setTimeout(
          () => reject(new Error('Clipboard check timed out. Copy the image again and retry.')),
          5000,
        );
      }),
    ]);
    let image = null;
    for (const item of items) {
      const mime = item.types.find((type) => IMAGE_TYPES.has(type));
      if (mime) {
        image = await item.getType(mime);
        break;
      }
    }

    if (!image) {
      lastReadError = '';
      if (reportEmpty) port.postMessage({ type: 'clipboard-empty' });
      return;
    }
    if (image.size > MAX_IMAGE_BYTES) {
      reportError('This image is over the 50 MB limit and was not sent.');
      return;
    }

    const signature = await signatureFor(image);
    if (signature === lastClipboardSignature) return;

    const id = crypto.randomUUID();
    const bytes = new Uint8Array(await image.arrayBuffer());
    port.postMessage({
      type: 'image-begin',
      id,
      mime: image.type,
      size: image.size,
      signature,
    });
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      port.postMessage({
        type: 'image-chunk',
        id,
        data: bytesToBase64(bytes.subarray(offset, offset + CHUNK_BYTES)),
      });
    }
    port.postMessage({ type: 'image-finish', id });
    lastClipboardSignature = signature;
    lastReadError = '';
  } catch (error) {
    reportError(
      error instanceof Error
        ? `Clipboard access failed: ${error.message}`
        : 'Clipboard access failed. Check the extension clipboard permission.',
    );
  } finally {
    window.clearTimeout(timeout);
    readingClipboard = false;
  }
}

port.onMessage.addListener((message) => {
  if (message?.type === 'monitor' && typeof message.enabled === 'boolean') {
    monitoring = message.enabled;
    if (monitoring) void readClipboard();
  } else if (message?.type === 'check') {
    void readClipboard(true);
  }
});

window.setInterval(() => {
  if (monitoring) void readClipboard();
}, 1500);
