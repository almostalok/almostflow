export const palette = {
  background: "#0f1010",
  panel: "#171819",
  raised: "#1c1c1d",
  field: "#242425",
  border: "#3d3c3d",
  controlBorder: "#686668",
  text: "#f6f0e3",
  clock: "#f7f3eb",
  muted: "#bbb7af",
  accent: "#d93620",
  accentText: "#ff8b77",
  focus: "#ff8b77",
  alert: "#351c19",
  track: "#373638",
  heat: "#cd5a48",
} as const;

// Dot coordinates from the approved clock, in its original display proportions.
type Glyph = {
  columns: readonly number[];
  masks: readonly number[];
  rows?: readonly number[];
};

const standardColumns = [4, 16.5, 29, 41.5, 54];
const standardRows = [4, 15, 25.5, 36.5, 47.5, 60.5, 73.3, 85.2];
const glyphs: Readonly<Record<string, Glyph>> = {
  "0": {
    columns: [3.5, 15.3, 25.8, 36.3, 46.8, 57.4],
    masks: [30, 33, 33, 33, 33, 33, 33, 30],
  },
  "1": { columns: [18.3, 31.8, 44.6], masks: [2, 6, 2, 2, 2, 2, 2, 7] },
  "2": { columns: standardColumns, masks: [14, 17, 1, 2, 4, 8, 16, 31] },
  "3": { columns: standardColumns, masks: [30, 1, 1, 14, 1, 1, 17, 14] },
  "4": {
    columns: [3, 14.7, 25.9, 37, 48.8, 61.3],
    masks: [2, 6, 10, 18, 34, 63, 2, 2],
    rows: [4, 15, 25.8, 36.4, 47.3, 59, 73, 85],
  },
  "5": { columns: standardColumns, masks: [31, 16, 16, 30, 1, 1, 17, 14] },
  "6": { columns: standardColumns, masks: [14, 16, 16, 30, 17, 17, 17, 14] },
  "7": { columns: standardColumns, masks: [31, 1, 2, 4, 8, 8, 8, 8] },
  "8": { columns: standardColumns, masks: [14, 17, 17, 14, 17, 17, 17, 14] },
  "9": {
    columns: [3.5, 14.8, 25.2, 35.5, 46, 56.4],
    masks: [30, 33, 33, 33, 31, 1, 33, 30],
  },
  "–": { columns: standardColumns, masks: [0, 0, 0, 31, 0, 0, 0, 0] },
};

export const clockViewBox = "0 0 329 92";
export function clockDots(value: string) {
  const digits = value.slice(0, 2) + value.slice(-2);
  const offsets = [0, 81.5, 196, 264];
  return [
    ...Array.from(digits, (digit, index) => {
      const {
        columns,
        masks,
        rows = standardRows,
      } = glyphs[digit] ?? glyphs["–"];
      return masks.flatMap((mask, y) =>
        columns.flatMap((x, column) => {
          const bit = 1 << (columns.length - 1 - column);
          return mask & bit
            ? [{ x: x + offsets[index], y: rows[y], radius: 3.8 }]
            : [];
        }),
      );
    }).flat(),
    { x: 168.5, y: 27.3, radius: 4.35 },
    { x: 168.5, y: 64.5, radius: 4.35 },
  ];
}

export const iconPaths = {
  today: "M3 11.5 12 4l9 7.5V21h-6v-6H9v6H3Z",
  calendar:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4",
  tasks:
    "M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2ZM7 12l3 3 7-7",
  more: "M5 12h.01m6.99 0h.01m6.99 0h.01",
  add: "M12 4v16M4 12h16",
  customize:
    "M3 7h8m4 0h6M3 17h3m4 0h11M11 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0Zm-5 10a2 2 0 1 1 4 0 2 2 0 1 1-4 0Z",
  note: "M6 3h8l5 5v13H5V4a1 1 0 0 1 1-1Zm8 0v5h5M8 12h8m-8 4h8",
  previous: "m14 5-7 7 7 7",
  next: "m10 5 7 7-7 7",
  play: "M8 4v16l13-8Z",
} as const;

export type IconName = keyof typeof iconPaths;
