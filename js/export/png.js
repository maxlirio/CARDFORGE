// PNG export — a single card as an image, at its authored size or any pixel size.

import { renderCardCanvasSized } from "../render.js";
import { modal } from "../ui/modal.js";

export const MAX_PX = 8000; // per side; beyond this browsers start refusing canvases

/* ---- shared "size in pixels" control (PNG export + the print job's JSON mode) ---- */

export function pixelSizeMarkup(prefix, w, h) {
  return `
    <div class="prop-row"><label>Size (px)</label>
      <span style="display:flex;gap:6px;align-items:center">
        <input id="${prefix}-w" type="number" min="1" max="${MAX_PX}" step="1" value="${w}" style="width:70px"/>
        <span class="muted">×</span>
        <input id="${prefix}-h" type="number" min="1" max="${MAX_PX}" step="1" value="${h}" style="width:70px"/>
      </span></div>
    <div class="prop-row"><label>Keep proportions</label><input id="${prefix}-lock" type="checkbox" checked/></div>`;
}

// Wire the inputs made by pixelSizeMarkup. (w, h) is the card's own size, which
// sets the proportions. Returns a getter for { outW, outH, fit }.
export function wirePixelSize(root, prefix, w, h) {
  const wi = root.querySelector(`#${prefix}-w`);
  const hi = root.querySelector(`#${prefix}-h`);
  const lock = root.querySelector(`#${prefix}-lock`);
  const clamp = (v, fallback) => Math.min(MAX_PX, Math.max(1, Math.round(Number(v)) || fallback));
  wi.addEventListener("input", () => { if (lock.checked && Number(wi.value) > 0) hi.value = clamp(Number(wi.value) * h / w, h); });
  hi.addEventListener("input", () => { if (lock.checked && Number(hi.value) > 0) wi.value = clamp(Number(hi.value) * w / h, w); });
  lock.addEventListener("change", () => { if (lock.checked) hi.value = clamp(Number(wi.value) * h / w, h); });
  return () => ({ outW: clamp(wi.value, w), outH: clamp(hi.value, h), fit: lock.checked });
}

export async function exportPNG({ width, height, data, fieldValues, name }) {
  const rotated = (((fieldValues && fieldValues.__rotation) || 0) % 180) !== 0;
  const ew = rotated ? height : width, eh = rotated ? width : height;

  const body = document.createElement("div");
  body.innerHTML = pixelSizeMarkup("png", ew, eh) +
    `<div class="muted" style="margin-top:8px">Card's own size: ${ew}×${eh} px</div>`;
  let read;
  const size = await modal({
    title: "Export PNG", body, confirmText: "Export",
    onMount: (api) => { read = wirePixelSize(body, "png", ew, eh); api._collect = () => read(); },
  });
  if (!size) return;

  const canvas = await renderCardCanvasSized({ width, height, data, fieldValues, ...size });
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = safeName(name) + ".png";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function safeName(s) {
  return (s || "card").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 60) || "card";
}
