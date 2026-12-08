chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('Could not enable the extension side panel.', error));
});

const OFFSCREEN_PATH = 'offscreen.html';
const FOLDER_DATABASE = 'gpt-watermark-extension';
const FOLDER_STORE = 'settings';
const FOLDER_KEY = 'shared-download-folder';
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_APP_ORIGINS = new Set([
  'https://gpt-watermark.vercel.app',
  'http://localhost:3000',
]);
let sidePanelPort = null;
let offscreenPort = null;
let monitoringEnabled = true;
let creatingOffscreen = null;
let pendingClipboardChecks = 0;
let pendingFolderPickerRequest = false;

function openFolderDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(FOLDER_DATABASE, 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getSelectedFolder() {
  const database = await openFolderDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(FOLDER_STORE, 'readonly')
        .objectStore(FOLDER_STORE)
        .get(FOLDER_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function unusedFileName(folder, name) {
  const extensionIndex = name.lastIndexOf('.');
  const base = extensionIndex > 0 ? name.slice(0, extensionIndex) : name;
  const extension = extensionIndex > 0 ? name.slice(extensionIndex) : '';
  for (let index = 0; index < 1000; index += 1) {
    const candidate = index === 0 ? name : `${base} (${index})${extension}`;
    try {
      await folder.getFileHandle(candidate);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        return candidate;
      }
      throw error;
    }
  }
  throw new Error('Could not find an unused file name.');
}

async function saveCleanedImage({ name, mime, parts }) {
  const folder = await getSelectedFolder();
  if (!folder) throw new Error('Choose a save folder in the extension first.');
  if (folder.queryPermission && await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new Error('Folder access expired. Choose the folder again in the extension.');
  }

  const safeName = name
    .split(/[\\/]/)
    .pop()
    .replace(/[<>:"|?*\u0000-\u001f]/g, '_')
    .trim();
  if (!safeName) throw new Error('The image file name is invalid.');

  const fileName = await unusedFileName(folder, safeName);
  const file = await folder.getFileHandle(fileName, { create: true });
  const writable = await file.createWritable();
  try {
    await writable.write(new Blob(parts, { type: mime }));
  } catch (error) {
    await writable.abort();
    throw error;
  }
  await writable.close();
  return { fileName, folderName: folder.name };
}

function handleFolderSavePort(port) {
  let transfer = null;
  port.onMessage.addListener((message) => {
    try {
      if (message?.type === 'begin') {
        if (
          transfer ||
          typeof message.id !== 'string' ||
          !IMAGE_TYPES.has(message.mime) ||
          !Number.isSafeInteger(message.size) ||
          message.size < 1 ||
          message.size > MAX_IMAGE_BYTES ||
          typeof message.name !== 'string' ||
          message.name.length > 200
        ) {
          throw new Error('Invalid image save request.');
        }
        transfer = {
          id: message.id,
          name: message.name,
          mime: message.mime,
          expectedSize: message.size,
          receivedSize: 0,
          parts: [],
        };
        return;
      }

      if (!transfer || message?.id !== transfer.id) {
        throw new Error('Image save request was not initialized.');
      }
      if (message.type === 'chunk') {
        if (typeof message.data !== 'string' || message.data.length > 200_000) {
          throw new Error('Invalid image data.');
        }
        const binary = atob(message.data);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        transfer.receivedSize += bytes.byteLength;
        if (transfer.receivedSize > transfer.expectedSize) {
          throw new Error('Image data exceeds its declared size.');
        }
        transfer.parts.push(bytes);
        return;
      }
      if (message.type !== 'finish') return;

      const completeTransfer = transfer;
      transfer = null;
      if (completeTransfer.receivedSize !== completeTransfer.expectedSize) {
        throw new Error('Image transfer was incomplete.');
      }
      void saveCleanedImage(completeTransfer)
        .then((result) => {
          port.postMessage({
            type: 'shared-folder-save-result',
            id: completeTransfer.id,
            ok: true,
            ...result,
          });
        })
        .catch((error) => {
          port.postMessage({
            type: 'shared-folder-save-result',
            id: completeTransfer.id,
            ok: false,
            message: error instanceof Error ? error.message : 'Could not save the image.',
          });
        });
    } catch (error) {
      const id = typeof message?.id === 'string' ? message.id : transfer?.id;
      transfer = null;
      port.postMessage({
        type: 'shared-folder-save-result',
        id,
        ok: false,
        message: error instanceof Error ? error.message : 'Could not save the image.',
      });
    }
  });
  port.onDisconnect.addListener(() => {
    transfer = null;
  });
}

function requestClipboardCheck() {
  if (offscreenPort) {
    offscreenPort.postMessage({ type: 'check' });
  } else {
    pendingClipboardChecks += 1;
  }
}

async function ensureOffscreenDocument() {
  const documentUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [documentUrl],
  });
  if (contexts.length) return;

  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        reasons: ['CLIPBOARD'],
        justification: 'Read copied images while the clipboard helper side panel is open.',
      })
      .finally(() => {
        creatingOffscreen = null;
      });
  }
  await creatingOffscreen;
}

async function closeOffscreenDocument() {
  if (creatingOffscreen) await creatingOffscreen;
  const documentUrl = chrome.runtime.getURL(OFFSCREEN_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [documentUrl],
  });
  if (contexts.length) await chrome.offscreen.closeDocument();
  offscreenPort = null;
  pendingClipboardChecks = 0;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'shared-folder-save') {
    handleFolderSavePort(port);
    return;
  }

  if (port.name === 'clipboard-sidepanel') {
    sidePanelPort = port;
    if (pendingFolderPickerRequest) {
      pendingFolderPickerRequest = false;
      port.postMessage({ type: 'folder-picker-request' });
    }
    port.onMessage.addListener((message) => {
      if (message?.type === 'permission-revoked') {
        void closeOffscreenDocument().catch((error) => {
          console.error('Could not stop the clipboard reader.', error);
        });
      } else if (message?.type === 'ready') {
        monitoringEnabled = message.enabled === true;
        void ensureOffscreenDocument()
          .then(() => offscreenPort?.postMessage({
            type: 'monitor',
            enabled: monitoringEnabled,
          }))
          .catch((error) => {
            port.postMessage({
              type: 'clipboard-error',
              message: error instanceof Error
                ? `Could not start background clipboard access: ${error.message}`
                : 'Could not start background clipboard access.',
            });
          });
      } else if (message?.type === 'check') {
        void ensureOffscreenDocument()
          .then(requestClipboardCheck)
          .catch((error) => {
            port.postMessage({
              type: 'clipboard-error',
              message: error instanceof Error
                ? `Could not check the clipboard: ${error.message}`
                : 'Could not check the clipboard.',
            });
          });
      }
    });
    port.onDisconnect.addListener(() => {
      if (sidePanelPort === port) sidePanelPort = null;
      void closeOffscreenDocument().catch((error) => {
        console.error('Could not close the clipboard reader.', error);
      });
    });
    return;
  }

  if (port.name !== 'clipboard-offscreen') return;
  offscreenPort = port;
  port.onMessage.addListener((message) => {
    sidePanelPort?.postMessage(message);
  });
  port.onDisconnect.addListener(() => {
    if (offscreenPort === port) offscreenPort = null;
  });
  port.postMessage({ type: 'monitor', enabled: monitoringEnabled });
  while (pendingClipboardChecks > 0) {
    port.postMessage({ type: 'check' });
    pendingClipboardChecks -= 1;
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'request-shared-folder-picker') return;

  let origin = '';
  try {
    origin = new URL(sender.url || '').origin;
  } catch {
    sendResponse({ ok: false, message: 'Open the cleaner page first.' });
    return;
  }
  if (!ALLOWED_APP_ORIGINS.has(origin)) {
    sendResponse({ ok: false, message: 'Folder selection is not allowed from this page.' });
    return;
  }
  if (!sidePanelPort) {
    if (!sender.tab?.id || sender.userGesture !== true) {
      sendResponse({ ok: false, message: 'Open the extension side panel to choose a folder.' });
      return;
    }
    pendingFolderPickerRequest = true;
    void chrome.sidePanel
      .open({ tabId: sender.tab.id })
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        pendingFolderPickerRequest = false;
        sendResponse({
          ok: false,
          message: error instanceof Error
            ? `Open the extension side panel to choose a folder: ${error.message}`
            : 'Open the extension side panel to choose a folder.',
        });
      });
    return true;
  }
  sidePanelPort.postMessage({ type: 'folder-picker-request' });
  sendResponse({ ok: true });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.autoPasteEnabledV2) return;
  monitoringEnabled = changes.autoPasteEnabledV2.newValue === true;
  offscreenPort?.postMessage({
    type: 'monitor',
    enabled: monitoringEnabled,
  });
});
