'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  Check,
  CircleHelp,
  Clipboard,
  FileCheck2,
  FolderOpen,
  Info,
  Lock,
  RotateCcw,
  ScanSearch,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';

import { auditFile, formatBytes, isSignalStatus } from '@/lib/audit';
import { sanitizeImageRaster, type CleanedRasterResult } from '@/lib/cleaner';
import { preloadC2pa } from '@/lib/c2pa';
import type { Audit, CleanResult, Workflow } from '@/lib/types';

import { ErrorBoundary } from '@/components/error-boundary';
import { Header } from '@/components/header';
import { FileDrop } from '@/components/file-drop';
import { ImageStage } from '@/components/image-stage';
import { InfoRow } from '@/components/info-row';
import { MetadataCard } from '@/components/metadata-card';
import { CleanResultCard } from '@/components/clean-result-card';
import { EducationSection } from '@/components/education-section';
import { PrinciplesSection } from '@/components/principles-section';
import { FaqSection } from '@/components/faq-section';
import { Footer } from '@/components/footer';
import { MobileActionBar } from '@/components/mobile-action-bar';
import { WATERMARK_CREDIT_COST } from '@/lib/credit-policy';
import {
  getRememberedDownloadFolder,
  pickDownloadFolder,
  rememberDownloadFolder,
  saveImageToFolder,
  supportsDownloadFolder,
} from '@/lib/download-folder';
import {
  fingerprintImage,
  getCachedProcessedImage,
  rememberProcessedImage,
} from '@/lib/processed-image-cache';
import {
  requestSharedFolderSelection,
  saveImageThroughExtension,
} from '@/lib/extension-folder-bridge';
import { useStudio } from '@/components/studio-gate';

type DownloadStatus = { kind: 'success' | 'error'; message: string } | null;

const ANONYMOUS_TRIAL_LIMIT = 3;
const ANONYMOUS_TRIAL_STORAGE_KEY = 'gpt-watermark-clear-anonymous-trial-v1';
const AUTO_SAVE_STORAGE_KEY = 'gpt-watermark-clear-auto-save-v1';
const AUTO_PASTE_STORAGE_KEY = 'gpt-watermark-clear-auto-paste-v2';

function readAnonymousTrialCount() {
  const storedCount = window.localStorage.getItem(ANONYMOUS_TRIAL_STORAGE_KEY);
  if (storedCount === null) return 0;
  const count = Number(storedCount);
  return Number.isSafeInteger(count) && count >= 0
    ? Math.min(count, ANONYMOUS_TRIAL_LIMIT)
    : ANONYMOUS_TRIAL_LIMIT;
}

function StudioApp() {
  const studio = useStudio();
  const [file, setFile] = useState<File | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [cleaned, setCleaned] = useState<CleanResult | null>(null);
  const [workflow, setWorkflow] = useState<Workflow>('idle');
  const [error, setError] = useState('');
  const [upgradeRequired, setUpgradeRequired] = useState(false);
  const [creditsEmpty, setCreditsEmpty] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [showEducation, setShowEducation] = useState(false);
  const [canChooseDownloadFolder, setCanChooseDownloadFolder] = useState(false);
  const [downloadFolder, setDownloadFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const [sharedDownloadFolderName, setSharedDownloadFolderName] = useState<string | null>(null);
  const [extensionAvailable, setExtensionAvailable] = useState(false);
  const [folderBridgeReady, setFolderBridgeReady] = useState(false);
  const [folderSelectionStatus, setFolderSelectionStatus] = useState('');
  const [sharedFolderRevision, setSharedFolderRevision] = useState<number | null>(null);
  const [downloadStatus, setDownloadStatus] = useState<DownloadStatus>(null);
  const [savingDownload, setSavingDownload] = useState(false);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(false);
  const [autoPasteEnabled, setAutoPasteEnabled] = useState(false);
  const [autoPastePreferenceLoaded, setAutoPastePreferenceLoaded] = useState(false);
  const [autoPasteStatus, setAutoPasteStatus] = useState('');
  const [currentOutputSaved, setCurrentOutputSaved] = useState(false);
  const [renameInProgress, setRenameInProgress] = useState(false);
  const [trialUsed, setTrialUsed] = useState(0);
  const [trialStorageReady, setTrialStorageReady] = useState(false);
  const [trialStorageError, setTrialStorageError] = useState('');
  const [trialResults, setTrialResults] = useState<CleanResult[]>([]);

  const educationRef = useRef<HTMLDivElement>(null);
  const auditCounterRef = useRef<number>(0);
  const cleanedUrlRef = useRef<string | null>(null);
  const trialResultUrlsRef = useRef<Set<string>>(new Set());
  const preCleanedResultRef = useRef<CleanedRasterResult | null>(null);
  const autoSaveStartedUrlRef = useRef<string | null>(null);
  const autoSaveEnabledRef = useRef(false);
  const downloadLockRef = useRef(false);
  const extensionAvailableRef = useRef(false);
  const folderBridgeTimeoutRef = useRef<number | null>(null);
  const sharedFolderRevisionRef = useRef<number | null>(null);

  useEffect(() => {
    if (!studio.ready) return;
    if (studio.role) {
      setTrialStorageError('');
      setTrialStorageReady(true);
      return;
    }

    try {
      setTrialUsed(readAnonymousTrialCount());
      setTrialStorageError('');
    } catch {
      setTrialUsed(ANONYMOUS_TRIAL_LIMIT);
      setTrialStorageError('Browser storage is unavailable, so the free-trial limit cannot be verified.');
    } finally {
      setTrialStorageReady(true);
    }
  }, [studio.ready, studio.role]);

  // Pre-warm WASM SDK immediately on mount
  useEffect(() => {
    preloadC2pa();
    setCanChooseDownloadFolder(supportsDownloadFolder());
    try {
      const savedAutoSave = window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY) === 'true';
      autoSaveEnabledRef.current = savedAutoSave;
      setAutoSaveEnabled(savedAutoSave);
    } catch {
      setDownloadStatus({
        kind: 'error',
        message: 'Auto-save preference could not be loaded from browser storage.',
      });
    }
    try {
      setAutoPasteEnabled(window.localStorage.getItem(AUTO_PASTE_STORAGE_KEY) !== 'false');
    } catch {
      setAutoPasteEnabled(true);
      setAutoPasteStatus('Auto-paste preference could not be loaded from browser storage.');
    } finally {
      setAutoPastePreferenceLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!autoPastePreferenceLoaded) return;
    window.postMessage(
      {
        source: 'gpt-watermark-page',
        type: 'clipboard-auto-paste-setting',
        enabled: autoPasteEnabled,
      },
      window.location.origin,
    );
  }, [autoPasteEnabled, autoPastePreferenceLoaded]);

  useEffect(() => {
    const handleExtensionMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source !== 'gpt-watermark-clipboard-extension') {
        return;
      }

      if (
        event.data.type === 'clipboard-auto-paste-setting' &&
        typeof event.data.enabled === 'boolean'
      ) {
        setAutoPasteEnabled(event.data.enabled);
        try {
          window.localStorage.setItem(AUTO_PASTE_STORAGE_KEY, String(event.data.enabled));
          setAutoPasteStatus('');
        } catch {
          setAutoPasteStatus('Auto-paste changed for this session, but the preference could not be saved.');
        }
        return;
      }

      if (event.data.type === 'shared-settings') {
        extensionAvailableRef.current = true;
        setExtensionAvailable(true);
        setCanChooseDownloadFolder(true);
        setFolderBridgeReady(true);
        setFolderSelectionStatus('');
        const folderRevision = typeof event.data.folderRevision === 'number'
          ? event.data.folderRevision
          : null;
        if (folderRevision !== sharedFolderRevisionRef.current) {
          sharedFolderRevisionRef.current = folderRevision;
          setSharedFolderRevision(folderRevision);
          autoSaveStartedUrlRef.current = null;
        }
        if (folderBridgeTimeoutRef.current !== null) {
          window.clearTimeout(folderBridgeTimeoutRef.current);
          folderBridgeTimeoutRef.current = null;
        }
        setDownloadFolder(null);
        setSharedDownloadFolderName(
          typeof event.data.folderName === 'string' ? event.data.folderName : null,
        );
        if (typeof event.data.autoSaveEnabled === 'boolean') {
          if (event.data.autoSaveEnabled && !autoSaveEnabledRef.current) {
            autoSaveStartedUrlRef.current = null;
          }
          autoSaveEnabledRef.current = event.data.autoSaveEnabled;
          setAutoSaveEnabled(event.data.autoSaveEnabled);
          try {
            window.localStorage.setItem(
              AUTO_SAVE_STORAGE_KEY,
              String(event.data.autoSaveEnabled),
            );
          } catch {
            setDownloadStatus({
              kind: 'error',
              message: 'Auto-save setting could not be saved in browser storage.',
            });
          }
        } else {
          let websiteAutoSaveEnabled = false;
          try {
            websiteAutoSaveEnabled =
              window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY) === 'true';
          } catch {
            setDownloadStatus({
              kind: 'error',
              message: 'Auto-save preference could not be read from browser storage.',
            });
          }
          window.postMessage(
            {
              source: 'gpt-watermark-page',
              type: 'shared-auto-save-setting',
              enabled: websiteAutoSaveEnabled,
            },
            window.location.origin,
          );
        }
        if (typeof event.data.autoPasteEnabled === 'boolean') {
          setAutoPasteEnabled(event.data.autoPasteEnabled);
        }
        return;
      }

      if (
        event.data.type === 'shared-folder-picker-status' &&
        typeof event.data.message === 'string'
      ) {
        setFolderSelectionStatus(event.data.message);
      }
    };

    window.addEventListener('message', handleExtensionMessage);
    window.postMessage(
      { source: 'gpt-watermark-page', type: 'request-shared-extension-state' },
      window.location.origin,
    );
    folderBridgeTimeoutRef.current = window.setTimeout(() => {
      if (extensionAvailableRef.current) return;
      setFolderBridgeReady(true);
      if (supportsDownloadFolder()) {
        getRememberedDownloadFolder()
          .then((folder) => {
            if (folder && !extensionAvailableRef.current) setDownloadFolder(folder);
          })
          .catch(() => {
            // A restored folder is optional; the user can select one again.
          });
      }
    }, 1500);
    return () => {
      window.removeEventListener('message', handleExtensionMessage);
      if (folderBridgeTimeoutRef.current !== null) {
        window.clearTimeout(folderBridgeTimeoutRef.current);
      }
    };
  }, []);

  const handleToggleAutoPaste = () => {
    const nextEnabled = !autoPasteEnabled;
    setAutoPasteEnabled(nextEnabled);
    try {
      window.localStorage.setItem(AUTO_PASTE_STORAGE_KEY, String(nextEnabled));
      setAutoPasteStatus('');
    } catch {
      setAutoPasteStatus('Auto-paste changed for this session, but the preference could not be saved.');
    }
  };

  const handleChooseDownloadFolder = async () => {
    setDownloadStatus(null);
    setFolderSelectionStatus('');
    if (extensionAvailable) {
      requestSharedFolderSelection();
      setFolderSelectionStatus('Choose folder in the extension side panel.');
      return;
    }

    try {
      const folder = await pickDownloadFolder();
      try {
        await rememberDownloadFolder(folder);
      } catch {
        // The folder still works for this session if browser storage is unavailable.
      }
      if (autoSaveEnabled) {
        const currentPermission = await folder.queryPermission?.({ mode: 'readwrite' });
        if (currentPermission !== 'granted' && folder.requestPermission) {
          const permission = await folder.requestPermission({ mode: 'readwrite' });
          if (permission !== 'granted') {
            setDownloadFolder(folder);
            autoSaveEnabledRef.current = false;
            setAutoSaveEnabled(false);
            window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, 'false');
            throw new Error('Folder permission was not granted. Auto-save has been turned off.');
          }
        }
      }
      setDownloadFolder(folder);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      setDownloadStatus({
        kind: 'error',
        message: reason instanceof Error ? reason.message : 'Could not select a folder.',
      });
    }
  };

  const handleDownload = async () => {
    const hasSelectedFolder = extensionAvailable
      ? Boolean(sharedDownloadFolderName)
      : Boolean(downloadFolder);
    if (
      !studio.role ||
      !cleaned ||
      trialResultUrlsRef.current.has(cleaned.url) ||
      !hasSelectedFolder ||
      downloadLockRef.current
    ) {
      return;
    }
    downloadLockRef.current = true;
    setSavingDownload(true);
    setDownloadStatus(null);
    try {
      let saved: { fileName: string; folderName: string };
      if (extensionAvailable) {
        saved = await saveImageThroughExtension(cleaned.blob, cleaned.name);
      } else if (downloadFolder) {
        saved = {
          fileName: await saveImageToFolder(downloadFolder, cleaned.blob, cleaned.name),
          folderName: downloadFolder.name,
        };
      } else {
        throw new Error('Choose a save folder first.');
      }
      setCurrentOutputSaved(true);
      setDownloadStatus({
        kind: 'success',
        message: `Saved ${saved.fileName} to ${saved.folderName}.`,
      });
    } catch (reason) {
      setDownloadStatus({
        kind: 'error',
        message: reason instanceof Error ? reason.message : 'Could not save the image to that folder.',
      });
    } finally {
      downloadLockRef.current = false;
      setSavingDownload(false);
    }
  };

  const handleToggleAutoSave = async () => {
    if (autoSaveEnabled) {
      autoSaveEnabledRef.current = false;
      setAutoSaveEnabled(false);
      try {
        window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, 'false');
        window.postMessage(
          { source: 'gpt-watermark-page', type: 'shared-auto-save-setting', enabled: false },
          window.location.origin,
        );
        setDownloadStatus(null);
      } catch {
        setDownloadStatus({
          kind: 'error',
          message: 'Auto-save is off for this session, but the preference could not be saved.',
        });
      }
      return;
    }

    try {
      if (!extensionAvailable && downloadFolder) {
        const currentPermission = await downloadFolder.queryPermission?.({ mode: 'readwrite' });
        if (currentPermission !== 'granted' && downloadFolder.requestPermission) {
          const permission = await downloadFolder.requestPermission({ mode: 'readwrite' });
          if (permission !== 'granted') {
            throw new Error('Folder permission was not granted. Choose the folder again.');
          }
        }
      }
      window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, 'true');
      if (!autoSaveEnabledRef.current) autoSaveStartedUrlRef.current = null;
      autoSaveEnabledRef.current = true;
      window.postMessage(
        { source: 'gpt-watermark-page', type: 'shared-auto-save-setting', enabled: true },
        window.location.origin,
      );
      setDownloadStatus(null);
      setAutoSaveEnabled(true);
    } catch (reason) {
      setDownloadStatus({
        kind: 'error',
        message: reason instanceof Error ? reason.message : 'Could not enable auto-save.',
      });
    }
  };

  const handleClean = useCallback(async (
    targetFile: File,
    targetAudit: Audit,
    auditId: number,
    fingerprint: string,
    cacheScope: string,
    rasterPromise: Promise<CleanedRasterResult | null>,
  ) => {
    if (auditCounterRef.current !== auditId) return;
    const isGuestTrial = !studio.role;
    if (isGuestTrial && (!trialStorageReady || trialStorageError || trialUsed >= ANONYMOUS_TRIAL_LIMIT)) {
      setError(
        trialStorageError ||
          (trialUsed >= ANONYMOUS_TRIAL_LIMIT
            ? 'Your three-image free trial is complete. Sign in to continue.'
            : 'Please wait while the free-trial limit is checked.'),
      );
      setWorkflow('error');
      return;
    }

    setWorkflow('cleaning');
    setError('');
    let outputUrl: string | null = null;

    try {
      if (!isGuestTrial) {
        const access = await fetch('/api/studio/access?tool=watermark');
        if (auditCounterRef.current !== auditId) return;
        if (!access.ok) {
          const data = (await access.json().catch(() => null)) as { error?: string } | null;
          setError(data?.error || 'This tool is turned off.');
          setWorkflow(access.status === 401 ? 'idle' : 'error');
          if (access.status === 401) window.location.assign('/sign-in');
          return;
        }
      }

      let raster = await rasterPromise;
      if (auditCounterRef.current !== auditId) return;
      if (!raster) {
        raster = await sanitizeImageRaster(targetFile);
        outputUrl = raster.url;
        if (auditCounterRef.current !== auditId) {
          URL.revokeObjectURL(raster.url);
          return;
        }
      }
      outputUrl = raster.url;

      const removed = targetAudit.groups.filter((group) => isSignalStatus(group.status)).length;
      const result: CleanResult = {
        ...raster,
        removed,
      };

      let creditUsage: { credits?: number; unlimited?: boolean } | null = null;
      if (isGuestTrial) {
        let storedCount: number;
        try {
          storedCount = readAnonymousTrialCount();
        } catch {
          setTrialUsed(ANONYMOUS_TRIAL_LIMIT);
          setTrialStorageError('Browser storage is unavailable, so the free-trial limit cannot be verified.');
          throw new Error('Browser storage is unavailable, so your free-trial access cannot be verified.');
        }
        if (storedCount >= ANONYMOUS_TRIAL_LIMIT) {
          throw new Error('Your three-image free trial is complete. Sign in to continue.');
        }
        const nextCount = storedCount + 1;
        try {
          window.localStorage.setItem(ANONYMOUS_TRIAL_STORAGE_KEY, String(nextCount));
        } catch {
          setTrialUsed(ANONYMOUS_TRIAL_LIMIT);
          setTrialStorageError('Browser storage is unavailable, so the free-trial limit cannot be verified.');
          throw new Error('Browser storage is unavailable, so your free-trial access cannot be verified.');
        }
        setTrialUsed(nextCount);
      } else {
        const charge = await fetch('/api/credits/spend', { method: 'POST' });
        if (auditCounterRef.current !== auditId) return;
        if (!charge.ok) {
          const data = (await charge.json().catch(() => null)) as { error?: string; credits?: number } | null;
          if (charge.status === 402) {
            setCreditsEmpty(data?.credits === 0);
            setUpgradeRequired(true);
          }
          throw new Error(data?.error || 'Could not use credits for this image.');
        }
        creditUsage = (await charge.json()) as { credits?: number; unlimited?: boolean };
        if (auditCounterRef.current !== auditId) return;
      }

      try {
        await rememberProcessedImage({
          fingerprint,
          scope: cacheScope,
          blob: raster.blob,
          removed,
        });
      } catch (reason) {
        setError(
          reason instanceof Error
            ? `Image cleaned, but its result could not be remembered: ${reason.message}`
            : 'Image cleaned, but its result could not be remembered.',
        );
      }
      if (auditCounterRef.current !== auditId) {
        URL.revokeObjectURL(raster.url);
        return;
      }

      if (
        cleanedUrlRef.current &&
        cleanedUrlRef.current !== raster.url &&
        !trialResultUrlsRef.current.has(cleanedUrlRef.current)
      ) {
        URL.revokeObjectURL(cleanedUrlRef.current);
      }
      cleanedUrlRef.current = raster.url;
      preCleanedResultRef.current = null;
      if (isGuestTrial) {
        trialResultUrlsRef.current.add(raster.url);
        setTrialResults((current) => [...current, result]);
      }
      setCleaned(result);
      setRenameInProgress(!isGuestTrial);
      setWorkflow('cleaned');
      if (creditUsage && !creditUsage.unlimited && creditUsage.credits === 0) {
        setCreditsEmpty(true);
        setUpgradeRequired(true);
      }
    } catch (reason) {
      if (auditCounterRef.current !== auditId) return;
      if (outputUrl && !trialResultUrlsRef.current.has(outputUrl)) {
        URL.revokeObjectURL(outputUrl);
        if (preCleanedResultRef.current?.url === outputUrl) {
          preCleanedResultRef.current = null;
        }
      }
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not create a cleaned copy.',
      );
      setWorkflow('error');
    }
  }, [studio.role, trialStorageError, trialStorageReady, trialUsed]);

  const handleFile = useCallback(async (nextFile: File) => {
    const isGuestTrial = studio.ready && !studio.role;
    if (!studio.ready) {
      setError(
        'Please wait while your access is checked.',
      );
      return;
    }

    setCurrentOutputSaved(false);
    const currentAuditId = ++auditCounterRef.current;
    setDownloadStatus(null);
    setUpgradeRequired(false);

    if (
      cleanedUrlRef.current &&
      !trialResultUrlsRef.current.has(cleanedUrlRef.current)
    ) {
      URL.revokeObjectURL(cleanedUrlRef.current);
    }
    cleanedUrlRef.current = null;
    if (preCleanedResultRef.current?.url) {
      URL.revokeObjectURL(preCleanedResultRef.current.url);
      preCleanedResultRef.current = null;
    }

    setFile(nextFile);
    setAudit(null);
    setCleaned(null);
    setRenameInProgress(false);
    setError('');
    setWorkflow('auditing');
    setOpenGroup(null);

    try {
      const fingerprint = await fingerprintImage(nextFile);
      if (auditCounterRef.current !== currentAuditId) return;
      const cacheScope = studio.username ?? 'guest';
      const [auditResult, cachedResult] = await Promise.all([
        auditFile(nextFile),
        getCachedProcessedImage(fingerprint, cacheScope),
      ]);
      if (auditCounterRef.current !== currentAuditId) return;

      setAudit(auditResult);
      if (cachedResult) {
        const extension =
          cachedResult.blob.type === 'image/png'
            ? 'png'
            : cachedResult.blob.type === 'image/webp'
              ? 'webp'
              : 'jpg';
        const baseName = nextFile.name.replace(/\.[^/.]+$/, '');
        const url = URL.createObjectURL(cachedResult.blob);
        const result: CleanResult = {
          blob: cachedResult.blob,
          name: `${baseName}-clean.${extension}`,
          size: cachedResult.blob.size,
          removed: cachedResult.removed,
          url,
        };
        cleanedUrlRef.current = url;
        if (isGuestTrial) {
          trialResultUrlsRef.current.add(url);
          setTrialResults((current) => [...current, result]);
        }
        setCleaned(result);
        setDownloadStatus({
          kind: 'success',
          message: 'This image was already cleaned. Reusing its saved clean copy.',
        });
        setWorkflow('cleaned');
        return;
      }

      if (
        isGuestTrial &&
        (!trialStorageReady || trialStorageError || trialUsed >= ANONYMOUS_TRIAL_LIMIT)
      ) {
        setError(
          trialStorageError ||
            (trialUsed >= ANONYMOUS_TRIAL_LIMIT
              ? 'Your three-image free trial is complete. Sign in to continue.'
              : 'Please wait while the free-trial limit is checked.'),
        );
        setWorkflow('error');
        return;
      }

      const cleanPromise = sanitizeImageRaster(nextFile)
        .then((res) => {
          if (auditCounterRef.current === currentAuditId) {
            preCleanedResultRef.current = res;
          } else {
            URL.revokeObjectURL(res.url);
          }
          return res;
        })
        .catch(() => null);
      void handleClean(
        nextFile,
        auditResult,
        currentAuditId,
        fingerprint,
        cacheScope,
        cleanPromise,
      );
    } catch (reason) {
      if (auditCounterRef.current === currentAuditId) {
        setError(
          reason instanceof Error ? reason.message : 'Could not inspect or restore this file.',
        );
        setWorkflow('error');
      }
    }
  }, [
    handleClean,
    studio.ready,
    studio.role,
    studio.username,
    trialStorageError,
    trialStorageReady,
    trialUsed,
  ]);

  const reset = () => {
    auditCounterRef.current++;
    setCurrentOutputSaved(false);
    setDownloadStatus(null);
    setUpgradeRequired(false);
    if (
      cleanedUrlRef.current &&
      !trialResultUrlsRef.current.has(cleanedUrlRef.current)
    ) {
      URL.revokeObjectURL(cleanedUrlRef.current);
    }
    cleanedUrlRef.current = null;
    if (preCleanedResultRef.current?.url) {
      URL.revokeObjectURL(preCleanedResultRef.current.url);
      preCleanedResultRef.current = null;
    }
    setFile(null);
    setAudit(null);
    setCleaned(null);
    setWorkflow('idle');
    setError('');
    setOpenGroup(null);
    setRenameInProgress(false);
  };

  const foundCount = useMemo(
    () =>
      audit?.groups.filter((group) => isSignalStatus(group.status)).length ?? 0,
    [audit],
  );

  const clearCount = useMemo(
    () =>
      audit?.groups.filter(
        (group) => group.status === 'clear' || group.status === 'none',
      ).length ?? 0,
    [audit],
  );

  const isBusy = workflow === 'auditing' || workflow === 'cleaning';
  const isGuestTrial = studio.ready && !studio.role;
  const holdNewImages = Boolean(
    studio.role && cleaned && !currentOutputSaved,
  );
  const trialLimitReached =
    isGuestTrial && trialStorageReady && trialUsed >= ANONYMOUS_TRIAL_LIMIT;
  const isCurrentTrialOutput = cleaned
    ? trialResultUrlsRef.current.has(cleaned.url)
    : false;
  const canDownloadCurrent =
    Boolean(studio.role) || (isGuestTrial && isCurrentTrialOutput);
  const selectedDownloadFolderName = extensionAvailable
    ? sharedDownloadFolderName
    : downloadFolder?.name || null;

  useEffect(() => {
    if (
      !autoSaveEnabled ||
      !studio.role ||
      !folderBridgeReady ||
      !selectedDownloadFolderName ||
      !cleaned ||
      isCurrentTrialOutput ||
      renameInProgress ||
      autoSaveStartedUrlRef.current === cleaned.url
    ) {
      return;
    }
    autoSaveStartedUrlRef.current = cleaned.url;
    void handleDownload();
  }, [
    autoSaveEnabled,
    cleaned,
    downloadFolder,
    folderBridgeReady,
    handleDownload,
    isCurrentTrialOutput,
    renameInProgress,
    selectedDownloadFolderName,
    sharedFolderRevision,
    studio.role,
  ]);

  useEffect(() => {
    return () => {
      if (
        cleanedUrlRef.current &&
        !trialResultUrlsRef.current.has(cleanedUrlRef.current)
      ) {
        URL.revokeObjectURL(cleanedUrlRef.current);
        cleanedUrlRef.current = null;
      }
      for (const url of trialResultUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      if (preCleanedResultRef.current?.url) {
        URL.revokeObjectURL(preCleanedResultRef.current.url);
        preCleanedResultRef.current = null;
      }
    };
  }, []);

  return (
    <div className="app-shell min-h-[100dvh] text-zinc-900 dark:text-zinc-100 selection:bg-zinc-200 selection:text-zinc-900 dark:selection:bg-zinc-800 dark:selection:text-zinc-100 flex flex-col justify-between transition-colors duration-150">
      <div>
        <Header />

        <main className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-28 lg:pb-16">
          {/* Hero Header */}
          <section className="mx-auto mb-10 max-w-3xl text-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/[0.08] px-3.5 py-1 text-[11px] font-mono font-medium tracking-wide text-emerald-700 shadow-2xs backdrop-blur-sm dark:text-emerald-400">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <span>Etsy Mockups</span>
            </div>

            <h1 className="font-display text-3xl font-extrabold leading-[1.15] tracking-tight sm:text-4xl md:text-5xl">
              <span className="bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-500 bg-clip-text text-transparent dark:from-emerald-300 dark:via-emerald-400 dark:to-teal-300">
                Etsy Mockups
              </span>
              <br />
              <span className="text-zinc-950 dark:text-zinc-50">AI Watermark Remover</span>
            </h1>

            <p className="mx-auto mt-4 max-w-xl text-xs leading-relaxed text-zinc-600 sm:text-sm dark:text-zinc-400">
              Remove AI watermarks and hidden metadata from Etsy mockups in your browser. Your files stay on this device and are never uploaded.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/90 bg-white/80 px-2.5 py-1 text-zinc-700 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300">
                <Zap size={13} className="text-amber-500" />
                <span>Instant results</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/90 bg-white/80 px-2.5 py-1 text-zinc-700 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300">
                <Lock size={13} className="text-emerald-500" />
                <span>Private by design</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/90 bg-white/80 px-2.5 py-1 text-zinc-700 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300">
                <Sparkles size={13} className="text-indigo-500" />
                <span>Quality preserved</span>
              </span>
            </div>
          </section>

          {/* Primary Workspace Grid */}
          <section className="grid gap-6 lg:grid-cols-12 items-stretch">
            {/* Left: Upload Card */}
            <div className="lg:col-span-6 rounded-2xl border border-zinc-200/80 bg-white/90 dark:border-zinc-800/80 dark:bg-zinc-950/70 p-5 sm:p-6 flex flex-col justify-between shadow-sm dark:shadow-none transition-all duration-200">
              <div>
                <div className="flex items-center justify-between pb-4 mb-4 border-b border-zinc-200/80 dark:border-zinc-800/60">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Step 01
                  </span>
                </div>

                {canChooseDownloadFolder && studio.role && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3 dark:border-emerald-900/70 dark:bg-emerald-950/20">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FolderOpen size={17} className="shrink-0 text-emerald-700 dark:text-emerald-400" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {selectedDownloadFolderName
                            ? `Downloads go to ${selectedDownloadFolderName}`
                            : 'Choose where cleaned images are saved'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                          {extensionAvailable
                            ? selectedDownloadFolderName
                              ? 'Shared with the extension.'
                              : 'Choose a folder in the extension panel.'
                            : selectedDownloadFolderName
                              ? 'This folder stays selected in this browser.'
                              : 'Select a folder before uploading your images.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleAutoPaste}
                        aria-pressed={autoPasteEnabled}
                        title="Automatically send newly copied images to the cleaner"
                        className={`focus-ring inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                          autoPasteEnabled
                            ? 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-zinc-900 dark:text-emerald-300 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Clipboard size={14} />
                        Auto-paste {autoPasteEnabled ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleAutoSave}
                        aria-pressed={autoSaveEnabled}
                        title={
                          selectedDownloadFolderName
                            ? `Automatically save cleaned images to ${selectedDownloadFolderName}`
                            : 'Auto-save cleaned images after choosing a folder'
                        }
                        className={`focus-ring inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                          autoSaveEnabled
                            ? 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-700'
                            : 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-zinc-900 dark:text-emerald-300 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Check size={14} />
                        Auto-save {autoSaveEnabled ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        onClick={handleChooseDownloadFolder}
                        disabled={!folderBridgeReady}
                        className="focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-zinc-900 dark:text-emerald-300 dark:hover:bg-zinc-800"
                      >
                        <FolderOpen size={14} />
                        {selectedDownloadFolderName ? 'Change folder' : 'Choose folder'}
                      </button>
                    </div>
                  </div>
                )}
                {folderSelectionStatus && (
                  <p role="status" className="mb-3 text-xs text-emerald-700 dark:text-emerald-400">
                    {folderSelectionStatus}
                  </p>
                )}
                {autoPasteStatus && (
                  <p role="status" className="mb-3 text-xs text-amber-700 dark:text-amber-400">
                    {autoPasteStatus}
                  </p>
                )}
                {downloadStatus?.kind === 'error' && !cleaned && (
                  <p role="alert" className="mb-3 text-xs text-amber-700 dark:text-amber-400">
                    {downloadStatus.message}
                  </p>
                )}

                {trialStorageError ? (
                  <div
                    role="alert"
                    className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs leading-5 text-rose-700 dark:text-rose-300"
                  >
                    {trialStorageError}
                  </div>
                ) : trialLimitReached ? (
                  <div
                    role="status"
                    className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-5 text-center"
                  >
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Free trial complete
                    </p>
                    <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                      Save your cleaned images below, then sign in or register to continue.
                    </p>
                  </div>
                ) : (
                  <FileDrop
                    autoPasteEnabled={autoPasteEnabled}
                    onFiles={(files) => {
                      const nextFile = files[0];
                      if (nextFile) void handleFile(nextFile);
                    }}
                    busy={isBusy || holdNewImages || !studio.ready || (isGuestTrial && !trialStorageReady)}
                    busyLabel={
                      !studio.ready || (isGuestTrial && !trialStorageReady)
                        ? 'Checking your free-trial access'
                        : holdNewImages
                          ? 'Save this cleaned image to continue'
                        : undefined
                    }
                    multiple={!isGuestTrial}
                  />
                )}
                {isGuestTrial &&
                  trialStorageReady &&
                  !trialStorageError &&
                  !trialLimitReached && (
                    <p className="mt-3 text-center text-[11px] text-zinc-500">
                      Free trial: {trialUsed} of {ANONYMOUS_TRIAL_LIMIT} images cleaned. Save is available now; sign in after 3 images to continue.
                    </p>
                  )}
              </div>

              <div className="mt-4 flex items-center gap-2 text-[11px] text-zinc-500 pt-3 border-t border-zinc-200/80 dark:border-zinc-800/60">
                <CircleHelp size={13} className="text-zinc-400 shrink-0" />
                <span>Zero server transfers. All pixel re-encoding happens right in your browser.</span>
              </div>
            </div>

            {/* Right: Stage Canvas */}
            <div className="lg:col-span-6">
              <ImageStage
                file={file}
                cleaned={cleaned}
                downloadFolderName={
                  studio.role && !isCurrentTrialOutput
                    ? selectedDownloadFolderName
                    : null
                }
                onDownload={handleDownload}
                downloadDisabled={renameInProgress}
                downloadsEnabled={canDownloadCurrent}
                autoSaveEnabled={autoSaveEnabled}
                copyEnabled={Boolean(studio.role)}
              />
            </div>
          </section>

          {trialLimitReached && (
            <section
              data-testid="section-trial-complete"
              className="mt-6 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-5 text-center sm:p-7"
            >
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
                {trialStorageError
                  ? 'Sign in to continue'
                  : trialResults.length
                  ? 'Your cleaned images are ready'
                  : 'Your free trial is complete'}
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-xs leading-5 text-zinc-600 dark:text-zinc-400">
                {trialStorageError
                  ? 'We could not verify the browser-based free-trial limit. Sign in or create an account to continue.'
                  : trialResults.length
                  ? 'You can save your cleaned images here. Sign in or create an account in a new tab to continue using the tool.'
                  : 'Sign in or create an account to continue using the watermark tool.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <Link
                  href="/sign-in"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex h-10 items-center justify-center rounded-xl bg-emerald-700 px-5 text-sm font-semibold text-white transition hover:bg-emerald-800"
                >
                  Sign in
                </Link>
                <Link
                  href="/sign-up"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex h-10 items-center justify-center rounded-xl border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Register
                </Link>
              </div>
            </section>
          )}

          {/* Error Banner */}
          {error && (
            <div
              data-testid="status-error"
              className="mt-6 flex items-start gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-600 dark:text-rose-300"
            >
              <AlertCircle
                className="mt-0.5 shrink-0 text-rose-500 dark:text-rose-400"
                size={16}
              />
              <div className="flex-1">
                <p className="font-semibold text-rose-700 dark:text-rose-200">Could not process image</p>
                <p className="mt-0.5 text-rose-600/80 dark:text-rose-300/80">{error}</p>
              </div>
              <button
                data-testid="button-dismiss-error"
                onClick={() => setError('')}
                aria-label="Dismiss error"
                className="focus-ring rounded text-rose-500 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-200"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* Auditing Progress */}
          {workflow === 'auditing' && (
            <div
              data-testid="status-auditing"
              className="mt-6 rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950/80 p-5 shadow-sm dark:shadow-none"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                  <ScanSearch size={18} />
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Inspecting ChatGPT metadata & C2PA manifest...
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Scanning for OpenAI DALL·E provenance headers, EXIF structures, and cryptographic seals
                  </p>
                </div>
              </div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div className="scan-line h-full w-1/3 rounded-full bg-emerald-500" />
              </div>
            </div>
          )}

          {workflow === 'cleaning' && (
            <div
              data-testid="status-cleaning"
              role="status"
              className="mt-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-5 shadow-sm dark:border-emerald-500/20 dark:bg-emerald-500/[0.03]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <ScanSearch size={18} className="scan-line" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Removing watermark automatically...
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Creating a clean copy locally. Your original image stays unchanged.
                  </p>
                </div>
              </div>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div className="scan-line h-full w-1/3 rounded-full bg-emerald-500" />
              </div>
            </div>
          )}

          {/* Audit Results Section */}
          {audit && workflow !== 'auditing' && (
            <section data-testid="section-audit-results" className="fade-up mt-8">
              {/* Summary Score Card */}
              <div
                className={`mb-6 flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between shadow-2xs ${
                  foundCount > 0
                    ? 'border-amber-500/30 bg-amber-500/[0.06] dark:border-amber-500/20 dark:bg-amber-500/[0.03]'
                    : 'border-emerald-500/30 bg-emerald-500/[0.06] dark:border-emerald-500/20 dark:bg-emerald-500/[0.03]'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl border ${
                      foundCount > 0
                        ? 'border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {foundCount > 0 ? <Info size={20} /> : <Check size={20} />}
                  </div>
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                      Audit Inspection Complete
                    </span>
                    <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100 tracking-tight">
                      {foundCount > 0
                        ? `${foundCount} metadata & provenance marker group${foundCount === 1 ? '' : 's'} detected`
                        : 'No ordinary metadata markers detected'}
                    </h2>
                  </div>
                </div>

                <div className="flex items-center gap-6 border-t border-zinc-200 dark:border-zinc-800/80 pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
                  <div>
                    <p className="font-mono text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {foundCount}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-500 uppercase tracking-wider">
                      Signals
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {clearCount}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-500 uppercase tracking-wider">
                      Clear
                    </p>
                  </div>
                </div>
              </div>

              {/* Detailed Breakdown Grid */}
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Left: File Record Card */}
                <div className="lg:col-span-5 rounded-2xl border border-zinc-200/80 bg-white/90 dark:border-zinc-800/80 dark:bg-zinc-950/70 p-5 sm:p-6 flex flex-col justify-between shadow-sm dark:shadow-none transition-colors duration-150">
                  <div>
                    <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/60 pb-3.5 mb-3.5">
                      <div>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          Step 02
                        </span>
                        <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                          Asset Record
                        </h3>
                      </div>
                      <button
                        data-testid="button-start-over"
                        onClick={reset}
                        className="focus-ring flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100/90 px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 shadow-2xs"
                        title="Upload another image"
                      >
                        <RotateCcw size={13} />
                        <span>Reset</span>
                      </button>
                    </div>

                    <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800/60 dark:bg-zinc-900/40 px-4 py-1.5 my-3">
                      <InfoRow label="File Name" value={audit.name} />
                      <InfoRow label="MIME Type" value={audit.type} mono />
                      <InfoRow
                        label="File Size"
                        value={formatBytes(audit.size)}
                        mono
                      />
                      <InfoRow
                        label="Dimensions"
                        value={`${audit.width} × ${audit.height} px`}
                        mono
                      />
                    </div>
                  </div>

                  <p className="mt-3 text-[11px] text-zinc-500 leading-relaxed">
                    Standard metadata markers are evaluated with lightweight client-side parsers; C2PA claims utilize the official WebAssembly verification engine.
                  </p>
                </div>

                {/* Right: Signals */}
                <div className="lg:col-span-7 rounded-2xl border border-zinc-200/80 bg-white/90 dark:border-zinc-800/80 dark:bg-zinc-950/70 p-5 sm:p-6 flex flex-col justify-between shadow-sm dark:shadow-none transition-colors duration-150">
                  <div>
                    <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800/60 pb-3.5 mb-3.5">
                      <div>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                          Step 03
                        </span>
                        <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100 tracking-tight">
                          Provenance & Metadata Readout
                        </h3>
                      </div>
                      <span
                        data-testid="text-marker-count"
                        className={`rounded-md px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide border ${
                          foundCount > 0
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:border-amber-500/20 dark:text-amber-400'
                            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:border-emerald-500/20 dark:text-emerald-400'
                        }`}
                      >
                        {foundCount} found
                      </span>
                    </div>

                    <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/60">
                      {audit.groups.map((group) => (
                        <MetadataCard
                          key={group.id}
                          group={group}
                          open={openGroup === group.id}
                          onToggle={() =>
                            setOpenGroup(
                              openGroup === group.id ? null : group.id,
                            )
                          }
                        />
                      ))}
                    </div>
                  </div>

                </div>
              </div>
            </section>
          )}

          {/* Clean Output Section */}
          {cleaned && audit && studio.role && !isCurrentTrialOutput && (
            <CleanResultCard
              cleaned={cleaned}
              downloadFolderName={selectedDownloadFolderName}
              downloadStatus={downloadStatus}
              savingDownload={savingDownload}
              downloadDisabled={renameInProgress}
              onDownload={handleDownload}
              onReset={reset}
              onRename={(name) =>
                setCleaned((current) => (current ? { ...current, name } : current))
              }
              onRenameStatus={setRenameInProgress}
            />
          )}

          {(studio.role || isGuestTrial) && trialResults.length > 0 && (
            <section
              data-testid="section-trial-downloads"
              className="fade-up mt-6 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-5 sm:p-6"
            >
              <div className="mb-4">
                <h2 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Your trial images
                </h2>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
                  {studio.role
                    ? 'Download the cleaned images you processed before signing in.'
                    : 'Save your cleaned images during the free trial. Sign in after three images to continue.'}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {trialResults.map((result, index) => (
                  <div
                    key={`${result.name}-${index}`}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-zinc-200/80 bg-white/80 p-3 dark:border-zinc-800 dark:bg-zinc-950/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {result.name}
                      </p>
                      <p className="mt-1 text-[10px] text-zinc-500">
                        {formatBytes(result.size)} · Cleaned
                      </p>
                    </div>
                    <a
                      data-testid="link-download-trial-image"
                      href={result.url}
                      download={result.name}
                      className="focus-ring inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800"
                    >
                      <ArrowDownToLine size={14} />
                      Save
                    </a>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Education & Guides */}
          <EducationSection
            ref={educationRef}
            showEducation={showEducation}
            onToggleEducation={() => setShowEducation((value) => !value)}
          />

          {/* Guarantees & Principles */}
          <PrinciplesSection />

          {/* Crawlable FAQ Section */}
          <FaqSection />
        </main>
      </div>

      {/* Floating Action Bar for Mobile Viewports */}
      <MobileActionBar
        workflow={workflow}
        file={file}
        cleaned={cleaned}
        downloadFolderName={
          studio.role && !isCurrentTrialOutput
            ? selectedDownloadFolderName
            : null
        }
        downloadStatus={downloadStatus}
        savingDownload={savingDownload}
        downloadDisabled={renameInProgress}
        downloadsEnabled={canDownloadCurrent}
        copyEnabled={Boolean(studio.role)}
        onDownload={handleDownload}
        foundCount={foundCount}
        onReset={reset}
      />

      <Footer />

      {upgradeRequired && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setUpgradeRequired(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="credits-empty-title"
            aria-describedby="credits-empty-description"
            className="relative w-full max-w-md rounded-3xl border border-zinc-200 bg-white p-6 text-center shadow-2xl dark:border-zinc-700 dark:bg-zinc-950 sm:p-8"
          >
            <button
              type="button"
              onClick={() => setUpgradeRequired(false)}
              aria-label="Close upgrade prompt"
              className="absolute right-4 top-4 rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X size={18} />
            </button>
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <Sparkles size={25} />
            </span>
            <h2 id="credits-empty-title" className="mt-5 font-display text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              {creditsEmpty ? 'You’re out of credits' : 'Not enough credits'}
            </h2>
            <p id="credits-empty-description" className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              {creditsEmpty
                ? 'Upgrade with a credit plan to keep removing watermarks. Your image is ready if your last credits were used.'
                : `You need ${WATERMARK_CREDIT_COST} credits per image. Choose a plan to continue.`}
            </p>
            <Link
              href="/pricing"
              onClick={() => setUpgradeRequired(false)}
              className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              Upgrade your credits <ArrowRight size={16} />
            </Link>
            <button
              type="button"
              onClick={() => setUpgradeRequired(false)}
              className="mt-3 h-10 w-full rounded-xl text-sm font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
            >
              Maybe later
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
