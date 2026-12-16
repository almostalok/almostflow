import Link from "next/link";

import styles from "./brand.module.css";

export function BrandMark({ size = 23 }: { size?: number }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 39 35">
        <path
          d="M2 31 15.6 5.9Q17.3 2.8 20.8 2.8H26L12 28.3Q10.5 31 7.4 31Z"
          fill="#ff762d"
        />
        <path
          d="M17 31 27.9 11.2 36 26.3Q38.4 31 33.3 31H29L27.6 28Q26 24.5 23 27.6L19.8 31Z"
          fill="#ffb575"
        />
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
      <BrandMark size={large ? 36 : 32} />
      <span>almostflow</span>
    </Link>
  );
}
