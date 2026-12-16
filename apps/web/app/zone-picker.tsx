"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./ui-icon";
import styles from "./identity.module.css";

export function localClock(zone: string) {
  if (!zone.trim()) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone.trim(),
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
  } catch {
    return "";
  }
}

export function ZonePicker({
  zone,
  change,
  disabled,
}: {
  zone: string;
  change: (s: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const originalZone = useRef(zone);
  useEffect(() => {
    if (!open) return;
    function place() {
      const bounds = input.current?.getBoundingClientRect();
      if (!bounds) return;
      const view = window.visualViewport;
      const top = bounds.top - (view?.offsetTop ?? 0);
      const bottom = (view?.height ?? window.innerHeight) - top - bounds.height;
      setAbove(bottom < 215 && top > bottom);
    }
    place();
    window.visualViewport?.addEventListener("resize", place);
    window.addEventListener("resize", place);
    return () => {
      window.visualViewport?.removeEventListener("resize", place);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  function expand() {
    if (!open) originalZone.current = zone;
    setOpen(true);
  }
  const [search, setSearch] = useState("");
  const [index, move] = useState(-1);
  const normalize = (z: string) => (z === "Asia/Calcutta" ? "Asia/Kolkata" : z);
  const local = normalize(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [count, setCount] = useState(32);
  const options = [
    ...new Set([
      local,
      "UTC",
      "Asia/Kolkata",
      "Europe/London",
      "America/New_York",
      "America/Los_Angeles",
      ...(Intl.supportedValuesOf?.("timeZone") ?? []).map(normalize),
    ]),
  ].filter((z) =>
    z
      .toLowerCase()
      .replaceAll("_", " ")
      .includes(search.trim().replaceAll("_", " ").toLowerCase()),
  );
  function close() {
    setOpen(false);
    setSearch("");
    move(-1);
  }
  function choose(z: string) {
    change(z);
    input.current?.focus();
    close();
  }
  return (
    <div
      className={styles.zone}
      data-above={above}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <label htmlFor="timezone">Time zone</label>
      <div className={styles.zoneBox}>
        <input
          ref={input}
          name="timezone"
          id="timezone"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          aria-controls={id}
          aria-activedescendant={
            open && index >= 0 ? id + "-" + index : undefined
          }
          value={zone}
          required
          disabled={disabled}
          maxLength={100}
          onClick={(e) => {
            if (!open) {
              e.currentTarget.select();
              expand();
            }
          }}
          onChange={(e) => {
            move(-1);
            setCount(32);
            document.getElementById(id)?.scrollTo(0, 0);
            change(e.target.value);
            setSearch(e.target.value);
            expand();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.preventDefault();
              change(originalZone.current);
              close();
            }
            if (
              e.key === "Enter" &&
              open &&
              (index >= 0 || (!localClock(zone) && options.length))
            ) {
              e.preventDefault();
              choose(options[Math.max(0, index)]);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              expand();
              if (!options.length) return;
              const next =
                e.key === "ArrowDown"
                  ? Math.min(options.length - 1, index + 1)
                  : Math.max(0, index - 1);
              move(next);
              if (next >= count) setCount(next + 32);
              requestAnimationFrame(() =>
                document
                  .getElementById(id + "-" + next)
                  ?.scrollIntoView({ block: "nearest" }),
              );
            }
          }}
        />
        <button
          type="button"
          aria-label="Choose time zone"
          aria-expanded={open}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          disabled={disabled}
          onClick={() => {
            if (open) close();
            else {
              input.current?.focus();
              expand();
            }
          }}
        >
          <Icon name="down" size={16} />
        </button>
      </div>
      <div
        className={styles.options}
        id={id}
        role="listbox"
        aria-label="Time zones"
        onScroll={(event) => {
          const el = event.currentTarget;
          if (
            el.scrollTop + el.clientHeight >= el.scrollHeight - 80 &&
            count < options.length
          )
            setCount((v) => v + 32);
        }}
        hidden={!open}
      >
        {open &&
          options.slice(0, count).map((z, i) => (
            <div
              role="option"
              aria-posinset={i + 1}
              aria-setsize={options.length}
              key={z}
              id={id + "-" + i}
              aria-selected={normalize(zone) === z}
              data-active={index === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                choose(z);
              }}
            >
              <span>
                {normalize(zone) === z ? "✓ " : ""}
                {z.replaceAll("_", " ")}
              </span>
              <time>{localClock(z)}</time>
            </div>
          ))}
        {open && !options.length && (
          <p role="status">Enter a city or a valid time zone.</p>
        )}
      </div>
      <div className={styles.zoneHint}>
        <span>
          {localClock(zone)
            ? "Local time · " + localClock(zone)
            : "Choose a valid time zone"}
        </span>
        {normalize(zone) !== local && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => choose(local)}
          >
            Use device time
          </button>
        )}
      </div>
    </div>
  );
}
