(() => {
  if (globalThis.__gptWatermarkClipboardBridgeInstalled) return;
  globalThis.__gptWatermarkClipboardBridgeInstalled = true;

  const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
  const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const transfers = new Map();
  const awaitingApp = new Map();

  function postExtensionMessage(type, details = {}) {
    window.postMessage(
      { source: 'gpt-watermark-clipboard-extension', type, ...details },
      location.origin,
    );
  }

  function publishAutoPasteSetting() {
    void chrome.storage.local
      .get('autoPasteEnabledV2')
      .then(({ autoPasteEnabledV2 }) => {
        postExtensionMessage('clipboard-auto-paste-setting', {
          enabled: autoPasteEnabledV2 !== false,
        });
      })
      .catch((error) => console.error('Could not read the auto-paste setting.', error));
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.source !== 'gpt-watermark-page') return;

    if (
      event.data?.type !== 'clipboard-image-accepted' &&
      event.data?.type !== 'clipboard-image-ignored'
    ) {
      if (
        event.data?.type === 'clipboard-auto-paste-setting' &&
        typeof event.data.enabled === 'boolean'
      ) {
        void chrome.storage.local
          .set({ autoPasteEnabledV2: event.data.enabled })
          .catch((error) => console.error('Could not save auto-paste preference.', error));
      }
      return;
    }

    const port = awaitingApp.get(event.data.id);
    if (!port) return;
    awaitingApp.delete(event.data.id);
    try {
      port.postMessage({
        type: event.data.type === 'clipboard-image-accepted' ? 'received' : 'ignored',
        id: event.data.id,
      });
    } catch (error) {
      console.error('Could not acknowledge the clipboard image.', error);
    }
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.autoPasteEnabledV2) {
      publishAutoPasteSetting();
    }
  });

  publishAutoPasteSetting();

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'gpt-watermark-clipboard') return;

    port.onMessage.addListener((message) => {
      try {
        if (message?.type === 'begin') {
          if (
            typeof message.id !== 'string' ||
            !IMAGE_TYPES.has(message.mime) ||
            !Number.isSafeInteger(message.size) ||
            message.size < 1 ||
            message.size > MAX_IMAGE_BYTES
          ) {
            throw new Error('Unsupported or oversized clipboard image.');
          }
          transfers.set(message.id, {
            mime: message.mime,
            name: typeof message.name === 'string' ? message.name : 'clipboard-image',
            signature: typeof message.signature === 'string' ? message.signature : '',
            expectedSize: message.size,
            receivedSize: 0,
            parts: [],
          });
          return;
        }

        const transfer = transfers.get(message?.id);
        if (!transfer) throw new Error('Clipboard image transfer was not initialized.');

        if (message.type === 'chunk') {
          if (typeof message.data !== 'string' || message.data.length > 200_000) {
            throw new Error('Clipboard image data is invalid.');
          }
          const binary = atob(message.data);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
          }
          transfer.receivedSize += bytes.byteLength;
          if (transfer.receivedSize > transfer.expectedSize) {
            throw new Error('Clipboard image data exceeds its declared size.');
          }
          transfer.parts.push(bytes);
          return;
        }

        if (message.type === 'finish') {
          if (transfer.receivedSize !== transfer.expectedSize) {
            throw new Error('Clipboard image transfer was incomplete.');
          }
          const image = new Blob(transfer.parts, { type: transfer.mime });
          awaitingApp.set(message.id, port);
          window.postMessage(
            {
              source: 'gpt-watermark-clipboard-extension',
              type: 'clipboard-image',
              id: message.id,
              image,
              signature: transfer.signature,
              name: transfer.name,
            },
            location.origin,
          );
          transfers.delete(message.id);
        }
      } catch (error) {
        if (typeof message?.id === 'string') transfers.delete(message.id);
        port.postMessage({
          type: 'error',
          id: message?.id,
          message: error instanceof Error ? error.message : 'Could not receive the image.',
        });
      }
    });

    port.onDisconnect.addListener(() => {
      for (const id of transfers.keys()) transfers.delete(id);
      for (const [id, waitingPort] of awaitingApp) {
        if (waitingPort === port) awaitingApp.delete(id);
      }
    });
  });
})();
