/** The in-app mark: a cream measuring-stem, one new leaf, a coral bud. */
export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false" className="brand-mark">
      <rect width="512" height="512" rx="132" fill="var(--pine)" />
      <g transform="translate(256 256) scale(0.92) translate(-256 -256)">
        <path d="M236 388 C236 300 232 228 228 152" fill="none" stroke="#F8F1E2" strokeWidth="38" strokeLinecap="round" />
        <path d="M240 318 H270 M238 272 H262 M235 226 H266" fill="none" stroke="#1E4B3F" strokeWidth="9" strokeLinecap="round" />
        <path d="M246 218 C262 144 334 102 420 108 C404 186 338 234 246 218 Z" fill="#A9C79F" />
        <path d="M262 206 C304 176 350 146 398 124" fill="none" stroke="#1E4B3F" strokeWidth="8" strokeLinecap="round" opacity=".55" />
        <circle cx="223" cy="140" r="38" fill="#E4633F" />
      </g>
    </svg>
  );
}

/** SVG sparkline used in the empty state: a quiet rising rule waiting for its first dot. */
export function EmptyGlyph() {
  return (
    <svg className="empty-glyph" width="150" height="72" viewBox="0 0 150 72" aria-hidden="true" focusable="false">
      <path d="M6 60 C30 59 44 55 58 46 C76 34 96 24 144 9" fill="none" stroke="var(--sage)" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1 6" />
      <path d="M6 60H144" stroke="var(--line)" strokeWidth="1" />
      <circle cx="105" cy="21.2" r="5.2" fill="var(--coral)" />
      <circle cx="105" cy="21.2" r="10" fill="none" stroke="var(--coral)" strokeWidth="1" opacity=".35" />
    </svg>
  );
}
