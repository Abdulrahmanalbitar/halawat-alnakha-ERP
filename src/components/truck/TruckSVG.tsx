/** Side-view truck used when WebGL is not available, and as the small icon in lists. */
export function TruckSVG({ width = 520, mini = false }: { width?: number; mini?: boolean }) {
  return (
    <svg viewBox="0 0 520 170" width={width} style={{ maxWidth: '100%' }} direction="ltr" aria-label="شاحنة حلاوة النكهة المبردة">
      <defs>
        <linearGradient id="tb" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#E9E5EC" />
        </linearGradient>
        <linearGradient id="cab" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#DCD7E0" />
        </linearGradient>
        <linearGradient id="gl" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#2B3646" />
          <stop offset=".55" stopColor="#141B26" />
          <stop offset="1" stopColor="#3A4658" />
        </linearGradient>
        <radialGradient id="sh" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#2A0C25" stopOpacity=".28" />
          <stop offset="1" stopColor="#2A0C25" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="260" cy="150" rx="250" ry="12" fill="url(#sh)" />
      <rect x="8" y="22" width="370" height="104" rx="6" fill="url(#tb)" stroke="#D9D3DE" />
      {Array.from({ length: 30 }).map((_, i) => (
        <line key={i} x1={20 + i * 12} x2={20 + i * 12} y1="24" y2="124" stroke="#3F1337" strokeOpacity=".04" />
      ))}
      <path d="M8 100 C 120 86, 230 128, 378 96 L378 126 L8 126 Z" fill="#3F1337" />
      <path d="M8 96 C 120 82, 230 124, 378 92" stroke="#C4A2D5" strokeWidth="3" fill="none" />
      {!mini && (
        <g transform="translate(300 40)">
          <path
            d="M18 2c1 0 1.9.6 2.4 1.4l10.6 18.4c1 1.8-.3 4.2-2.4 4.2H7.4c-2.1 0-3.4-2.4-2.4-4.2L15.6 3.4C16.1 2.6 17 2 18 2z"
            fill="none"
            stroke="#3F1337"
            strokeWidth="2"
          />
          <path d="M18 8.6c2.8 3.8 4.4 6.2 4.4 8.4a4.4 4.4 0 0 1-8.8 0c0-2.2 1.6-4.6 4.4-8.4z" fill="#3F1337" />
        </g>
      )}
      {!mini && (
        <text x="290" y="62" textAnchor="end" fontSize="22" fontWeight="700" fill="#3F1337" fontFamily="IBM Plex Sans Arabic">
          حلاوة <tspan fill="#AC82C2">النكهة</tspan>
        </text>
      )}
      {!mini && (
        <text x="290" y="78" textAnchor="end" fontSize="9" fill="#7A7380" fontFamily="IBM Plex Sans Arabic">
          استيراد وتوزيع المواد الغذائية
        </text>
      )}
      <rect x="378" y="40" width="10" height="44" rx="3" fill="#E8E4EB" stroke="#CFC8D4" />
      <rect x="386" y="116" width="40" height="10" fill="#2A2730" />
      <path d="M408 30 h62 a14 14 0 0 1 14 14 v70 h-76 z" fill="url(#cab)" stroke="#CFC8D4" />
      <path d="M470 38 h8 a8 8 0 0 1 8 8 v30 h-16 z" fill="url(#gl)" />
      <rect x="420" y="40" width="40" height="30" rx="3" fill="url(#gl)" />
      <rect x="408" y="92" width="76" height="8" fill="#3F1337" />
      <rect x="408" y="89" width="76" height="2" fill="#C4A2D5" />
      <rect x="482" y="98" width="14" height="22" rx="3" fill="#2A2730" />
      <rect x="485" y="102" width="9" height="5" rx="1" fill="#FFF3C9" />
      {[
        [60, 0],
        [92, 0],
        [124, 0],
        [420, 0],
        [470, 0],
      ].map(([x]) => (
        <g key={x}>
          <circle cx={x} cy="132" r="15" fill="#1C1A20" />
          <circle cx={x} cy="132" r="8" fill="#C6C7CD" />
          <circle cx={x} cy="132" r="2.5" fill="#8B8C92" />
        </g>
      ))}
    </svg>
  );
}
