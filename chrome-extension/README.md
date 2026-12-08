# GPT Watermark Clear Clipboard Helper

This Manifest V3 Chrome extension opens a side panel that reads supported clipboard images while the panel is open. It transfers an image only to an already-open GPT Watermark Clear tab. Image inspection and re-encoding continue to run in that tab.

## Install

1. Download and extract `gpt-watermark-chrome-extension.zip`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted extension folder.
4. Open GPT Watermark Clear in a tab and sign in.
5. Click the extension icon to open the side panel, then copy an image.

Chrome shows the extension's clipboard permission during installation. The side panel can be paused at any time. Every new copied image is automatically processed and may use a free-trial image or watermark credits.

## Package

Run `.\scripts\package-extension.ps1` from the repository root to regenerate the website download at `public/downloads/gpt-watermark-chrome-extension.zip`.

The manifest grants host access only to the default production site and local development site. Update `manifest.json` if the production origin changes.
