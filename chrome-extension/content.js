(() => {
  if (globalThis.__gptWatermarkClipboardBridgeInstalled) return;
  globalThis.__gptWatermarkClipboardBridgeInstalled = true;

  const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
  const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  const transfers = new Map();
  const awaitingApp = new Map();
  const folderSavePorts = new Map();

  function postExtensionMessage(type, details = {}) {
    window.postMessage(
      { source: 'gpt-watermark-clipboard-extension', type, ...details },
      location.origin,
    );
  }

  function publishSharedSettings() {
    void chrome.storage.local
      .get([
        'autoPasteEnabledV2',
        'autoSaveEnabled',
        'sharedDownloadFolderName',
        'sharedFolderRevision',
      ])
      .then((settings) => {
        postExtensionMessage('clipboard-auto-paste-setting', {
          enabled: settings.autoPasteEnabledV2 !== false,
        });
        postExtensionMessage('shared-settings', {
          autoPasteEnabled: settings.autoPasteEnabledV2 !== false,
          autoSaveEnabled: typeof settings.autoSaveEnabled === 'boolean'
            ? settings.autoSaveEnabled
            : null,
          folderName: settings.sharedDownloadFolderName || null,
          folderRevision: settings.sharedFolderRevision || null,
        });
      })
      .catch((error) => console.error('Could not read shared extension settings.', error));
  }

  function forwardFolderSaveMessage(message) {
    if (typeof message.id !== 'string') return;
    let port = folderSavePorts.get(message.id);
    if (message.type === 'shared-folder-save-begin') {
      if (port) {
        postExtensionMessage('shared-folder-save-result', {
          id: message.id,
          ok: false,
          message: 'A save with this ID is already in progress.',
        });
        return;
      }

      try {
        port = chrome.runtime.connect({ name: 'shared-folder-save' });
      } catch (error) {
        postExtensionMessage('shared-folder-save-result', {
          id: message.id,
          ok: false,
          message: error instanceof Error ? error.message : 'Could not connect to the extension.',
        });
        return;
      }
      folderSavePorts.set(message.id, port);
      let completed = false;
      port.onMessage.addListener((response) => {
        if (response?.type !== 'shared-folder-save-result' || response.id !== message.id) return;
        completed = true;
        folderSavePorts.delete(message.id);
        postExtensionMessage('shared-folder-save-result', response);
        port.disconnect();
      });
      port.onDisconnect.addListener(() => {
        const wasPending = folderSavePorts.delete(message.id);
        if (!completed && wasPending) {
          postExtensionMessage('shared-folder-save-result', {
            id: message.id,
            ok: false,
            message: 'The extension disconnected before saving the image.',
          });
        }
      });
    }

    if (!port) {
      postExtensionMessage('shared-folder-save-result', {
        id: message.id,
        ok: false,
        message: 'Image save request was not initialized.',
      });
      return;
    }

    const type = message.type.replace('shared-folder-save-', '');
    const forwarded = { ...message, type };
    try {
      port.postMessage(forwarded);
    } catch (error) {
      folderSavePorts.delete(message.id);
      port.disconnect();
      postExtensionMessage('shared-folder-save-result', {
        id: message.id,
        ok: false,
        message: error instanceof Error ? error.message : 'Could not send the image to the extension.',
      });
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.source !== 'gpt-watermark-page') return;

    if (event.data.type === 'request-shared-extension-state') {
      publishSharedSettings();
      return;
    }
    if (
      event.data.type === 'shared-auto-save-setting' &&
      typeof event.data.enabled === 'boolean'
    ) {
      void chrome.storage.local
        .set({ autoSaveEnabled: event.data.enabled })
        .catch((error) => console.error('Could not save auto-save preference.', error));
      return;
    }
    if (
      event.data.type === 'request-shared-folder-picker'
    ) {
      void chrome.runtime
        .sendMessage({ type: 'request-shared-folder-picker' })
        .then((response) => {
          if (!response?.ok) {
            postExtensionMessage('shared-folder-picker-status', {
              message: response?.message || 'Open the extension panel to choose a folder.',
            });
          }
        })
        .catch((error) => {
          postExtensionMessage('shared-folder-picker-status', {
            message: error instanceof Error
              ? `Could not contact the extension: ${error.message}`
              : 'Could not contact the extension.',
          });
        });
      return;
    }
    if (
      event.data.type === 'shared-folder-save-begin' ||
      event.data.type === 'shared-folder-save-chunk' ||
      event.data.type === 'shared-folder-save-finish'
    ) {
      forwardFolderSaveMessage(event.data);
      return;
    }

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
    if (
      areaName !== 'local' ||
      (!changes.autoPasteEnabledV2 &&
        !changes.autoSaveEnabled &&
        !changes.sharedDownloadFolderName &&
        !changes.sharedFolderRevision)
    ) {
      return;
    }
    publishSharedSettings();
  });

  publishSharedSettings();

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
