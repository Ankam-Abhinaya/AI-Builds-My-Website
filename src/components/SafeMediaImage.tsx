import { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2 } from 'lucide-react';
import {
  isInternalAssetUrl,
  resolveProjectAssetBlobUrl,
} from '../lib/firebaseProjects';

interface SafeMediaImageProps {
  src?: string;
  alt: string;
  className?: string;
  isPublic?: boolean;
  fallbackLabel?: string;
}

export function SafeMediaImage({
  src,
  alt,
  className = '',
  fallbackLabel,
}: SafeMediaImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    src && !isInternalAssetUrl(src) ? src : ''
  );
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(src && isInternalAssetUrl(src))
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src) {
      setResolvedSrc('');
      setLoading(false);
      return;
    }
    if (!isInternalAssetUrl(src)) {
      setResolvedSrc(src);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setResolvedSrc('');

    resolveProjectAssetBlobUrl(src)
      .then((blobUrl) => {
        if (!active) return;
        setResolvedSrc(blobUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [src]);

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 text-slate-400 border border-slate-200/80 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Loader2 className="w-5 h-5 animate-spin opacity-60" />
      </div>
    );
  }

  if (!src || !resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 border border-slate-200/80 ${className}`}
        role="img"
        aria-label={alt}
      >
        <ImageIcon className="w-6 h-6 mb-1.5 opacity-60" />
        <span className="text-xs font-medium text-slate-500 px-3 text-center truncate max-w-full">
          {fallbackLabel || alt || 'Business Photo'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
