const APP_URL_PATTERNS = [
  'https://gpt-watermark.vercel.app/*',
  'http://localhost:3000/*',
];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const CHUNK_BYTES = 96 * 1024;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const statusElement = document.getElementById('status');
const toggleButton = document.getElementById('toggle');
const checkButton = document.getElementById('check');

let monitoring = true;
let readingClipboard = false;
let stateReady = false;
let lastClipboardSignature = '';
let pendingImage = null;
let retryAfter = 0;

function showStatus(message, isError = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle('error', isError);
}

function updateToggle() {
  toggleButton.textContent = monitoring ? 'Pause monitoring' : 'Resume monitoring';
}

function extensionForMime(mime) {
  return mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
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

async function findCleanerTab() {
  const tabs = await chrome.tabs.query({ url: APP_URL_PATTERNS });
  return tabs
    .filter(
      (tab) =>
        Number.isInteger(tab.id) &&
        typeof tab.url === 'string' &&
        new URL(tab.url).pathname === '/',
    )
    .sort((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0))[0];
}

async function sendImage(image, signature) {
  const tab = await findCleanerTab();
  if (!tab?.id) {
    showStatus('Open GPT Watermark Clear in another tab. The copied image will wait here.');
    return false;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Could not connect to the cleaner tab: ${error.message}`
        : 'Could not connect to the cleaner tab.',
    );
  }

  const transferId = crypto.randomUUID();
  const port = chrome.tabs.connect(tab.id, { name: 'gpt-watermark-clipboard' });
  try {
    let outcome = 'received';
    await new Promise((resolve, reject) => {
      const timeout = window.setTimeout(
        () => reject(new Error('The cleaner page did not confirm the image. Make sure its upload area is ready.')),
        30_000,
      );
      let settled = false;

      const finish = (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (error) reject(error);
        else resolve();
      };

      port.onMessage.addListener((message) => {
        if (message?.id !== transferId) return;
        if (message.type === 'received') finish();
        if (message.type === 'ignored') {
          outcome = 'ignored';
          finish();
        }
        if (message.type === 'error') finish(new Error(message.message || 'Image transfer failed.'));
      });
      port.onDisconnect.addListener(() => {
        finish(new Error('The cleaner tab closed before receiving the image.'));
      });

      void (async () => {
        try {
          port.postMessage({
            type: 'begin',
            id: transferId,
            mime: image.type,
            name: `clipboard-image.${extensionForMime(image.type)}`,
            size: image.size,
            signature,
          });

          const bytes = new Uint8Array(await image.arrayBuffer());
          for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
            const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
            port.postMessage({
              type: 'chunk',
              id: transferId,
              data: bytesToBase64(chunk),
            });
          }
          port.postMessage({ type: 'finish', id: transferId });
        } catch (error) {
          finish(error instanceof Error ? error : new Error('Image transfer failed.'));
        }
      })();
    });
    return outcome;
  } finally {
    port.disconnect();
  }
}

async function pollClipboard(force = false) {
  if ((!monitoring && !force) || readingClipboard || !stateReady) return;
  readingClipboard = true;
  try {
    const items = await navigator.clipboard.read();
    let image = null;
    for (const item of items) {
      const mime = item.types.find((type) => IMAGE_TYPES.has(type));
      if (mime) {
        image = await item.getType(mime);
        break;
      }
    }

    if (image) {
      if (image.size > MAX_IMAGE_BYTES) {
        showStatus('This image is over the 50 MB limit and was not sent.', true);
        pendingImage = null;
        return;
      }
      const signature = await signatureFor(image);
      if (signature !== lastClipboardSignature) {
        lastClipboardSignature = signature;
        pendingImage = { image, signature };
      }
    }

    if (!pendingImage) {
      showStatus('Monitoring clipboard. Copy an image to send it to the open cleaner tab.');
      return;
    }
    if (Date.now() < retryAfter) return;

    showStatus('Sending copied image to GPT Watermark Clear…');
    const sent = await sendImage(pendingImage.image, pendingImage.signature);
    if (sent === 'ignored') {
      retryAfter = Date.now() + 1000;
      showStatus('Waiting for auto-paste to turn on in the cleaner tab.');
      return;
    }
    if (sent) {
      const processedSignature = pendingImage.signature;
      pendingImage = null;
      retryAfter = 0;
      lastClipboardSignature = processedSignature;
      showStatus('Image sent. The cleaner is processing it in the background tab.');
      try {
        await chrome.storage.local.set({
          lastProcessedClipboardSignature: processedSignature,
        });
      } catch (error) {
        showStatus(
          error instanceof Error
            ? `Image sent, but its clipboard state could not be saved: ${error.message}`
            : 'Image sent, but its clipboard state could not be saved.',
          true,
        );
      }
    }
  } catch (error) {
    retryAfter = Date.now() + 5000;
    showStatus(
      error instanceof Error
        ? `Clipboard access or transfer failed: ${error.message}`
        : 'Clipboard access or transfer failed. Check the extension permissions.',
      true,
    );
  } finally {
    readingClipboard = false;
  }
}

toggleButton.addEventListener('click', async () => {
  monitoring = !monitoring;
  updateToggle();
  try {
    await chrome.storage.local.set({ autoPasteEnabledV2: monitoring });
  } catch (error) {
    showStatus(
      error instanceof Error
        ? `Could not save auto-paste preference: ${error.message}`
        : 'Could not save auto-paste preference.',
      true,
    );
    return;
  }
  showStatus(
    monitoring
      ? 'Monitoring clipboard. Copy an image to send it to the open cleaner tab.'
      : 'Clipboard monitoring is paused.',
  );
  if (monitoring) void pollClipboard();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.autoPasteEnabledV2) return;
  monitoring = changes.autoPasteEnabledV2.newValue === true;
  updateToggle();
  showStatus(
    monitoring
      ? 'Monitoring clipboard. Copy an image to send it to the open cleaner tab.'
      : 'Clipboard monitoring is paused.',
  );
  if (monitoring) void pollClipboard();
});

checkButton.addEventListener('click', () => void pollClipboard(true));

void chrome.storage.local
  .get(['lastProcessedClipboardSignature', 'autoPasteEnabledV2'])
  .then((saved) => {
    lastClipboardSignature = saved.lastProcessedClipboardSignature || '';
    monitoring = saved.autoPasteEnabledV2 !== false;
    updateToggle();
    stateReady = true;
    void pollClipboard();
  })
  .catch((error) => {
    showStatus(
      error instanceof Error
        ? `Could not load extension state: ${error.message}`
        : 'Could not load extension state.',
      true,
    );
  });

window.setInterval(() => void pollClipboard(), 1500);
