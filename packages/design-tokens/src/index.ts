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
  coral: "#ef7963",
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
  drop: "M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z",
  brand: "M4 20v-3m5 3v-7m5 7V9m5 11V4",
  search: "M16 16l4.5 4.5M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  close: "m6 6 12 12M18 6 6 18",
  folder: "M3 7h7l2 2h9v10H3Z",
  timer: "M9 3h6m-3 9V8m7-2 2 2m-1 4a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  habit:
    "M7 4v3m10-3v3M4 10h16M5 6h14a1 1 0 0 1 1 1v13H4V7a1 1 0 0 1 1-1Zm3 9 2 2 5-5",
  target:
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-5 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-4 0h.01",
  chart: "M4 4v16h16M8 16v-4m4 4V8m4 8V5",
  expand: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  activity: "M2 10v4m4-7v10m12-10v10m4-7v4M6 12h12",
  food: "M5 3v6a3 3 0 0 0 6 0V3M8 3v18m10-18c-2 1-3 3-3 5v5h4m0-10v18",
  pulse: "M2 12h5l2-5 4 10 2-5h7",
  mail: "M3 5h18v14H3Zm0 1 9 7 9-7",
  account:
    "M20 21H4v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6Zm-4-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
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
