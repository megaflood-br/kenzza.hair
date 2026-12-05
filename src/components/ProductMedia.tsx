import { useState } from 'react';
import { Package } from 'lucide-react';

interface ProductMediaProps {
  src: string;
  secondarySrc?: string;
  isBundle?: boolean;
  alt: string;
  className?: string;
  aspectClass?: string;
}

export function ProductMedia({
  src,
  secondarySrc,
  isBundle = false,
  alt,
  className = '',
  aspectClass = 'aspect-[4/3]',
}: ProductMediaProps) {
  const [primaryError, setPrimaryError] = useState(false);
  const [secondaryError, setSecondaryError] = useState(false);

  if (isBundle && secondarySrc && !primaryError && !secondaryError) {
    return (
      <div
        className={`relative overflow-hidden bg-[#EFECE6] ${aspectClass} ${className}`}
      >
        <div className="grid h-full w-full grid-cols-2 divide-x divide-[#FAF9F7]/80">
          <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setPrimaryError(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
          <img
            src={secondarySrc}
            alt={`${alt} — item complementar`}
            referrerPolicy="no-referrer"
            onError={() => setSecondaryError(true)}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        </div>
      </div>
    );
  }

  if (primaryError) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#EFECE6] to-[#E3DFD6] p-6 text-center ${aspectClass} ${className}`}
      >
        <Package className="h-7 w-7 text-[#8C6D32]" strokeWidth={1.5} />
        <span className="text-xs font-medium text-[#52525B]">{alt}</span>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden bg-[#EFECE6] ${aspectClass} ${className}`}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setPrimaryError(true)}
        className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
      />
    </div>
  );
}
