# GPT Watermark Clear Clipboard Helper

This Manifest V3 Chrome extension opens a side panel and uses an offscreen extension document to read supported clipboard images without requiring the side panel to be focused. It transfers an image only to an already-open GPT Watermark Clear tab. Image inspection and re-encoding continue to run in that tab.

## Install

1. Download and extract `gpt-watermark-chrome-extension.zip`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted extension folder.
4. Open GPT Watermark Clear in a tab and sign in.
5. Click the extension icon, choose **Allow clipboard access**, then copy an image.

Keep the side panel open while copying images. Use **Check now** to manually send the current clipboard image if it is not detected automatically. Auto-paste starts **On**; pause monitoring whenever you do not want copied images processed. Every new copied image is automatically processed and may use a free-trial image or watermark credits. The cleaner remembers the last clipboard image, so refreshing the page will not automatically process that same image again.

## Package

Run `.\scripts\package-extension.ps1` from the repository root to regenerate the website download at `public/downloads/gpt-watermark-chrome-extension.zip`.

The manifest grants host access to `https://gpt-watermark.vercel.app/` and local development. Update `manifest.json` if the production origin changes. After installing an updated ZIP, reload the extension in `chrome://extensions` and refresh the cleaner tab.
