/** The brand arch and dot as a quiet backdrop, so the thick glass card has something to sit on. */
export function BrandField() {
  return (
    <svg aria-hidden viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
      <rect width="400" height="300" fill="var(--hb-bg)" />
      <path d="M40 340V120a70 70 0 0 1 140 0v220" fill="none" stroke="var(--hb-cat-sports-bg)" strokeWidth="56" strokeLinecap="round" />
      <path d="M250 340V200a50 50 0 0 1 100 0v140" fill="none" stroke="var(--hb-cat-learning-bg)" strokeWidth="40" strokeLinecap="round" />
      <circle cx="205" cy="62" r="22" fill="var(--hb-coral)" opacity="0.85" />
      <circle cx="362" cy="140" r="14" fill="var(--hb-yellow)" />
    </svg>
  );
}
