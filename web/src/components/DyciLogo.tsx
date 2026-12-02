import React from 'react';

interface DyciLogoProps {
  className?: string;
  size?: number;
}

const OFFICIAL_DYCI_LOGO = 'https://dyci.edu.ph/assets/logo/dyci-logo.webp';

export const DyciLogo: React.FC<DyciLogoProps> = ({ className = '', size = 64 }) => (
  <img
    src={OFFICIAL_DYCI_LOGO}
    width={size}
    height={size}
    className={`shrink-0 object-contain ${className}`}
    alt="Dr. Yanga's Colleges, Inc. official seal"
    loading="lazy"
    decoding="async"
    draggable={false}
  />
);
