"use client";
import { useRef, useState, useEffect, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { Icon } from "./ui-icon";
export function CardScroll({
  children,
  label,
  kind,
  anchor,
}: {
  children: ReactNode;
  label: string;
  kind: "agenda" | "quick" | "tasks";
  anchor?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [edges, set] = useState(0);
  const reduced = useReducedMotion();
  function update() {
    const el = box.current;
    if (el)
      set(
        (el.scrollTop > 1 ? 1 : 0) |
          (el.scrollTop + el.clientHeight < el.scrollHeight - 1 ? 2 : 0),
      );
  }
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let automaticPosition = 0;
    let viewportWidth = window.innerWidth,
      viewportHeight = window.innerHeight;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (anchor) {
          const current = el.querySelector<HTMLElement>(
            '[data-active="true"], .focusPaper',
          );
          if (current) {
            const before = current.previousElementSibling as HTMLElement | null;
            // Refit after the dock, controls or fonts resize, without undoing a manual scroll.
            const first = before ?? current;
            // WebKit can reset scrollTop during a viewport resize.
            const resized =
              viewportWidth !== window.innerWidth ||
              viewportHeight !== window.innerHeight;
            viewportWidth = window.innerWidth;
            viewportHeight = window.innerHeight;
            if (
              el.clientHeight &&
              (resized || Math.abs(el.scrollTop - automaticPosition) < 2) &&
              el.scrollHeight > el.clientHeight + 1
            ) {
              const target =
                current.offsetTop + current.offsetHeight - first.offsetTop <=
                el.clientHeight - 44
                  ? first
                  : current;
              el.scrollTop = target.offsetTop - 18;
              automaticPosition = el.scrollTop;
            }
          }
        }
        update();
      });
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [anchor]);
  function move(direction: number) {
    const el = box.current;
    if (!el) return;
    el.scrollBy({
      top: direction * Math.max(80, el.clientHeight * 0.76),
      behavior: reduced ? "instant" : "smooth",
    });
  }
  return (
    <div className="cardStack" data-kind={kind} data-edges={edges}>
      <div
        className="cardViewport"
        ref={box}
        role="region"
        aria-label={label}
        tabIndex={edges ? 0 : undefined}
        onScroll={update}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "PageDown" || e.key === "PageUp") {
            e.preventDefault();
            move(e.key === "PageDown" ? 1 : -1);
          }
          if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            e.currentTarget.scrollTop =
              e.key === "Home" ? 0 : e.currentTarget.scrollHeight;
          }
        }}
      >
        {children}
      </div>
      {!!edges && (
        <div className="cardSteps">
          <button
            type="button"
            disabled={!(edges & 1)}
            aria-label={"Scroll " + label + " up"}
            onClick={() => move(-1)}
          >
            <Icon name="down" size={15} />
          </button>
          <button
            type="button"
            disabled={!(edges & 2)}
            aria-label={"Scroll " + label + " down"}
            onClick={() => move(1)}
          >
            <Icon name="down" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
