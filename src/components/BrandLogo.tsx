import React, { useId } from 'react';

export interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 28,
  className,
}) => {
  const gradId = `selo-bg-${useId().replace(/:/g, '')}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#252523" />
          <stop offset="100%" stopColor="#141413" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={`url(#${gradId})`}
        stroke="#343430"
        strokeWidth="1.2"
      />
      <path
        d="M 35.5 19 H 26 A 6.5 6.5 0 0 0 26 32 H 38 A 6.5 6.5 0 0 1 38 45 H 19.5"
        stroke="#FAF9F6"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="44.2" cy="19" r="3.1" fill="#52A675" />
    </svg>
  );
};
