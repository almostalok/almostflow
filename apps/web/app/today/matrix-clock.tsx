import { clockGlyphs } from "@almostflow/design-tokens";

export function MatrixClock({
  value,
  className,
}: {
  value: string;
  className: string;
}) {
  return (
    <div className={className}>
      <svg viewBox="0 0 28 8" role="img" aria-label={"Local time " + value}>
        {Array.from(value, (glyph, position) => {
          const start =
            (position < 2
              ? position * 6
              : position === 2
                ? 12.8
                : 15 + (position - 3) * 6) + 0.5;
          return (clockGlyphs[glyph] ?? clockGlyphs["–"]).flatMap((row, y) =>
            (glyph === ":" ? [1] : [16, 8, 4, 2, 1]).map((bit, x) =>
              row & bit ? (
                <circle
                  key={position + ":" + y + ":" + x}
                  cx={start + x}
                  cy={0.65 + y * 1.1}
                  r=".34"
                />
              ) : null,
            ),
          );
        })}
      </svg>
    </div>
  );
}
