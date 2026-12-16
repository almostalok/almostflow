import Link from "next/link";

import styles from "./brand.module.css";

export function BrandMark({ size = 23 }: { size?: number }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 32 32">
        {Array.from({ length: 8 }, (_, i) => (
          <ellipse
            key={i}
            cx="16"
            cy="6.8"
            rx="2.4"
            ry="6.5"
            fill="currentColor"
            transform={"rotate(" + i * 45 + " 16 16)"}
          />
        ))}
      </svg>
    </span>
  );
}

export function Brand({
  href = "/",
  label = "Almostflow home",
  large = false,
}: {
  href?: string;
  label?: string;
  large?: boolean;
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      aria-label={label}
      className={styles.wordmark}
      data-large={large}
    >
      <BrandMark size={large ? 33 : 29} />
      <span>almostflow</span>
    </Link>
  );
}
