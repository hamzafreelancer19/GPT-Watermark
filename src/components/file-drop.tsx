'use client';

import { useEffect, useRef, useState } from 'react';
import { Clipboard, Loader2, Upload } from 'lucide-react';
import { preloadC2pa } from '@/lib/c2pa';

interface FileDropProps {
  onFiles: (files: File[]) => void;
  busy: boolean;
  autoPasteEnabled: boolean;
  busyLabel?: string;
  multiple?: boolean;
}

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const AUTO_PASTE_SIGNATURE_STORAGE_KEY = 'gpt-watermark-clear-auto-paste-signature-v1';

function readLastClipboardImage() {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(AUTO_PASTE_SIGNATURE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function imageFiles(list: FileList | File[] | null | undefined) {
  return Array.from(list || []).filter(
    (file) => IMAGE_TYPES.has(file.type) || /\.(jpe?g|png|webp|gif)$/i.test(file.name),
  );
}

export function FileDrop({
  onFiles,
  busy,
  autoPasteEnabled,
  busyLabel,
  multiple = true,
}: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [clipboardUnavailable, setClipboardUnavailable] = useState(false);
  const [clipboardHistoryUnavailable, setClipboardHistoryUnavailable] = useState(false);
  const latestOnFiles = useRef(onFiles);
  const lastClipboardImage = useRef(readLastClipboardImage());
  const readingClipboard = useRef(false);
  const clipboardReadBlocked = useRef(false);
  const pendingClipboardFiles = useRef<File[] | null>(null);
  const pendingClipboardSignature = useRef('');

  const rememberClipboardImage = (signature: string) => {
    if (!signature) return;
    lastClipboardImage.current = signature;
    try {
      window.localStorage.setItem(AUTO_PASTE_SIGNATURE_STORAGE_KEY, signature);
    } catch {
      setClipboardHistoryUnavailable(true);
    }
  };

  useEffect(() => {
    latestOnFiles.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    if (!busy && pendingClipboardFiles.current?.length) {
      const files = pendingClipboardFiles.current;
      pendingClipboardFiles.current = null;
      if (pendingClipboardSignature.current) {
        lastClipboardImage.current = pendingClipboardSignature.current;
        pendingClipboardSignature.current = '';
      }
      latestOnFiles.current(files);
    }
  }, [busy]);

  const choose = () => {
    preloadC2pa();
    if (!busy) inputRef.current?.click();
  };

  const accept = (list: FileList | File[] | null | undefined) => {
    const files = imageFiles(list);
    if (!files.length) return;
    if (busy) {
      pendingClipboardFiles.current = files;
      pendingClipboardSignature.current = '';
      return;
    }
    onFiles(files);
  };

  useEffect(() => {
    const handleExtensionImage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source !== 'gpt-watermark-clipboard-extension') return;
      if (event.data?.type !== 'clipboard-image' || !(event.data.image instanceof Blob)) return;
      if (typeof event.data.id !== 'string') return;

      const image = event.data.image;
      if (!IMAGE_TYPES.has(image.type)) return;
      if (!autoPasteEnabled) {
        window.postMessage(
          {
            source: 'gpt-watermark-page',
            type: 'clipboard-image-ignored',
            id: event.data.id,
          },
          window.location.origin,
        );
        return;
      }

      const signature =
        typeof event.data.signature === 'string' ? event.data.signature : '';
      if (signature && signature === lastClipboardImage.current) {
        window.postMessage(
          {
            source: 'gpt-watermark-page',
            type: 'clipboard-image-accepted',
            id: event.data.id,
          },
          window.location.origin,
        );
        return;
      }
      if (signature) rememberClipboardImage(signature);

      const extension = image.type.split('/')[1].replace('jpeg', 'jpg');
      accept([new File([image], `clipboard-image.${extension}`, { type: image.type })]);
      window.postMessage(
        {
          source: 'gpt-watermark-page',
          type: 'clipboard-image-accepted',
          id: event.data.id,
        },
        window.location.origin,
      );
    };

    window.addEventListener('message', handleExtensionImage);
    return () => window.removeEventListener('message', handleExtensionImage);
  }, [autoPasteEnabled, busy, onFiles]);

  useEffect(() => {
    const readClipboardImage = async () => {
      if (
        !autoPasteEnabled ||
        readingClipboard.current ||
        clipboardReadBlocked.current ||
        document.visibilityState !== 'visible' ||
        !document.hasFocus()
      ) {
        return;
      }

      if (!navigator.clipboard?.read) {
        clipboardReadBlocked.current = true;
        setClipboardUnavailable(true);
        return;
      }

      readingClipboard.current = true;
      let files: File[] = [];
      let signature = '';
      try {
        const items = await navigator.clipboard.read();
        const signatures: string[] = [];

        for (const item of items) {
          for (const type of item.types) {
            if (!IMAGE_TYPES.has(type)) continue;

            const image = await item.getType(type);
            const middle = Math.floor(image.size / 2);
            const sample = new Blob([
              image.slice(0, 4096),
              image.slice(Math.max(0, middle - 2048), middle + 2048),
              image.slice(-4096),
            ]);
            const digest = await crypto.subtle.digest('SHA-256', await sample.arrayBuffer());
            const signature = Array.from(new Uint8Array(digest), (byte) =>
              byte.toString(16).padStart(2, '0'),
            ).join('');
            signatures.push(`${type}:${image.size}:${signature}`);

            const extension = type.split('/')[1].replace('jpeg', 'jpg');
            files.push(new File([image], `clipboard-image.${extension}`, { type }));
          }
        }

        signature = signatures.join(':');
        setClipboardUnavailable(false);
      } catch {
        clipboardReadBlocked.current = true;
        setClipboardUnavailable(true);
      } finally {
        readingClipboard.current = false;
      }

      if (files.length && signature !== lastClipboardImage.current) {
        rememberClipboardImage(signature);
        if (busy) {
          pendingClipboardFiles.current = files;
          pendingClipboardSignature.current = signature;
        } else {
          preloadC2pa();
          latestOnFiles.current(files);
        }
      }
    };

    void readClipboardImage();
    const intervalId = window.setInterval(() => void readClipboardImage(), 1500);
    const handleClipboardChange = () => void readClipboardImage();
    const handleFocus = () => void readClipboardImage();

    document.addEventListener('visibilitychange', handleFocus);
    window.addEventListener('focus', handleFocus);
    navigator.clipboard?.addEventListener('clipboardchange', handleClipboardChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleFocus);
      window.removeEventListener('focus', handleFocus);
      navigator.clipboard?.removeEventListener('clipboardchange', handleClipboardChange);
    };
  }, [autoPasteEnabled, busy]);

  // Global clipboard paste listener
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (busy) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      const pasted: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const pastedFile = items[i].getAsFile();
          if (pastedFile) pasted.push(pastedFile);
        }
      }
      if (pasted.length) {
        if (busy) {
          pendingClipboardFiles.current = pasted;
          pendingClipboardSignature.current = '';
        } else {
          preloadC2pa();
          onFiles(pasted);
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [onFiles, busy]);

  return (
    <div
      data-testid="drop-zone-image"
      role="button"
      tabIndex={0}
      onPointerEnter={() => preloadC2pa()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choose();
        }
      }}
      className={`group relative flex min-h-[240px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-all duration-200 ${
        dragging
          ? 'border-emerald-500 bg-emerald-50/50 dark:border-emerald-400 dark:bg-emerald-950/20 ring-4 ring-emerald-500/10'
          : 'border-violet-200/80 bg-violet-50/40 hover:border-violet-300 hover:bg-violet-50/70 dark:border-indigo-400/20 dark:bg-[#0c1228]/50 dark:hover:border-indigo-400/40 dark:hover:bg-[#141a36]/70'
      } ${busy ? 'pointer-events-none opacity-60' : ''}`}
      onClick={choose}
      onDragEnter={(event) => {
        event.preventDefault();
        preloadC2pa();
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        accept(event.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        data-testid="input-image-file"
        className="hidden"
        type="file"
        multiple={multiple}
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(event) => {
          accept(event.target.files);
          event.target.value = '';
        }}
      />

      <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 shadow-sm transition-transform duration-200 group-hover:scale-105">
        {busy ? (
          <Loader2 className="animate-spin text-emerald-500 dark:text-emerald-400" size={22} />
        ) : (
          <Upload size={21} className="text-zinc-500 group-hover:text-zinc-900 dark:text-zinc-400 dark:group-hover:text-zinc-100 transition-colors" />
        )}
      </div>

      <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
        {busy ? busyLabel || 'Removing watermarks...' : 'Drop images here, browse, or paste'}
      </p>

      <p className="mt-1 max-w-[300px] text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
        {busy
          ? 'Scanning cryptographic headers and OpenAI provenance manifests locally'
          : multiple
            ? 'One or many. JPEG, PNG, and WebP up to 50 MB each'
            : 'One image at a time. JPEG, PNG, and WebP up to 50 MB each'}
      </p>

      {clipboardUnavailable && !busy && (
        <p role="status" className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          Allow clipboard access for auto-detection, or use Ctrl+V.
        </p>
      )}
      {clipboardHistoryUnavailable && !busy && (
        <p role="status" className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
          Duplicate prevention is unavailable because browser storage is blocked.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
        {['JPEG', 'PNG', 'WEBP', 'GIF'].map((format) => (
          <span
            key={format}
            className="rounded-md border border-zinc-200/90 bg-white/90 dark:border-zinc-800 dark:bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-600 dark:text-zinc-400 shadow-2xs"
          >
            {format}
          </span>
        ))}
        <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200/90 bg-zinc-100/90 dark:border-zinc-800 dark:bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
          <Clipboard size={10} />
          <span>Ctrl+V</span>
        </span>
      </div>

    </div>
  );
}
