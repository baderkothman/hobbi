import { cn } from 'cn';

/** The supplied Hobbi mark (design/brand/logo-hobbi-icon.svg). Never recoloured or mirrored. */
export function LogoMark({ className, title = 'hobbi' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={title} className={cn('size-8 shrink-0', className)}>
      <rect width="120" height="120" rx="30" fill="#087F72" />
      <path
        d="M41 30V90M41 67a19.5 19.5 0 0 1 39 0V90"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="81.5" cy="31" r="8.5" fill="#FFC857" />
    </svg>
  );
}

/** The supplied wordmark; the stroke follows the text colour so it works on light and dark. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="-8 -4 302 112" role="img" aria-label="hobbi" className={cn('h-6 w-auto shrink-0 [direction:ltr]', className)}>
      <path
        d="M7 23V93M7 72a21 21 0 0 1 42 0V93M96 51a21 21 0 1 1 0 42a21 21 0 1 1 0-42ZM144 23V93M144 72a21 21 0 1 1 42 0a21 21 0 1 1-42 0M210 23V93M210 72a21 21 0 1 1 42 0a21 21 0 1 1-42 0M276 51V93"
        fill="none"
        stroke="currentColor"
        strokeWidth="14"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="276" cy="25" r="9.5" fill="#FF8066" />
    </svg>
  );
}
