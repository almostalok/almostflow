import { iconPaths, type IconName } from "@almostflow/design-tokens";

const symbols = {
  eye: "M2 12Q12 -4 22 12Q12 28 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0Z",
  hidden:
    "M3 3l18 18M2 12q4-6 7-6M8 6Q5 7 2 12q5 8 13 6M12 5q6 0 10 7l-3 4M9 9a4 4 0 0 0 6 6",
  studio:
    "M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2M10 9l5 3-5 3Z",
  spark:
    "M12 2c.9 6.6 3.4 9.1 10 10-6.6.9-9.1 3.4-10 10-.9-6.6-3.4-9.1-10-10C8.6 11.1 11.1 8.6 12 2Z",
  check: "m5 12 4.5 4.5L19 7",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  swap: "M4 7h16l-4-4M20 17H4l4 4",
  clock: "M21 12a9 9 0 11-18 0 9 9 0 0118 0ZM12 7v5l3 2",
  down: "m6 9 6 6 6-6",
  moon: "M20 15A9 9 0 019 3a9 9 0 1011 12Z",
  today:
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 11-10 0 5 5 0 0110 0Z",
} as const;
const glyphs = { ...iconPaths, ...symbols };
export function Icon({
  name,
  size = 22,
}: {
  name: IconName | keyof typeof symbols;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.2 : name === "brand" ? 2.8 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={glyphs[name]}
        fill={name === "play" ? "currentColor" : undefined}
      />
    </svg>
  );
}
