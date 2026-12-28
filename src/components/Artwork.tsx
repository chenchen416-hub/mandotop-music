import React, { useEffect, useState } from 'react';
import type { Track } from '../types/music';

interface ArtworkProps {
  track: Pick<Track, 'title' | 'artist' | 'year' | 'palette' | 'coverUrl'>;
  size?: number;
  radius?: number;
  className?: string;
}

export const Artwork: React.FC<ArtworkProps> = ({
  track,
  size,
  radius = 10,
  className = '',
}) => {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
  }, [track.coverUrl]);

  const style: React.CSSProperties = {
    ...(size ? { width: size, height: size } : {}),
    borderRadius: radius,
  };

  const gradient = `linear-gradient(135deg, ${track.palette[0]}, ${track.palette[1]} 60%, ${track.palette[2]})`;
  const showImage = Boolean(track.coverUrl) && !imgError;

  return (
    <div className={`artwork-box ${className}`} style={style}>
      <div className="artwork-fallback" style={{ background: gradient }}>
        <span
          className="artwork-fallback-title"
          style={{
            fontSize: size && size <= 54 ? 11 : size && size <= 120 ? 15 : 28,
          }}
        >
          {track.title.slice(0, 6)}
        </span>
        {(!size || size >= 64) && (
          <span className="artwork-fallback-year">{track.year}</span>
        )}
      </div>

      {showImage && (
        <img
          src={track.coverUrl}
          alt={track.title}
          loading="lazy"
          decoding="async"
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgError(true)}
          style={{
            position: 'absolute',
            inset: 0,
            opacity: imgLoaded ? 1 : 0,
            transition: 'opacity 0.28s ease',
          }}
        />
      )}
    </div>
  );
};
