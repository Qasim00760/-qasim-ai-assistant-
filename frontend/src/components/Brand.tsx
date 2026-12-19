export function BrandMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14" className="fill-zinc-900 dark:fill-white" />
      <path
        d="M32 14a18 18 0 1 0 10.6 32.6l5.2 5.2 4.2-4.2-5.2-5.2A18 18 0 0 0 32 14zm0 7a11 11 0 1 1 0 22 11 11 0 0 1 0-22z"
        className="fill-emerald-400 dark:fill-emerald-600"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark />
      <div className="leading-tight">
        <div className="text-[13px] font-bold tracking-[0.14em]">QASIM AI</div>
        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Personal workspace</div>
      </div>
    </div>
  );
}
