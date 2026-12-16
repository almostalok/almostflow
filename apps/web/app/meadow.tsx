"use client";
import { useEffect, useState } from "react";
export const sections = [
  "Weekly review",
  "Publishing",
  "Water",
  "Voice capture",
] as const;
const initial = {
  scene: "Meadow",
  accent: "Sunflower",
  photo: "",
  hidden: [] as string[],
};
type Settings = typeof initial;
export function useAppearance(owner?: string) {
  const key = "almostflow.appearance." + owner;
  const [state, set] = useState<{ key: string; settings: Settings }>();
  const [notice, warn] = useState("");
  useEffect(() => {
    if (!owner) return;
    function load() {
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        set({ key, settings: { ...initial, ...saved } });
      } catch {
        warn("Couldn’t read your appearance preferences.");
      }
    }
    load();
    window.addEventListener("almostflow:appearance", load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener("almostflow:appearance", load);
      window.removeEventListener("storage", load);
    };
  }, [key, owner]);
  const settings = state?.key === key ? state.settings : initial;
  function update(change: Partial<Settings>) {
    try {
      localStorage.setItem(key, JSON.stringify({ ...settings, ...change }));
      window.dispatchEvent(new Event("almostflow:appearance"));
      warn("");
    } catch {
      warn("Browser storage unavailable. Changes were not saved.");
    }
  }
  return { settings, update, notice };
}
export function Scenery({ owner }: { owner?: string }) {
  const {
    settings: { accent, scene },
  } = useAppearance(owner);
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.accent = accent;
    html.dataset.scene = scene;
    function tint() {
      const d = new Date(),
        t = d.getHours() + d.getMinutes() / 60;
      const dusk = Math.max(
        0,
        1 - Math.min(Math.abs(t - 18), Math.abs(t - 6)) / 2,
      );
      const evening = Math.min(1, Math.max(0, Math.abs(t - 12) - 6) / 2);
      html.style.setProperty(
        "--tint",
        scene === "Automatic"
          ? "rgba(255,171,104," + dusk * 0.48 + ")"
          : scene === "Sunset"
            ? "#ffb67572"
            : "transparent",
      );
      html.style.setProperty(
        "--night",
        scene === "Automatic" ? String(evening * 0.42) : "0",
      );
    }
    tint();
    const id = setInterval(tint, 60000);
    return () => {
      clearInterval(id);
      delete html.dataset.scene;
      delete html.dataset.accent;
      html.style.removeProperty("--tint");
      html.style.removeProperty("--night");
    };
  }, [accent, scene]);
  return null;
}
export function Appearance({ owner }: { owner: string }) {
  const { settings, update, notice } = useAppearance(owner);
  const [problem, error] = useState("");
  async function upload(file?: File) {
    if (!file) return;
    try {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 8000000
      )
        throw Error();
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 192;
      canvas
        .getContext("2d")!
        .drawImage(
          img,
          (img.width - side) / 2,
          (img.height - side) / 2,
          side,
          side,
          0,
          0,
          192,
          192,
        );
      img.close();
      update({ photo: canvas.toDataURL("image/jpeg", 0.85) });
      error("");
    } catch {
      error("Choose a valid JPEG, PNG or WebP up to 8 MB.");
    }
  }
  return (
    <div className="appearance">
      <label>
        Landscape
        <select
          value={settings.scene}
          onChange={(e) => update({ scene: e.target.value })}
        >
          {["Meadow", "Classic hills", "Automatic", "Sunset", "Open sky"].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
      </label>
      <label>
        Accent
        <select
          value={settings.accent}
          onChange={(e) => update({ accent: e.target.value })}
        >
          {["Sunflower", "Mint", "Peach"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label>
        Profile photo · this browser
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => void upload(e.target.files?.[0])}
        />
      </label>
      {settings.photo && (
        <button onClick={() => update({ photo: "" })}>Remove photo</button>
      )}
      {sections.map((title) => (
        <label key={title}>
          <input
            type="checkbox"
            checked={!settings.hidden.includes(title)}
            onChange={(e) =>
              update({
                hidden: e.target.checked
                  ? settings.hidden.filter((s) => s !== title)
                  : [...settings.hidden, title],
              })
            }
          />{" "}
          {title}
        </label>
      ))}
      {(notice || problem) && <p role="alert">{notice || problem}</p>}
    </div>
  );
}
