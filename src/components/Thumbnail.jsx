import { useState } from 'react';
import { Music } from 'lucide-react';

export default function Thumbnail({ src, alt = '', className = '', iconSize = 24, loading = 'lazy' }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const failed = !src || failedSrc === src;

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br from-fuchsia-600/25 via-zinc-900 to-violet-600/20 ${className}`}
    >
      {failed ? (
        <div className="flex h-full w-full items-center justify-center text-fuchsia-300/60">
          <Music size={iconSize} aria-hidden="true" />
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}
