export function Logo({ className = '' }: { className?: string }) {
  return (
    <a href="/" className={`flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink ${className}`}>
      <span aria-hidden className="grid size-5 place-items-center rounded-[6px] bg-ink">
        <span className="size-2 rounded-[2px] bg-accent" />
      </span>
      Deskmind
    </a>
  );
}
