// Deskmind mark: an open speech bubble (the conversation) with an accent square that has
// dropped into its open side (the task it produced). Ink uses currentColor, accent uses --accent.
export function Mark({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M15 4.5H8.5A4.5 4.5 0 0 0 4 9v5a4.5 4.5 0 0 0 4.5 4.5H9v2.75l3.75-2.75H15"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="16" y="8.75" width="5.5" height="5.5" rx="1.6" fill="var(--accent)" />
    </svg>
  );
}

export function Logo({ className = '' }: { className?: string }) {
  return (
    <a href="/" className={`flex items-center gap-2 text-[15px] font-semibold tracking-tight text-ink ${className}`}>
      <Mark size={20} />
      Deskmind
    </a>
  );
}
