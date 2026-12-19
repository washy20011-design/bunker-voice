import type { AvatarFrameId, ProfileMediaKind } from './services/userProfile';

export function ProfileAvatarMedia({
  src,
  kind,
  fallbackInitial,
  alt,
  frame = 'none',
  className = '',
  pauseVideo = false,
}: {
  src: string;
  kind: ProfileMediaKind;
  fallbackInitial: string;
  alt: string;
  frame?: AvatarFrameId;
  className?: string;
  pauseVideo?: boolean;
}) {
  const frameClass = frame && frame !== 'none' ? `avatar-frame frame-${frame}` : '';
  return (
    <span className={`profile-avatar-shell ${frameClass} ${className}`}>
      {src ? (
        kind === 'video' && !pauseVideo ? (
          <video
            src={src}
            autoPlay
            loop
            muted
            playsInline
            className="avatar-img"
          />
        ) : kind === 'video' ? (
          <video src={src} muted playsInline className="avatar-img" />
        ) : (
          <img src={src} alt={alt} className="avatar-img" referrerPolicy="no-referrer" />
        )
      ) : (
        fallbackInitial
      )}
    </span>
  );
}

export function ProfileMediaBackground({
  src,
  kind,
  fallbackStyle,
  className = '',
  pauseVideo = false,
  children,
}: {
  src: string;
  kind: ProfileMediaKind;
  fallbackStyle?: React.CSSProperties;
  className?: string;
  pauseVideo?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={`profile-media-bg ${className}`} style={kind === 'video' ? undefined : fallbackStyle}>
      {src && kind === 'video' && (
        <video
          src={src}
          autoPlay={!pauseVideo}
          loop
          muted
          playsInline
          className="profile-media-bg-video"
        />
      )}
      {children}
    </div>
  );
}
