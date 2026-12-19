export function AnimatedMicIcon({ muted, size = 17 }: { muted: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`anim-audio-icon ${muted ? 'is-off' : 'is-on'}`}
      aria-hidden="true"
    >
      <rect x="9" y="2.5" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="2.1" />
      <path
        d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.8 21h6.4"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="3.5"
        y1="3.5"
        x2="20.5"
        y2="20.5"
        stroke="#18191d"
        strokeWidth="4.4"
        strokeLinecap="round"
        className="anim-slash-gap"
      />
      <line
        x1="3.5"
        y1="3.5"
        x2="20.5"
        y2="20.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        className="anim-slash-line"
      />
    </svg>
  );
}

export function AnimatedDeafenIcon({ deafened, size = 17 }: { deafened: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`anim-audio-icon ${deafened ? 'is-off' : 'is-on'}`}
      aria-hidden="true"
    >
      <path
        d="M4 14v-2a8 8 0 0 1 16 0v2"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <rect x="3" y="13" width="4.5" height="7.5" rx="2" stroke="currentColor" strokeWidth="2.1" />
      <rect x="16.5" y="13" width="4.5" height="7.5" rx="2" stroke="currentColor" strokeWidth="2.1" />
      <line
        x1="3.5"
        y1="3.5"
        x2="20.5"
        y2="20.5"
        stroke="#18191d"
        strokeWidth="4.4"
        strokeLinecap="round"
        className="anim-slash-gap"
      />
      <line
        x1="3.5"
        y1="3.5"
        x2="20.5"
        y2="20.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        className="anim-slash-line"
      />
    </svg>
  );
}
