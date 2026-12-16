"use client";
import { motion, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import s from "./landing.module.css";

export function Horizon({ quiet }: { quiet: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const sky = useTransform(scrollYProgress, [0, 1], [0, 165]);
  const land = useTransform(scrollYProgress, [0, 1], [0, 43]);
  return (
    <div className={s.scene} ref={ref} aria-hidden="true">
      <motion.div className={s.sky} style={quiet ? {} : { y: sky }}>
        <svg viewBox="0 0 1600 800" preserveAspectRatio="none">
          <defs>
            <pattern
              id="dots"
              width="171"
              height="137"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="12" cy="14" r="1.1" fill="#ffc191" />
              <circle cx="114" cy="36" r=".7" fill="white" />
              <circle cx="56" cy="104" r=".85" fill="#fff7dc" />
              <circle cx="97" cy="89" r=".5" fill="white" />
            </pattern>
            <pattern
              id="net"
              width="76"
              height="76"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 76V0H76"
                fill="none"
                stroke="#ffbf93"
                strokeOpacity=".14"
              />
            </pattern>
          </defs>
          <rect width="1600" height="800" fill="url(#dots)" opacity=".51" />
          <rect width="1600" height="800" fill="url(#net)" />
          {[
            [76, 152],
            [760, 228],
            [912, 76],
            [1444, 228],
            [1520, 76],
            [684, 456],
            [532, 608],
            [1216, 532],
            [988, 380],
            [1368, 456],
          ].map(([x, y]) => (
            <path
              key={x}
              d={"M" + (x - 5) + " " + y + "h10m-5 -5v10"}
              stroke="#ffb17b"
              strokeWidth="1.2"
              opacity=".71"
            />
          ))}
        </svg>
        <div className={s.orbit}>
          <svg viewBox="0 0 720 720">
            <defs>
              <linearGradient id="heat" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#ffd184" />
                <stop offset=".38" stopColor="#ff8c3f" />
                <stop offset=".95" stopColor="#f2450c" />
              </linearGradient>
              <clipPath id="solar">
                <circle cx="360" cy="360" r="167" />
              </clipPath>
            </defs>
            <g stroke="#ffa462" fill="none">
              <circle cx="360" cy="360" r="191" opacity=".49" />
              <circle
                cx="360"
                cy="360"
                r="208"
                strokeWidth="2.8"
                strokeDasharray="1 6"
                opacity=".5"
              />
              <circle cx="360" cy="360" r="254" opacity=".28" />
              <circle cx="360" cy="360" r="323" opacity=".16" />
              <path
                d="M1 360H719M360 28V706"
                opacity=".27"
                strokeDasharray="2 6"
              />
            </g>
            {[
              [360, 106],
              [169, 360],
              [551, 360],
              [539.6, 180.4],
              [80.3, 198.5],
              [233, 140],
            ].map(([cx, cy]) => (
              <circle key={cx} cx={cx} cy={cy} r="3.6" fill="#ff9852" />
            ))}
            <motion.g
              initial={quiet ? false : { y: 85 }}
              animate={{ y: 0 }}
              transition={{ duration: 1.65, ease: [0.16, 1, 0.3, 1] }}
            >
              <circle cx="360" cy="360" r="167" fill="url(#heat)" />
              <g clipPath="url(#solar)" fill="#2e150d">
                {Array.from({ length: 21 }, (_, i) => (
                  <rect
                    key={i}
                    x="190"
                    y={285 + i * 12.7}
                    width="340"
                    height={0.7 + Math.pow(i, 1.18) * 0.36}
                  />
                ))}
              </g>
            </motion.g>
          </svg>
        </div>
      </motion.div>
      <motion.div className={s.range} style={quiet ? {} : { y: land }} />
      <div className={s.fade} />
    </div>
  );
}
