export interface BananaProps {
  size?: number;
  className?: string;
}

/** The reward of the app; always decorative, the text next to it carries the number. */
export function Banana({ size = 20, className }: BananaProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className ? `ka-banana ${className}` : 'ka-banana'}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M23.5 3.5c-.9.3-1.300 1-1.100 1.900.3 1.200.3 2.400.1 3.600-1.200 6.200-6.600 10.700-14.600 11.900-2 .3-3.600.7-3.900 2-.4 1.600 1.200 3 3.600 3.900 7.900 2.900 16.500-.3 20-7 2-3.900 1.900-8.200-.4-11.700-.6-.9-.8-1.700-.9-2.800-.1-1.300-1.400-2.300-2.800-1.800z"
        fill="var(--ka-banana)"
      />
      <path
        d="M24.8 8.5c1.200 7.200-4.600 13.700-14.300 15.300"
        fill="none"
        stroke="var(--ka-banana-dark)"
        strokeOpacity="0.4"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M23.200 3.600l3.300-1 .7 3.600-4.700.8z" fill="var(--ka-banana-dark)" />
      <circle cx="4.900" cy="23" r="1.500" fill="var(--ka-banana-dark)" />
    </svg>
  );
}
