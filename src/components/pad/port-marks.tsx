/** Douala and the coast, with one Grassfields mark. The words name them. */
export const TRADITION: { name: string; d: string }[] = [
  { name: "Vague", d: "M2 15c2-3 4-3 6 0s4 3 6 0 4-3 6 0" },
  { name: "Pirogue", d: "M3 16c2.2 2.6 15.6 2.6 18 0M6 16c1-3 2.6-5 6-5s5 2 6 5M12 11V6.5M9.2 6.5h5.6" },
  { name: "Étoile", d: "M12 3.2l1.7 4.4 4.7.3-3.6 3.1 1.1 4.6L12 13.4 8.1 15.6l1.1-4.6L5.6 7.9l4.7-.3z" },
  { name: "Ndop", d: "M12 3l8 9-8 9-8-9zM12 7l4 5-4 5-4-5z" },
  { name: "Mangrove", d: "M12 20V10M7.5 20c.2-3.4 1.8-5.4 4.5-6.2 2.7.8 4.3 2.8 4.5 6.2M12 10c-2.2-2-2.2-4.2 0-6.2 2.2 2 2.2 4.2 0 6.2" },
  { name: "Filet", d: "M4 4h16v16H4zM4 9h16M4 14h16M9 4v16M14 4v16" },
  { name: "Palme", d: "M12 21V11M12 11C8 9 5 6 4 3M12 11c4-2 7-5 8-8M12 13c-5 1-8 4-7 8M12 13c5 1 8 4 7 8" },
  { name: "Pont", d: "M2 16h20M3 16c1.6-5 4.2-5 5.8 0s4.2 5 5.8 0 4.2-5 5.6 0" },
  { name: "Pagaie", d: "M12 22V9M8 6c.4 2.4 2 4 4 4s3.6-1.6 4-4c0-2.2-1.6-4-4-4s-4 1.8-4 4" },
  { name: "Tam-tam", d: "M7 8h10c0-2.2-2.2-4-5-4s-5 1.8-5 4zm0 0v7c0 2.2 2.2 4 5 4s5-1.8 5-4V8" },
];

export function Mark({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function TraditionRow({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span className="inline-flex flex-wrap items-end justify-between gap-x-2 gap-y-2 text-current">
      {TRADITION.map((mark) => (
        <span key={mark.name} className="flex w-12 flex-col items-center gap-0.5 text-[0.6rem]">
          <Mark d={mark.d} className={className} />
          {mark.name}
        </span>
      ))}
    </span>
  );
}

/** One Mbéatoè (Wouri ghost shrimp, Lepidophthalmus turneranus). ViewBox is tall enough for the full tail fan. */
function MbeatoeMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 136" className={className} aria-hidden>
      <g fill="currentColor">
        <ellipse cx="52" cy="48" rx="16" ry="13" />
        <ellipse cx="78" cy="52" rx="20" ry="14" transform="rotate(18 78 52)" />
        <ellipse cx="104" cy="64" rx="18" ry="13" transform="rotate(32 104 64)" />
        <ellipse cx="124" cy="80" rx="15" ry="12" transform="rotate(48 124 80)" />
        <ellipse cx="136" cy="94" rx="11" ry="9" transform="rotate(60 136 94)" />
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
        <path d="M70 42 C74 52, 74 60, 68 66" />
        <path d="M90 48 C96 60, 94 70, 86 76" />
        <path d="M110 62 C116 74, 112 84, 104 88" />
        <path d="M126 78 C130 88, 126 96, 120 98" />
        <path d="M42 40 C28 14, 12 10, 6 22" />
        <path d="M46 36 C38 10, 22 2, 10 8" />
        <path d="M38 46 L18 40" />
        <path d="M64 66 L56 86" />
        <path d="M78 72 L74 94" />
        <path d="M94 80 L92 102" />
        <path d="M110 90 L112 108" />
        <path d="M46 58 C32 66, 28 80, 42 84 C50 86, 54 76, 48 68" />
        <path d="M42 84 L34 90" />
      </g>
      <g fill="currentColor">
        <path d="M140 96 C154 90, 168 86, 176 78 C170 92, 162 100, 148 104 Z" />
        <path d="M142 100 C160 100, 178 104, 188 112 C170 112, 154 110, 142 106 Z" />
        <path d="M140 102 C150 112, 158 122, 156 132 C146 122, 140 114, 136 106 Z" />
      </g>
      <circle cx="48" cy="46" r="3" fill="#fff" />
      <circle cx="48.6" cy="46" r="1.5" fill="#0a2844" />
    </svg>
  );
}

/** Facing pair of Mbéatoè, the prawns of the Wouri that gave Cameroon its name. Decorative only. */
export function WouriPrawns({ className = "h-10" }: { className?: string }) {
  return (
    <span className={`inline-flex items-end justify-center ${className}`} aria-hidden>
      <MbeatoeMark className="h-full w-auto" />
      <MbeatoeMark className="h-full w-auto -scale-x-100" />
    </span>
  );
}
