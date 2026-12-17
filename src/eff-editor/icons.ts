const paths: Record<string, string> = {
  folder: "M3 18V5h7l2 3h9v11H3zM3 11h18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5",
  layers: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  settings: "M4 5h16v14H4zM4 10h16M9 10v9",
  sliders: "M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m7 4v6",
  edit: "m4 16 13-13 4 4L8 20l-5 1zM14 6l4 4",
  keys: "m9 6 6 6-6 6-6-6zM14 6l6 6-6 6",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  swap: "M4 8h16l-4-4M20 16H4l4 4",
  grid: "M4 4h16v16H4zM4 12h16M12 4v16",
  fit: "M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5",
  home: "M5 5v14M19 5 8 12l11 7z",
  back: "M7 3 3 7l4 4M3 7h10a7 7 0 1 1-6 11",
  next: "m17 3 4 4-4 4m4-4H11a7 7 0 1 0 6 11",
  play: "M7 4v16l13-8z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  repeat:
    "m16 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4v3m5 9-4-4 4-4m-4 4h13a4 4 0 0 0 4-4v-3",
  once: "M4 12h16m-6-6 6 6-6 6",
  eye: "M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  hidden: "M3 3l18 18M9 5q7-2 13 7l-3 4M5 8l-3 4q6 9 14 6",
  grip: "M9 6h.2M9 12h.2M9 18h.2M15 6h.2M15 12h.2M15 18h.2",
  close: "M5 5l14 14M19 5 5 19",
};
export function icon(name: string) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="${name === "play" || name === "pause" ? "currentColor" : "none"}" stroke="currentColor" stroke-width="${name === "grip" ? 3 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => {
  el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon!));
  if (el.title && !el.textContent) el.setAttribute("aria-label", el.title);
});
