import React, { useState } from 'react';

interface MadrasahLogoProps {
  logoBase64?: string;
  alt?: string;
  size?: number;
  className?: string;
}

export const MadrasahLogo: React.FC<MadrasahLogoProps> = ({
  logoBase64,
  alt = 'Logo Madrasah',
  size = 40,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (logoBase64 && !failed && (logoBase64.startsWith('data:image/') || logoBase64.startsWith('/'))) {
    return (
      <img
        src={logoBase64}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className={`rounded-lg object-contain shrink-0 bg-white border border-slate-200 p-0.5 ${className}`}
      />
    );
  }

  // Default geometric Madrasah emblem (Rub el Hizb 8-pointed star + open book)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label={alt}
      className={`shrink-0 ${className}`}
    >
      <rect width="48" height="48" rx="10" fill="#059669" />
      <g transform="translate(24 24)">
        <rect
          x="-12"
          y="-12"
          width="24"
          height="24"
          rx="2.5"
          stroke="#F59E0B"
          strokeWidth="1.6"
          fill="none"
        />
        <rect
          x="-12"
          y="-12"
          width="24"
          height="24"
          rx="2.5"
          transform="rotate(45)"
          stroke="#FDE68A"
          strokeWidth="1.4"
          fill="rgba(255,255,255,0.08)"
        />
      </g>
      <path
        d="M15.5 29.5V20.5C18.5 19.5 21.5 20 24 22C26.5 20 29.5 19.5 32.5 20.5V29.5C29.5 28.5 26.5 29 24 31C21.5 29 18.5 28.5 15.5 29.5Z"
        fill="#FFFFFF"
      />
      <path d="M24 22V31" stroke="#059669" strokeWidth="1.4" />
    </svg>
  );
};
