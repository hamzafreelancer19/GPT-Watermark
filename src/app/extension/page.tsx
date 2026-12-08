import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  Clipboard,
  LockKeyhole,
  Pause,
  ShieldCheck,
} from 'lucide-react';
import { Footer } from '@/components/footer';
import { Header } from '@/components/header';

export const metadata: Metadata = {
  title: 'Chrome Clipboard Extension',
  description:
    'Download the GPT Watermark Clear Chrome side-panel extension and send copied images to the cleaner without switching tabs.',
};

const setupSteps = [
  {
    number: '01',
    title: 'Download and extract',
    description: 'Download the extension ZIP and extract it to a folder on your computer.',
  },
  {
    number: '02',
    title: 'Load it in Chrome',
    description:
      'Open chrome://extensions, turn on Developer mode, choose Load unpacked, and select the extracted folder.',
  },
  {
    number: '03',
    title: 'Open the side panel',
    description:
      'Keep GPT Watermark Clear open in another tab, sign in, click the extension icon, allow clipboard access in the panel, then copy an image.',
  },
];

export default function ExtensionPage() {
  return (
    <div className="app-shell flex min-h-[100dvh] flex-col justify-between text-zinc-900 dark:text-zinc-100">
      <div>
        <Header />
        <main className="mx-auto max-w-5xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
          <section className="mx-auto max-w-3xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-400">
              <Clipboard size={13} />
              Chrome side-panel extension
            </span>
            <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-5xl dark:text-zinc-50">
              Clean copied images without switching tabs
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-sm leading-7 text-zinc-600 dark:text-zinc-400">
              Copy an image while you are in ChatGPT and let the Chrome side panel send it to your
              already-open GPT Watermark Clear tab. Stay on the page you are working in.
            </p>
            <a
              href="/downloads/gpt-watermark-chrome-extension.zip"
              download
              className="focus-ring mt-7 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <ArrowDownToLine size={17} />
              Download Chrome extension
            </a>
            <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
              ZIP download · Chrome 116 or newer · Manual unpacked install
            </p>
          </section>

          <section className="mt-12 grid gap-4 sm:grid-cols-3" aria-label="Installation steps">
            {setupSteps.map((step) => (
              <article
                key={step.number}
                className="rounded-2xl border border-zinc-200/80 bg-white/90 p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70"
              >
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  STEP {step.number}
                </span>
                <h2 className="mt-3 font-display text-base font-bold text-zinc-950 dark:text-zinc-100">
                  {step.title}
                </h2>
                <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                  {step.description}
                </p>
              </article>
            ))}
          </section>

          <section className="mt-8 grid gap-4 md:grid-cols-2">
            <article className="rounded-2xl border border-zinc-200/80 bg-white/90 p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
              <div className="flex items-center gap-2">
                <Check size={18} className="text-emerald-600 dark:text-emerald-400" />
                <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-zinc-100">
                  What it does
                </h2>
              </div>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                <li>Watches for supported copied images while the side panel is open.</li>
                <li>Sends images to the cleaner tab already open in the same Chrome browser.</li>
                <li>Supports JPEG, PNG, WebP, and GIF images up to 50 MB.</li>
                <li>Lets you pause monitoring whenever you do not want copied images processed.</li>
              </ul>
            </article>

            <article className="rounded-2xl border border-zinc-200/80 bg-white/90 p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950/70">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-400" />
                <h2 className="font-display text-lg font-bold text-zinc-950 dark:text-zinc-100">
                  Permissions and privacy
                </h2>
              </div>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                <li>Grant clipboard access from the extension side panel when prompted.</li>
                <li>Monitoring runs only while its side panel is open and not paused.</li>
                <li>The extension transfers images between browser pages; it does not upload them.</li>
                <li>Automatic processing may use a free-trial image or watermark credits.</li>
              </ul>
            </article>
          </section>

          <aside className="mt-8 rounded-2xl border border-amber-200 bg-amber-50/80 p-5 dark:border-amber-900/60 dark:bg-amber-950/20">
            <div className="flex items-start gap-3">
              <Pause size={18} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div>
                <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  A quick note before enabling monitoring
                </h2>
                <p className="mt-1 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
                  The extension cannot tell which website an image came from. Any supported image
                  you copy while monitoring is on may be processed automatically. Use Pause
                  monitoring when copying images you do not want to send to the cleaner.
                </p>
              </div>
            </div>
          </aside>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Open GPT Watermark Clear
              <ArrowRight size={14} />
            </Link>
            <a
              href="/downloads/gpt-watermark-chrome-extension.zip"
              download
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-bold text-zinc-700 transition hover:border-emerald-300 hover:text-emerald-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-emerald-900 dark:hover:text-emerald-300"
            >
              <LockKeyhole size={14} />
              Download extension ZIP
            </a>
          </div>
        </main>
      </div>
      <Footer
        label="Chrome side panel for hands-free image transfer."
        note="Clipboard monitoring is visible, permission-based, and pausable."
      />
    </div>
  );
}
