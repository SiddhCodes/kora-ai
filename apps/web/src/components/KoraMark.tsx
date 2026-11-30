import type { SVGProps } from 'react';

interface KoraMarkProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

/**
 * Original Kora AI geometric prism-knot brand mark.
 */
export function KoraMark({ size = 24, className = '', ...rest }: KoraMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <path
        d="M16 3L27.258 9.5V22.5L16 29L4.742 22.5V9.5L16 3Z"
        stroke="var(--accent)"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path
        d="M16 3V16M16 16L27.258 22.5M16 16L4.742 22.5"
        stroke="var(--accent)"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.4 12.75L16 9.5L21.6 12.75V19.25L16 22.5L10.4 19.25V12.75Z"
        fill="var(--accent)"
        fillOpacity="0.18"
        stroke="var(--accent)"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
