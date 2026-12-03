export const palette = {
  background: "#101011",
  panel: "#171718",
  raised: "#1c1c1d",
  field: "#242425",
  border: "#3d3c3d",
  controlBorder: "#686668",
  text: "#f6f0e3",
  muted: "#bbb7af",
  accent: "#d93620",
  accentText: "#ff8b77",
  focus: "#ff8b77",
  alert: "#351c19",
  track: "#373638",
  heat: "#cd5a48",
} as const;

export const clockGlyphs: Readonly<Record<string, readonly number[]>> = {
  "0": [14, 17, 17, 17, 17, 17, 14],
  "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 6, 8, 16, 31],
  "3": [30, 1, 1, 14, 1, 1, 30],
  "4": [2, 6, 10, 18, 31, 2, 2],
  "5": [31, 16, 16, 30, 1, 1, 30],
  "6": [14, 16, 16, 30, 17, 17, 14],
  "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14],
  "9": [14, 17, 17, 15, 1, 1, 14],
  ":": [0, 0, 1, 0, 1, 0, 0],
  "–": [0, 0, 0, 31, 0, 0, 0],
};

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
