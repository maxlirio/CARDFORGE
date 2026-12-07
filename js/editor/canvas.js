// CanvasEngine: a reusable Konva stage that hosts one card.
// Shared by the editor (interactive) and the builder (locked layout + fillable slots).
//
// Coordinate model: nodes live in CARD pixel space (0..width, 0..height).
// The stage is scaled/translated to fit the host element; wheel + buttons zoom,
// space-drag or middle-mouse pans.

const Konva = window.Konva;

// Real-card corner radius (~3.5mm @ 300dpi ≈ 5% of the short side).
export function cardCornerRadius(width, height) {
  return Math.round(Math.min(width, height) * 0.05);
}

// Trace a rounded-rect path onto a (Konva) 2D context — used for clipping the card.
export function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// The card's outline: rounded rect normally, a circle for round tokens.
export function cardClipPath(ctx, w, h, shape) {
  if (shape === "circle") {
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
    ctx.closePath();
  } else {
    roundRectPath(ctx, 0, 0, w, h, cardCornerRadius(w, h));
  }
}

// background corner radius matching that outline (a square rect with r=w/2 IS a circle)
export function cardBgRadius(w, h, shape) {
  return shape === "circle" ? Math.min(w, h) / 2 : cardCornerRadius(w, h);
}

// Apply a shape's fade (fadeDir/fadeAmt attrs) as an alpha gradient on its fill.
// Re-run after the fill color or the shape's size changes; a serialized template
// carries the resulting gradient attrs, so builder/export need no extra work.
export function applyFade(node) {
  const dir = node.getAttr("fadeDir") || "none";
  const color = node.fill();
  if (dir === "none" || !color || typeof color !== "string" || !color.startsWith("#")) {
    node.fillPriority("color");
    return;
  }
  const amt = Math.min(1, Math.max(0.05, node.getAttr("fadeAmt") ?? 0.5));
  const [r, g, b] = hexToRgbParts(color);
  const solid = `rgba(${r},${g},${b},1)`, clear = `rgba(${r},${g},${b},0)`;
  const stops = [0, solid, Math.max(0, 1 - amt), solid, 1, clear];

  const isEll = node.className === "Ellipse";
  const w = isEll ? node.radiusX() * 2 : node.width();
  const h = isEll ? node.radiusY() * 2 : node.height();
  const x0 = isEll ? -w / 2 : 0, y0 = isEll ? -h / 2 : 0; // ellipses are centre-origin

  if (dir === "edges") {
    const c = { x: x0 + w / 2, y: y0 + h / 2 };
    node.fillRadialGradientStartPoint(c);
    node.fillRadialGradientEndPoint(c);
    node.fillRadialGradientStartRadius(0);
    node.fillRadialGradientEndRadius(isEll ? Math.max(w, h) / 2 : Math.hypot(w, h) / 2);
    node.fillRadialGradientColorStops(stops);
    node.fillPriority("radial-gradient");
  } else {
    const [from, to] = {
      right: [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }],
      left:  [{ x: x0 + w, y: y0 }, { x: x0, y: y0 }],
      down:  [{ x: x0, y: y0 }, { x: x0, y: y0 + h }],
      up:    [{ x: x0, y: y0 + h }, { x: x0, y: y0 }],
    }[dir];
    node.fillLinearGradientStartPoint(from);
    node.fillLinearGradientEndPoint(to);
    node.fillLinearGradientColorStops(stops);
    node.fillPriority("linear-gradient");
  }
}

// Fade a placed image (same fadeDir/fadeAmt attrs as shapes) by cutting an alpha
// gradient into a copy of the picture. The untouched picture is kept on the node
// so the fade can be changed or removed; only `src` and the two attrs are saved.
// "edges" fades all four sides in toward the middle.
export function applyImageFade(node) {
  const cur = node.image();
  const src = cur && cur._cfFadeOf ? cur._cfFadeOf : cur;
  if (!src) return;
  const dir = node.getAttr("fadeDir") || "none";
  if (dir === "none") { if (cur !== src) node.image(src); return; }
  const amt = Math.min(1, Math.max(0.05, node.getAttr("fadeAmt") ?? 0.5));
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  if (!w || !h) return;

  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(src, 0, 0, w, h);
  ctx.globalCompositeOperation = "destination-in";
  const cut = (x0, y0, x1, y1, stops) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [at, a] of stops) g.addColorStop(at, `rgba(0,0,0,${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  const oneWay = [[0, 1], [Math.max(0, 1 - amt), 1], [1, 0]];
  if (dir === "right") cut(0, 0, w, 0, oneWay);
  else if (dir === "left") cut(w, 0, 0, 0, oneWay);
  else if (dir === "down") cut(0, 0, 0, h, oneWay);
  else if (dir === "up") cut(0, h, 0, 0, oneWay);
  else { // edges: the same band width on every side
    const band = (amt * Math.min(w, h)) / 2;
    const bx = Math.min(0.5, band / w), by = Math.min(0.5, band / h);
    cut(0, 0, w, 0, [[0, 0], [bx, 1], [1 - bx, 1], [1, 0]]);
    cut(0, 0, 0, h, [[0, 0], [by, 1], [1 - by, 1], [1, 0]]);
  }
  c._cfFadeOf = src;
  node.image(c);
}

function hexToRgbParts(hex) {
  const h = hex.length === 4 ? "#" + hex.slice(1).split("").map((c) => c + c).join("") : hex;
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
}

export class CanvasEngine {
  constructor(hostEl, { width, height, shape }) {
    this.host = hostEl;
    this.width = width;
    this.height = height;
    this.shape = shape === "circle" ? "circle" : "rect";
    this.selection = [];        // currently selected nodes (supports multi-select)
    this.emptyDrag = "marquee"; // what an empty-area drag does: marquee | pan | none
    this._handlers = {};
    this._spaceDown = false;

    hostEl.innerHTML = "";
    this.stage = new Konva.Stage({
      container: hostEl,
      width: hostEl.clientWidth || 800,
      height: hostEl.clientHeight || 600,
    });

    this.layer = new Konva.Layer();      // card background + user content
    this.uiLayer = new Konva.Layer();    // transformer + guides (never exported)
    this.stage.add(this.layer);
    this.stage.add(this.uiLayer);

    // all content lives in a root group pivoted on the card centre, so the whole card
    // can be rotated (builder orientation) without touching individual nodes. At 0°
    // this is an identity transform — the editor is unaffected.
    this.rotation = 0;
    this.cardRadius = cardBgRadius(width, height, this.shape);
    // clip everything to the card outline (rounded rect, or circle for tokens):
    // anything drawn past the card edge is cut off.
    this.root = new Konva.Group({
      x: width / 2, y: height / 2, offsetX: width / 2, offsetY: height / 2,
      clipFunc: (ctx) => cardClipPath(ctx, this.width, this.height, this.shape),
    });
    this.layer.add(this.root);

    // card background (white, shaped like the real card). role=background -> part of export.
    this.background = new Konva.Rect({
      x: 0, y: 0, width, height, fill: "#ffffff", cornerRadius: this.cardRadius,
      name: "card-bg", listening: true,
    });
    this.background.setAttr("role", "background");
    this.root.add(this.background);

    this.transformer = new Konva.Transformer({
      rotateEnabled: true,
      borderStroke: "#6d8bff",
      anchorStroke: "#6d8bff",
      anchorFill: "#14161c",
      anchorSize: 9,
      keepRatio: false,
    });
    this.uiLayer.add(this.transformer);

    this._wireZoomPan();
    this._wirePointer();
    this._wireResize();
    this.fit();
  }

  /* -------------------- events -------------------- */
  on(evt, cb) { (this._handlers[evt] ||= []).push(cb); }
  _emit(evt, payload) { (this._handlers[evt] || []).forEach((cb) => cb(payload)); }

  /* -------------------- view transform -------------------- */
  get rotated() { return this.rotation % 180 !== 0; }
  get effWidth() { return this.rotated ? this.height : this.width; }
  get effHeight() { return this.rotated ? this.width : this.height; }

  setRotation(deg) {
    this.rotation = ((deg % 360) + 360) % 360;
    this.root.rotation(this.rotation);
    this.fit();
  }

  fit() {
    const pad = 40;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.stage.size({ width: w, height: h });
    const scale = Math.min((w - pad) / this.effWidth, (h - pad) / this.effHeight);
    this.stage.scale({ x: scale, y: scale });
    // the card centre maps to (width/2, height/2) in layer coords for any rotation
    this.stage.position({ x: w / 2 - scale * (this.width / 2), y: h / 2 - scale * (this.height / 2) });
    this.stage.batchDraw();
    this._emit("zoom", scale);
  }

  zoomBy(factor) {
    const old = this.stage.scaleX();
    const next = Math.max(0.05, Math.min(8, old * factor));
    const center = { x: this.stage.width() / 2, y: this.stage.height() / 2 };
    const rel = {
      x: (center.x - this.stage.x()) / old,
      y: (center.y - this.stage.y()) / old,
    };
    this.stage.scale({ x: next, y: next });
    this.stage.position({ x: center.x - rel.x * next, y: center.y - rel.y * next });
    this.stage.batchDraw();
    this._emit("zoom", next);
  }

  get zoom() { return this.stage.scaleX(); }

  _wireZoomPan() {
    this.stage.on("wheel", (e) => {
      e.evt.preventDefault();
      const old = this.stage.scaleX();
      const pointer = this.stage.getPointerPosition();
      const rel = { x: (pointer.x - this.stage.x()) / old, y: (pointer.y - this.stage.y()) / old };
      const dir = e.evt.deltaY > 0 ? 1 / 1.08 : 1.08;
      const next = Math.max(0.05, Math.min(8, old * dir));
      this.stage.scale({ x: next, y: next });
      this.stage.position({ x: pointer.x - rel.x * next, y: pointer.y - rel.y * next });
      this.stage.batchDraw();
      this._emit("zoom", next);
    });

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space") this._spaceDown = true;
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this._spaceDown = false;
    });
  }

  _wireResize() {
    this._ro = new ResizeObserver(() => this.fit());
    this._ro.observe(this.host);
  }

  /* -------------------- pointer routing -------------------- */
  // converts a stage pointer position to card coordinates
  toCard(pos) {
    const s = this.stage.scaleX();
    return { x: (pos.x - this.stage.x()) / s, y: (pos.y - this.stage.y()) / s };
  }

  _wirePointer() {
    let panning = false, panStart = null;
    let marquee = null, marqueeStart = null;

    this.stage.on("mousedown touchstart", (e) => {
      const pointer = this.stage.getPointerPosition();
      const onEmpty = e.target === this.stage || e.target === this.background;
      // pan with space held or the middle mouse button (always available)
      if (this._spaceDown || e.evt.button === 1 || (onEmpty && this.emptyDrag === "pan")) {
        panning = true;
        panStart = { x: pointer.x - this.stage.x(), y: pointer.y - this.stage.y() };
        return;
      }
      // select tool + empty drag => marquee multi-select
      if (this.emptyDrag === "marquee" && onEmpty) {
        const c = this.toCard(pointer);
        marqueeStart = c;
        marquee = new Konva.Rect({
          x: c.x, y: c.y, width: 0, height: 0,
          fill: "rgba(109,139,255,0.12)", stroke: "#6d8bff",
          strokeWidth: 1 / this.zoom, dash: [4, 4], listening: false,
        });
        this.uiLayer.add(marquee);
        if (!e.evt.shiftKey) this.clearSelection();
        return;
      }
      this._emit("pointerdown", { card: this.toCard(pointer), target: e.target, onEmpty, evt: e });
    });

    this.stage.on("mousemove touchmove", () => {
      const pointer = this.stage.getPointerPosition();
      if (panning && panStart) {
        this.stage.position({ x: pointer.x - panStart.x, y: pointer.y - panStart.y });
        this.stage.batchDraw();
        return;
      }
      if (marquee && marqueeStart) {
        const c = this.toCard(pointer);
        marquee.position({ x: Math.min(marqueeStart.x, c.x), y: Math.min(marqueeStart.y, c.y) });
        marquee.size({ width: Math.abs(c.x - marqueeStart.x), height: Math.abs(c.y - marqueeStart.y) });
        this.uiLayer.batchDraw();
        return;
      }
      this._emit("pointermove", { card: this.toCard(pointer) });
    });

    this.stage.on("mouseup touchend", (e) => {
      if (panning) { panning = false; panStart = null; return; }
      if (marquee) {
        this._finishMarquee(marquee, e.evt.shiftKey);
        marquee.destroy(); marquee = null; marqueeStart = null;
        this.uiLayer.batchDraw();
        return;
      }
      const pointer = this.stage.getPointerPosition();
      this._emit("pointerup", { card: this.toCard(pointer), target: e.target });
    });
  }

  _finishMarquee(rect, additive) {
    const box = { x: rect.x(), y: rect.y(), width: rect.width(), height: rect.height() };
    if (box.width < 3 && box.height < 3) return; // a click, not a drag (deselect handled on down)
    const hits = this.contentNodes().filter((n) => {
      const b = n.getClientRect({ relativeTo: this.layer });
      return box.x < b.x + b.width && box.x + box.width > b.x &&
             box.y < b.y + b.height && box.y + box.height > b.y;
    });
    this.selectMany(additive ? [...this.selection, ...hits] : hits);
  }

  /* -------------------- selection -------------------- */
  selectMany(nodes) {
    // de-dupe while preserving order
    this.selection = nodes.filter((n, i) => n && nodes.indexOf(n) === i);
    this.transformer.nodes(this.selection);
    this.syncRatioLock();
    this.uiLayer.batchDraw();
    this._emit("select", this.selection);
  }

  // Images keep their proportions when resized: corner handles only, scaling both
  // sides together. Unticking "Keep proportions" on an image (lockRatio=false)
  // brings back the side handles and free stretching.
  syncRatioLock() {
    const lock = this.selection.some(isRatioLocked);
    this.transformer.keepRatio(lock);
    this.transformer.enabledAnchors(lock
      ? ["top-left", "top-right", "bottom-left", "bottom-right"]
      : ["top-left", "top-center", "top-right", "middle-right", "middle-left", "bottom-left", "bottom-center", "bottom-right"]);
    this.uiLayer.batchDraw();
  }

  select(node) { this.selectMany(node ? [node] : []); }

  toggleInSelection(node) {
    if (this.selection.includes(node)) this.selectMany(this.selection.filter((n) => n !== node));
    else this.selectMany([...this.selection, node]);
  }

  clearSelection() { this.selectMany([]); }

  // convenience for single-node property editing
  get selected() { return this.selection.length === 1 ? this.selection[0] : null; }

  /* -------------------- content helpers -------------------- */
  addNode(node) {
    this.root.add(node);
    this.layer.batchDraw();
  }

  // user content (excludes the card background)
  contentNodes() {
    return this.root.getChildren((n) => n.getAttr("role") !== "background");
  }

  destroy() {
    this._ro?.disconnect();
    this.stage.destroy();
  }
}

// An image holds its proportions unless the user has unticked the lock on it.
export function isRatioLocked(node) {
  return !!node && node.className === "Image" && node.getAttr("lockRatio") !== false;
}
