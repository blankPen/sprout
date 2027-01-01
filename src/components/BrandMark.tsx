/** The in-app mark: the illustrated sprout girl from the Sprout logo. */
export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <img
      src="/icons/brand-mark.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="brand-mark"
    />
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
