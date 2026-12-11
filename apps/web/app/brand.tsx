import Link from "next/link";
import { Icon } from "./ui-icon";
import styles from "./brand.module.css";

export function BrandMark({ size = 23 }: { size?: number }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      <Icon name="brand" size={size} />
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
      href={href}
      aria-label={label}
      className={styles.wordmark}
      data-large={large}
    >
      <BrandMark size={large ? 43 : 23} />
      <span>almostflow.</span>
    </Link>
  );
}
