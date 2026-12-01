interface MarkProps {
  size?: number;
  className?: string;
}

export function Mark({ size = 32, className = '' }: MarkProps) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`relative flex items-center justify-center shrink-0 select-none ${className}`}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="9" fill="#059669" />
        <rect
          x="0.75"
          y="0.75"
          width="30.5"
          height="30.5"
          rx="8.25"
          stroke="#ffffff"
          strokeOpacity="0.32"
          strokeWidth="1.5"
        />
        <path
          d="M16 5.25L24 8.2v6.1c0 5.15-3.25 9.72-8 11.45-4.75-1.73-8-6.3-8-11.45V8.2l8-2.95Z"
          fill="#ffffff"
        />
        <path
          d="m11.8 15.8 2.8 2.8 5.7-6.1"
          stroke="#047857"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
