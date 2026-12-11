import { iconPaths, type IconName } from "@almostflow/design-tokens";

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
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
        d={iconPaths[name]}
        fill={name === "play" ? "currentColor" : undefined}
      />
    </svg>
  );
}
