import { clockDots, clockViewBox } from "@almostflow/design-tokens";

export function MatrixClock({
  value,
  className,
}: {
  value: string;
  className: string;
}) {
  return (
    <div className={className}>
      <svg viewBox={clockViewBox} role="img" aria-label={"Local time " + value}>
        {clockDots(value).map(({ x, y, radius }) => (
          <circle key={x + ":" + y} cx={x} cy={y} r={radius} />
        ))}
      </svg>
    </div>
  );
}
