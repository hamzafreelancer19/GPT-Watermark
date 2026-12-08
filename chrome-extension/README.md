# GPT Watermark Clear Clipboard Helper

This Manifest V3 Chrome extension opens a side panel and uses an offscreen extension document to read supported clipboard images without requiring the side panel to be focused. It transfers an image only to an already-open GPT Watermark Clear tab. Image inspection and re-encoding continue to run in that tab.

## Install

1. Download and extract `gpt-watermark-chrome-extension.zip`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted extension folder.
4. Open GPT Watermark Clear in a tab and sign in.
5. Click the extension icon to open the side panel, then copy an image.

Grant clipboard access with **Allow clipboard access** in the extension side panel. Auto-paste starts **On**; turn it off in the cleaner or pause monitoring in the side panel whenever needed. Both controls stay in sync. Choose a save folder in the extension side panel; the cleaner shows the same folder and sends cleaned images to it. The cleaner's **Choose folder** button requests the shared picker from the extension panel. The Auto-save setting also stays in sync between the cleaner and extension. Keep the side panel open while copying images. Every new copied image is automatically processed and may use a free-trial image or watermark credits. The cleaner remembers the last clipboard image, so refreshing the page will not automatically process that same image again.

## Package

Run `.\scripts\package-extension.ps1` from the repository root to regenerate the website download at `public/downloads/gpt-watermark-chrome-extension.zip`.

The manifest grants host access to `https://gpt-watermark.vercel.app/` and local development. Update `manifest.json` if the production origin changes. After installing an updated ZIP, reload the extension in `chrome://extensions` and refresh the cleaner tab.
