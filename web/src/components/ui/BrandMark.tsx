export function BrandMark({ className = '', size = 20 }: { className?: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      className={className}
      role="img"
      aria-label="Dinglin"
    >
      <circle cx="12" cy="4.2" r="1.15" />
      <path d="M 12 4.8 C 8.4 4.8 6.2 7.3 6.2 10.9 L 6.2 14.5 C 6.2 15.7 5.5 16.5 4.5 17.1 C 4.1 17.3 4.0 17.8 4.1 18.2 C 4.3 18.5 4.6 18.8 5.1 18.8 L 18.9 18.8 C 19.4 18.8 19.7 18.5 19.9 18.2 C 20.0 17.8 19.9 17.3 19.5 17.1 C 18.5 16.5 17.8 15.7 17.8 14.5 L 17.8 10.9 C 17.8 7.3 15.6 4.8 12 4.8 Z" />
      <path d="M 9.8 20.0 C 10.1 21.3 11.0 22.1 12 22.1 C 13.0 22.1 13.9 21.3 14.2 20.0 Z" />
      <path
        d="M 17.2 5.2 A 3.8 3.8 0 0 1 19.3 8.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
