import Link from 'next/link';
import { ArrowUpRight, LockKeyhole } from 'lucide-react';
import { Mark } from './mark';

export function Footer({
  label = 'Private image metadata studio',
  note = 'Processed on your device. Your files are never uploaded.',
}: {
  label?: string;
  note?: string;
}) {
  return (
    <footer className="mt-16 border-t border-zinc-200/80 bg-gradient-to-b from-white/80 via-white/70 to-emerald-50/40 text-zinc-500 transition-colors duration-150 dark:border-zinc-800/80 dark:from-[#0c101c] dark:via-zinc-950 dark:to-[#070714]">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="grid gap-8 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] sm:items-center">
          <div className="max-w-md">
            <Link
              href="/"
              aria-label="GPT Watermark Clear home"
              className="group inline-flex items-center gap-3 rounded-xl focus-ring"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-200/80 bg-emerald-50 shadow-sm dark:border-emerald-900/70 dark:bg-emerald-950/50">
                <Mark size={30} />
              </span>
              <span>
                <span className="block font-display text-base font-bold tracking-tight text-zinc-900 transition group-hover:text-emerald-700 dark:text-zinc-100 dark:group-hover:text-emerald-400">
                  GPT Watermark Clear
                </span>
                <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
                  Private image workspace
                </span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              {label}
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300">
              <LockKeyhole className="h-3.5 w-3.5" />
              Private by design
            </div>
          </div>

          <nav aria-label="Footer navigation" className="sm:justify-self-end">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-400">
              Explore
            </p>
            <div className="grid grid-cols-2 gap-2 text-sm sm:min-w-64">
              {[
                { href: '/about', label: 'About' },
                { href: '/contact', label: 'Contact' },
                { href: '/extension', label: 'Chrome extension' },
                { href: '/pricing', label: 'Pricing' },
                { href: '/blog', label: 'Blog' },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="group inline-flex items-center justify-between gap-2 rounded-xl border border-zinc-200/70 bg-white/60 px-3 py-2.5 font-semibold text-zinc-600 transition hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-800 dark:border-zinc-800/80 dark:bg-zinc-900/40 dark:text-zinc-300 dark:hover:border-emerald-900 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300"
                >
                  {link.label}
                  <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400 transition group-hover:text-emerald-600 dark:group-hover:text-emerald-400" />
                </Link>
              ))}
            </div>
          </nav>
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t border-zinc-200/80 pt-4 text-[11px] text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-500 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} GPT Watermark Clear. Built for private workflows.</p>
          <p className="inline-flex items-center gap-1.5">
            <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {note}
          </p>
        </div>
      </div>
    </footer>
  );
}
