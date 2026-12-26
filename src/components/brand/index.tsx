import type { ProductIcon as PI } from '../../data/types';

export function LogoMark({ size = 32, dark = false }: { size?: number; dark?: boolean }) {
  const stroke = dark ? '#F9F6EF' : '#3F1337';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <path
        d="M32 7c1.8 0 3.4 1 4.3 2.6l19.2 33.3c1.9 3.3-.5 7.6-4.3 7.6H12.8c-3.8 0-6.2-4.3-4.3-7.6L27.7 9.6C28.6 8 30.2 7 32 7z"
        fill="none"
        stroke={stroke}
        strokeWidth="3.6"
        strokeLinejoin="round"
      />
      <path d="M32 19c5 6.9 7.9 11.3 7.9 15.2a7.9 7.9 0 0 1-15.8 0c0-3.9 2.9-8.3 7.9-15.2z" fill={stroke} />
      <path d="M23.5 41.5c4.6 3 12 3.2 17.9-1.6" stroke="#C4A2D5" strokeWidth="3.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}
export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={34} dark={dark} />
      {!compact && (
        <div className="leading-tight">
          <div className="text-[15px] font-bold">
            <span className={dark ? 'text-cream' : 'text-plum-800'}>حلاوة </span>
            <span className="text-lilac-300">النكهة</span>
          </div>
          <div className={dark ? 'text-[9.5px] text-lilac-200/80' : 'text-[9.5px] text-ink-3'}>
            استيراد وتوزيع المواد الغذائية
          </div>
        </div>
      )}
    </div>
  );
}

/** Small vector illustration for each candy family, on the product's own colours. */
export function ProductIcon({ icon, color, color2, size = 36 }: { icon: PI; color: string; color2: string; size?: number }) {
  const g = (() => {
    switch (icon) {
      case 'lollipop':
        return (
          <>
            <rect x="30" y="34" width="4" height="22" rx="2" fill="#F4EDE4" />
            <circle cx="32" cy="24" r="14" fill={color} />
            <path d="M32 24m-9 0a9 9 0 1 0 9-9" stroke={color2} strokeWidth="4" fill="none" strokeLinecap="round" />
          </>
        );
      case 'toffee':
      case 'candy':
      case 'mint':
        return (
          <>
            <path d="M14 32l-8-8v16zM50 32l8-8v16z" fill={color2} />
            <rect x="14" y="21" width="36" height="22" rx="11" fill={color} />
            <path d="M24 24v16M32 23v18M40 24v16" stroke={color2} strokeWidth="2.5" opacity=".7" />
          </>
        );
      case 'gummy':
        return (
          <>
            <circle cx="23" cy="17" r="6" fill={color} />
            <circle cx="41" cy="17" r="6" fill={color} />
            <ellipse cx="32" cy="27" rx="12" ry="11" fill={color} />
            <ellipse cx="32" cy="45" rx="14" ry="13" fill={color} />
            <circle cx="28" cy="25" r="1.6" fill="#fff" />
            <circle cx="36" cy="25" r="1.6" fill="#fff" />
            <ellipse cx="32" cy="45" rx="7" ry="6" fill={color2} opacity=".6" />
          </>
        );
      case 'marshmallow':
        return (
          <>
            <path d="M14 40c0-10 8-6 9-15 2-9 10-9 12-2 3 9 12 4 13 14 1 8-7 12-17 12S14 48 14 40z" fill={color} />
            <path d="M20 38c6-4 10 4 16 0s8 2 10 0" stroke={color2} strokeWidth="5" fill="none" strokeLinecap="round" />
          </>
        );
      case 'gum':
        return (
          <>
            <rect x="12" y="18" width="40" height="28" rx="6" fill={color} />
            <rect x="12" y="27" width="40" height="10" fill={color2} />
            <circle cx="22" cy="32" r="2" fill={color} />
            <circle cx="32" cy="32" r="2" fill={color} />
            <circle cx="42" cy="32" r="2" fill={color} />
          </>
        );
      case 'wafer':
        return (
          <>
            <rect x="10" y="20" width="44" height="24" rx="4" fill={color2} />
            <path d="M10 26h44M10 32h44M10 38h44" stroke={color} strokeWidth="2.5" />
            <path d="M18 20v24M26 20v24M34 20v24M42 20v24" stroke={color} strokeWidth="1.2" opacity=".5" />
          </>
        );
      case 'chocolate':
        return (
          <>
            <rect x="12" y="14" width="40" height="36" rx="4" fill={color} />
            <path d="M12 26h40M12 38h40M25 14v36M39 14v36" stroke="#000" strokeOpacity=".22" strokeWidth="2" />
            <path d="M36 14h16v14z" fill={color2} />
          </>
        );
      case 'biscuit':
        return (
          <>
            <circle cx="32" cy="32" r="19" fill={color} />
            <circle cx="32" cy="32" r="13" fill={color2} />
            <circle cx="25" cy="27" r="1.8" fill={color} />
            <circle cx="38" cy="29" r="1.8" fill={color} />
            <circle cx="31" cy="38" r="1.8" fill={color} />
          </>
        );
      case 'delight':
        return (
          <>
            <rect x="14" y="20" width="16" height="16" rx="3" fill={color} />
            <rect x="34" y="20" width="16" height="16" rx="3" fill={color2} stroke={color} strokeWidth="2" />
            <rect x="24" y="36" width="16" height="16" rx="3" fill={color} opacity=".85" />
            <circle cx="22" cy="28" r="2" fill="#6A994E" />
            <circle cx="32" cy="44" r="2" fill="#6A994E" />
          </>
        );
      case 'dragee':
        return (
          <>
            <ellipse cx="22" cy="26" rx="8" ry="6" fill={color} />
            <ellipse cx="40" cy="24" rx="8" ry="6" fill={color2} />
            <ellipse cx="30" cy="40" rx="8" ry="6" fill={color} opacity=".8" />
            <ellipse cx="45" cy="40" rx="7" ry="5.5" fill={color2} />
          </>
        );
      case 'cotton':
        return (
          <>
            <path d="M24 36l8 20 8-20z" fill="#E9DCC9" />
            <circle cx="24" cy="28" r="10" fill={color} />
            <circle cx="40" cy="28" r="10" fill={color2} />
            <circle cx="32" cy="20" r="11" fill={color} />
          </>
        );
      case 'halawa':
        return (
          <>
            <rect x="12" y="22" width="40" height="24" rx="5" fill={color} />
            <path
              d="M16 30c6 2 10-2 16 0s10 2 16 0M16 38c6 2 10-2 16 0s10 2 16 0"
              stroke={color2}
              strokeWidth="2"
              fill="none"
              opacity=".6"
            />
          </>
        );
    }
  })();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl"
      style={{ width: size, height: size, background: `linear-gradient(140deg, ${color}22, ${color2}33)` }}
    >
      <svg width={size * 0.78} height={size * 0.78} viewBox="0 0 64 64">
        {g}
      </svg>
    </span>
  );
}
