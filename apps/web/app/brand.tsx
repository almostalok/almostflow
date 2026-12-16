import Link from "next/link";

import styles from "./brand.module.css";

export function BrandMark({ size = 23 }: { size?: number }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 32 32">
        <path d="M1 28 14 4h6.5L7.6 28H1Z" fill="#ff762d" />
        <path d="M11.5 28 15 21.5h5.9l-3-5.6L21.3 10 31 28Z" fill="#ffab65" />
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
