const APP_URL_PATTERNS = [
  'https://gpt-watermark.vercel.app/*',
  'http://localhost:3000/*',
];
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const CHUNK_BYTES = 96 * 1024;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

const statusElement = document.getElementById('status');
const allowClipboardButton = document.getElementById('allow-clipboard');
const toggleButton = document.getElementById('toggle');
const checkButton = document.getElementById('check');
const folderNameElement = document.getElementById('folder-name');
const chooseFolderButton = document.getElementById('choose-folder');
const autoSaveButton = document.getElementById('auto-save');

let monitoring = true;
let stateReady = false;
let clipboardPermissionGranted = false;
let lastClipboardSignature = '';
let pendingImage = null;
let sendingImage = false;
let retryAfter = 0;
let activeTransfer = null;
let autoSaveEnabled = false;
let sharedFolderName = '';

function showStatus(message, isError = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle('error', isError);
}

function updateToggle() {
  toggleButton.textContent = monitoring ? 'Pause' : 'Resume';
}

function updateFolderSettings(folderName) {
  sharedFolderName = folderName || '';
  folderNameElement.textContent = sharedFolderName || 'No save folder selected';
  autoSaveButton.textContent = `Auto-save ${autoSaveEnabled ? 'On' : 'Off'}`;
  autoSaveButton.setAttribute('aria-pressed', String(autoSaveEnabled));
}

function extensionForMime(mime) {
  return mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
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
    showStatus('Open the cleaner tab');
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
        () => reject(new Error('Cleaner tab did not respond')),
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
        finish(new Error('Cleaner tab closed'));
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

async function sendPendingImage() {
  if (!stateReady || sendingImage || !pendingImage || Date.now() < retryAfter) return;
  sendingImage = true;
  const imageToSend = pendingImage;
  try {
    showStatus('Sending image…');
    const sent = await sendImage(imageToSend.image, imageToSend.signature);
    if (sent === 'ignored') {
      retryAfter = Date.now() + 1000;
      showStatus('Turn on auto-paste');
      return;
    }
    if (!sent) {
      retryAfter = Date.now() + 1500;
      return;
    }

    if (pendingImage === imageToSend) pendingImage = null;
    retryAfter = 0;
    lastClipboardSignature = imageToSend.signature;
    showStatus('Image sent');
    try {
      await chrome.storage.local.set({
        lastProcessedClipboardSignature: imageToSend.signature,
      });
    } catch (error) {
      showStatus(
        error instanceof Error
          ? `Image sent, but its clipboard state could not be saved: ${error.message}`
          : 'Image sent, but its clipboard state could not be saved.',
        true,
      );
    }
  } catch (error) {
    retryAfter = Date.now() + 5000;
    showStatus(
      error instanceof Error
        ? `Clipboard transfer failed: ${error.message}`
        : 'Clipboard transfer failed.',
      true,
    );
  } finally {
    sendingImage = false;
    if (pendingImage && pendingImage !== imageToSend && Date.now() >= retryAfter) {
      void sendPendingImage();
    }
  }
}

function queueClipboardImage(image, signature) {
  if (signature === lastClipboardSignature || signature === pendingImage?.signature) return;
  pendingImage = { image, signature };
  void sendPendingImage();
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function handleClipboardMessage(message) {
  if (message?.type === 'clipboard-error') {
    showStatus(message.message || 'Background clipboard access failed.', true);
    return;
  }
  if (message?.type === 'clipboard-empty') {
    if (!pendingImage) showStatus('No image found');
    return;
  }

  if (message?.type === 'image-begin') {
    if (
      typeof message.id !== 'string' ||
      !IMAGE_TYPES.has(message.mime) ||
      !Number.isSafeInteger(message.size) ||
      message.size < 1 ||
      message.size > MAX_IMAGE_BYTES ||
      typeof message.signature !== 'string'
    ) {
      activeTransfer = null;
      showStatus('Invalid image transfer', true);
      return;
    }
    activeTransfer = {
      id: message.id,
      mime: message.mime,
      signature: message.signature,
      expectedSize: message.size,
      receivedSize: 0,
      parts: [],
    };
    return;
  }

  if (!activeTransfer || message?.id !== activeTransfer.id) return;
  if (message.type === 'image-chunk') {
    if (typeof message.data !== 'string' || message.data.length > 200_000) {
      activeTransfer = null;
      showStatus('Invalid image data', true);
      return;
    }
    const bytes = decodeBase64(message.data);
    activeTransfer.receivedSize += bytes.byteLength;
    if (activeTransfer.receivedSize > activeTransfer.expectedSize) {
      activeTransfer = null;
      showStatus('Image size mismatch', true);
      return;
    }
    activeTransfer.parts.push(bytes);
    return;
  }

  if (message.type === 'image-finish') {
    const transfer = activeTransfer;
    activeTransfer = null;
    if (transfer.receivedSize !== transfer.expectedSize) {
      showStatus('Image transfer incomplete', true);
      return;
    }
    queueClipboardImage(new Blob(transfer.parts, { type: transfer.mime }), transfer.signature);
  }
}

const clipboardPort = chrome.runtime.connect({ name: 'clipboard-sidepanel' });
clipboardPort.onMessage.addListener(handleClipboardMessage);
clipboardPort.onMessage.addListener((message) => {
  if (message?.type === 'folder-picker-request') {
    showStatus('Choose a folder below');
  }
});

chooseFolderButton.addEventListener('click', async () => {
  if (typeof window.showDirectoryPicker !== 'function') {
    showStatus('Folder selection is not supported in this browser.', true);
    return;
  }

  try {
    const folder = await window.showDirectoryPicker({ mode: 'readwrite' });
    const currentPermission = await folder.queryPermission({ mode: 'readwrite' });
    const permission = currentPermission === 'granted'
      ? currentPermission
      : await folder.requestPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      throw new Error('Folder access was not granted.');
    }
    await gptWatermarkFolderStorage.storeFolder(folder);
    await chrome.storage.local.set({
      sharedDownloadFolderName: folder.name,
      sharedFolderRevision: Date.now(),
    });
    updateFolderSettings(folder.name);
    showStatus('Save folder selected');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    showStatus(
      error instanceof Error ? error.message : 'Could not select the save folder.',
      true,
    );
  }
});

autoSaveButton.addEventListener('click', async () => {
  const nextEnabled = !autoSaveEnabled;
  try {
    await chrome.storage.local.set({ autoSaveEnabled: nextEnabled });
  } catch (error) {
    showStatus(
      error instanceof Error ? `Could not save auto-save setting: ${error.message}` : 'Could not save auto-save setting.',
      true,
    );
  }
});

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
      ? 'Monitoring'
      : 'Paused',
  );
  if (monitoring) void sendPendingImage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.autoPasteEnabledV2) {
    monitoring = changes.autoPasteEnabledV2.newValue === true;
    updateToggle();
    showStatus(
      clipboardPermissionGranted
        ? monitoring ? 'Monitoring' : 'Paused'
        : 'Allow clipboard access to send copied images',
    );
    if (monitoring) void sendPendingImage();
  }
  if (changes.sharedDownloadFolderName) {
    updateFolderSettings(changes.sharedDownloadFolderName.newValue || '');
  }
  if (changes.autoSaveEnabled) {
    autoSaveEnabled = changes.autoSaveEnabled.newValue === true;
    updateFolderSettings(sharedFolderName);
  }
});

checkButton.addEventListener('click', () => {
  if (!clipboardPermissionGranted) {
    allowClipboardButton.hidden = false;
    showStatus('Allow clipboard access before checking for images');
    return;
  }
  showStatus('Checking…');
  clipboardPort.postMessage({ type: 'check' });
});

allowClipboardButton.addEventListener('click', async () => {
  allowClipboardButton.disabled = true;
  try {
    const granted = await chrome.permissions.request({
      permissions: ['clipboardRead'],
    });
    if (!granted) {
      showStatus('Clipboard access was not allowed', true);
      return;
    }

    clipboardPermissionGranted = true;
    allowClipboardButton.hidden = true;
    clipboardPort.postMessage({ type: 'ready', enabled: monitoring });
    clipboardPort.postMessage({ type: 'check' });
    showStatus(monitoring ? 'Clipboard access allowed. Monitoring' : 'Clipboard access allowed. Paused');
  } catch (error) {
    showStatus(
      error instanceof Error
        ? `Could not request clipboard access: ${error.message}`
        : 'Could not request clipboard access.',
      true,
    );
  } finally {
    allowClipboardButton.disabled = false;
  }
});

chrome.permissions.onRemoved.addListener((permissions) => {
  if (!permissions.permissions?.includes('clipboardRead')) return;
  clipboardPermissionGranted = false;
  allowClipboardButton.hidden = false;
  clipboardPort.postMessage({ type: 'permission-revoked' });
  showStatus('Clipboard access was removed. Allow access to send images', true);
});

void chrome.storage.local
  .get([
    'lastProcessedClipboardSignature',
    'autoPasteEnabledV2',
    'sharedDownloadFolderName',
    'autoSaveEnabled',
  ])
  .then(async (saved) => {
    lastClipboardSignature = saved.lastProcessedClipboardSignature || '';
    monitoring = saved.autoPasteEnabledV2 !== false;
    autoSaveEnabled = saved.autoSaveEnabled === true;
    updateToggle();
    updateFolderSettings(saved.sharedDownloadFolderName || '');
    stateReady = true;
    clipboardPermissionGranted = await chrome.permissions.contains({
      permissions: ['clipboardRead'],
    });
    allowClipboardButton.hidden = clipboardPermissionGranted;
    if (clipboardPermissionGranted) {
      showStatus(monitoring ? 'Monitoring' : 'Paused');
      clipboardPort.postMessage({ type: 'ready', enabled: monitoring });
    } else {
      showStatus('Allow clipboard access to send copied images');
    }
  })
  .catch((error) => {
    showStatus(
      error instanceof Error
        ? `Could not load extension state: ${error.message}`
        : 'Could not load extension state.',
      true,
    );
  });

window.setInterval(() => {
  clipboardPort.postMessage({ type: 'heartbeat' });
}, 20_000);

window.setInterval(() => {
  if (monitoring && pendingImage) void sendPendingImage();
}, 1500);
