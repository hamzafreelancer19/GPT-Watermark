chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('Could not enable the extension side panel.', error));
});

const OFFSCREEN_PATH = 'offscreen.html';
let sidePanelPort = null;
let offscreenPort = null;
let monitoringEnabled = true;
let creatingOffscreen = null;
let pendingClipboardChecks = 0;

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
  if (port.name === 'clipboard-sidepanel') {
    sidePanelPort = port;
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

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes.autoPasteEnabledV2) return;
  monitoringEnabled = changes.autoPasteEnabledV2.newValue === true;
  offscreenPort?.postMessage({
    type: 'monitor',
    enabled: monitoringEnabled,
  });
});
