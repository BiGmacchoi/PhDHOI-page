/* PhDHOI project page — dataset/sequence picker + two side-by-side peel comparisons. */
(() => {
  "use strict";
  const ASSET_V = 6; // bump when clips or contact files are re-rendered (busts browser cache)

  // Which render goes on top (shown first) and underneath (revealed by peeling) in each pane.
  const PANES = {
    gt: { top: "gt", bottom: "before" },
    ours: { top: "after", bottom: "after_sim" },
  };
  // Panes are stacked instead of side by side when one clip is wider than this.
  const STACK_ASPECT = 3.2;

  const $ = (id) => document.getElementById(id);
  const panesEl = $("panes");
  const state = { manifest: null, ds: -1, seq: 0, playing: true, speed: 1 };

  /* ───────────────────────── page peel (one per pane) ───────────────────────── */

  // Sutherland–Hodgman against one half-plane: keep points where g(p) >= 0.
  function clipPoly(poly, g) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ga = g(a), gb = g(b);
      if (ga >= 0) out.push(a);
      if ((ga >= 0) !== (gb >= 0)) {
        const t = ga / (ga - gb);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  }

  const REST = 0.5;   // resting corner position (fraction of the stage): diagonal split through the centre

  class Peel {
    constructor(paneEl) {
      this.key = paneEl.dataset.pane;
      this.stage = paneEl.querySelector(".peel");
      this.layerTop = paneEl.querySelector(".layer-top");
      this.vTop = paneEl.querySelector('video[data-role="top"]');
      this.vBot = paneEl.querySelector('video[data-role="bottom"]');
      this.canvas = paneEl.querySelector(".peel-fx");
      this.ctx = this.canvas.getContext("2d");
      this.W = 0; this.H = 0; this.dpr = 1;
      // u,v = corner position as a fraction of the stage, so linked panes of any size match.
      this.P = { u: 1, v: 1 };
      this.T = { u: 1, v: 1 };
      this.dragging = false;
      this.raf = 0;
      this.hintA = 1;          // opacity of the on-fold drag hint; fades out after the first interaction
      new ResizeObserver(() => this.resize()).observe(this.stage);
      this.bind();
    }

    // Corner lifted only a little (before the intro runs).
    closedUV() {
      const r = Math.max(14, Math.min(this.W, this.H) * 0.05);
      return { u: 1 - r / (this.W || 1), v: 1 - r / (this.H || 1) };
    }
    // Resting state: peeled halfway, so both layers are visible without any interaction.
    restUV() { return { u: REST, v: REST }; }
    rest() { Object.assign(this.T, this.restUV()); this.kick(); }
    aim(u, v) { this.T.u = u; this.T.v = v; this.kick(); }

    resize() {
      const r = this.stage.getBoundingClientRect();
      if (!r.width) return;
      const first = !this.W;
      this.W = r.width; this.H = r.height;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.W * this.dpr);
      this.canvas.height = Math.round(this.H * this.dpr);
      if (first) { Object.assign(this.P, introDone ? this.restUV() : this.closedUV()); Object.assign(this.T, this.P); }
      this.kick();
    }

    kick() { if (!this.raf) this.raf = requestAnimationFrame(() => this.frame()); }

    frame() {
      this.raf = 0;
      const k = peels.some((p) => p.dragging) ? 0.4 : 0.17;
      this.P.u += (this.T.u - this.P.u) * k;
      this.P.v += (this.T.v - this.P.v) * k;
      let moving = Math.abs(this.T.u - this.P.u) * this.W > 0.3 || Math.abs(this.T.v - this.P.v) * this.H > 0.3;
      if (introDone && hintGone && this.hintA > 0) { this.hintA = Math.max(0, this.hintA - 0.08); moving = true; }
      if (!moving) { this.P.u = this.T.u; this.P.v = this.T.v; }
      this.draw();
      if (moving) this.kick();
    }

    draw() {
      const { W, H, ctx, dpr } = this;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const px = this.P.u * W, py = this.P.v * H;
      const dx = W - px, dy = H - py, L = Math.hypot(dx, dy);
      if (L < 0.5 || !W) { this.layerTop.style.clipPath = "none"; return; }

      // Cut line passes through the pointer, perpendicular to corner→pointer; the corner side is removed.
      const n = { x: dx / L, y: dy / L };
      const M = { x: px, y: py };
      const side = (p) => (p[0] - M.x) * n.x + (p[1] - M.y) * n.y;
      const rect = [[0, 0], [W, 0], [W, H], [0, H]];
      const keep = clipPoly(rect, (p) => -side(p));
      const gone = clipPoly(rect, side);
      this.layerTop.style.clipPath = keep.length >= 3
        ? `polygon(${keep.map((p) => `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`).join(",")})`
        : "polygon(0 0, 0 0, 0 0)";
      if (gone.length < 3) return;

      // Cut edge: a dashed line only (white dashes over a faint dark line so it reads on any background).
      const t = { x: -n.y, y: n.x };
      const far = W + H;
      ctx.beginPath();
      ctx.moveTo(M.x - t.x * far, M.y - t.y * far);
      ctx.lineTo(M.x + t.x * far, M.y + t.y * far);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.stroke();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.stroke();
      ctx.setLineDash([]);
      if (this.hintA > 0 && introDone) this.drawHint(M, n);
    }

    // Handle on the fold: a round knob with arrows pointing both ways across the cut, plus a label.
    drawHint(M, n) {
      const { ctx } = this;
      const a = this.hintA;
      ctx.save();
      ctx.globalAlpha = a;
      const R = 15, arm = 30;
      // arrows along the fold normal (direction the fold moves)
      ctx.strokeStyle = "rgba(255,255,255,0.97)";
      ctx.fillStyle = "rgba(255,255,255,0.97)";
      ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 6;
      ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.lineJoin = "round";
      [1, -1].forEach((sgn) => {
        const ux = n.x * sgn, uy = n.y * sgn;
        const tip = { x: M.x + ux * (R + arm), y: M.y + uy * (R + arm) };
        const base = { x: M.x + ux * (R + 5), y: M.y + uy * (R + 5) };
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
        const px = -uy, py = ux, h = 8;
        ctx.beginPath();
        ctx.moveTo(tip.x + ux * 2, tip.y + uy * 2);
        ctx.lineTo(tip.x - ux * h + px * h * 0.75, tip.y - uy * h + py * h * 0.75);
        ctx.lineTo(tip.x - ux * h - px * h * 0.75, tip.y - uy * h - py * h * 0.75);
        ctx.closePath(); ctx.fill();
      });
      // knob
      ctx.beginPath(); ctx.arc(M.x, M.y, R, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.97)"; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(42,98,201,0.9)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(M.x, M.y, R - 4, 0, Math.PI * 2); ctx.stroke();
      // label pill under the knob
      const label = "Drag to peel · any direction";
      ctx.font = "600 12px Roboto, system-ui, sans-serif";
      const tw = ctx.measureText(label).width, pw = tw + 20, ph = 24;
      const lx = Math.min(this.W - pw - 8, Math.max(8, M.x - pw / 2));
      const ly = Math.min(this.H - ph - 8, M.y + R + arm * 0.2 + 26);
      ctx.fillStyle = "rgba(17,20,28,0.78)";
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(lx, ly, pw, ph, 12) : ctx.rect(lx, ly, pw, ph); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
      ctx.fillText(label, lx + 10, ly + ph / 2 + 0.5);
      ctx.restore();
    }

    bind() {
      const st = this.stage;
      const uvOf = (e) => {
        const r = st.getBoundingClientRect();
        // Pointer at the top-left corner = top video fully peeled off.
        return {
          u: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
          v: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
        };
      };
      st.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        userTouched();
        this.dragging = true;
        st.classList.add("dragging");
        st.setPointerCapture(e.pointerId);
        const { u, v } = uvOf(e);
        group(this).forEach((p) => p.aim(u, v));
        e.preventDefault();
      });
      st.addEventListener("pointermove", (e) => {
        if (!this.dragging) return;
        const { u, v } = uvOf(e);
        group(this).forEach((p) => p.aim(u, v));
      });
      const release = () => {
        if (!this.dragging) return;
        this.dragging = false;
        st.classList.remove("dragging");
        group(this).forEach((p) => p.rest());
      };
      st.addEventListener("pointerup", release);
      st.addEventListener("pointercancel", release);
      st.addEventListener("lostpointercapture", release);

      // Keyboard: hold Space / Enter to peel the top layer almost all the way.
      st.addEventListener("keydown", (e) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        if (e.repeat) return;
        userTouched();
        group(this).forEach((p) => p.aim(0.1, 0.1));
      });
      st.addEventListener("keyup", (e) => {
        if (e.key === " " || e.key === "Enter") group(this).forEach((p) => p.rest());
      });
    }
  }

  const peels = [...panesEl.querySelectorAll(".pane")].map((el) => new Peel(el));
  const group = (p) => ($("link-peel").checked ? peels : [p]);
  $("link-peel").addEventListener("change", () => peels.forEach((p) => p.rest()));

  let introDone = false;
  let hintGone = false;
  const introTimers = [];
  function userTouched() {
    introDone = true;
    hintGone = true;
    peels.forEach((p) => p.kick());
    introTimers.forEach(clearTimeout);
    $("peel-hint").classList.add("gone");
  }
  // First time the viewer is on screen, peel both panes open to the halfway resting state.
  function intro() {
    if (introDone) return;
    introDone = true;
    const go = () => peels.forEach((p) => { if (!p.dragging) p.rest(); });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) go();
    else introTimers.push(setTimeout(go, 350));
  }

  /* ───────────────────────── videos (4 + force map, kept in sync) ───────────────────────── */

  const vForce = $("vid-force");
  const paneVideos = peels.flatMap((p) => [p.vTop, p.vBot]);
  const videos = [...paneVideos];          // the clips currently in use (force map only when available)
  const master = peels[0].vTop;

  const dataset = () => state.manifest.datasets[state.ds];
  const srcFor = (type) => {
    const d = dataset();
    return `static/videos/${d.id}/${type}/${encodeURIComponent(d.sequences[state.seq].id)}.mp4?v=${ASSET_V}`;
  };
  const ready = (v) => new Promise((res) => {
    if (v.readyState >= 2) return res();
    const done = () => { v.removeEventListener("loadeddata", done); v.removeEventListener("error", done); res(); };
    v.addEventListener("loadeddata", done);
    v.addEventListener("error", done);
  });

  let loadToken = 0;
  async function loadVideos() {
    const token = ++loadToken;
    peels.forEach((p) => p.stage.classList.add("loading"));
    peels.forEach((p) => {
      p.vTop.src = srcFor(PANES[p.key].top);
      p.vBot.src = srcFor(PANES[p.key].bottom);
    });
    pauseAll();
    const hasContact = await loadContact(token);
    if (token !== loadToken) return;
    videos.length = 0;
    videos.push(...paneVideos);
    if (hasContact) { vForce.src = srcFor("force"); videos.push(vForce); }
    else vForce.removeAttribute("src");
    await Promise.all(videos.map(ready));
    if (token !== loadToken) return;
    videos.forEach((v) => { v.currentTime = 0; v.playbackRate = state.speed; });
    peels.forEach((p) => p.stage.classList.remove("loading"));
    if (state.playing && inView) playAll();
  }

  function playAll() {
    const t = master.currentTime;
    videos.forEach((v) => { if (v !== master) v.currentTime = t; v.play().catch(() => {}); });
  }
  function pauseAll() { videos.forEach((v) => v.pause()); }

  // Keep every clip locked to the master clip. Small drift is absorbed by nudging the playback rate;
  // only a large drift seeks (with a cooldown). Seeking on every small drift made a clip that decodes a
  // little slower jump back and forth several times a second, which looked like the video shaking.
  const lastSeek = new WeakMap();
  setInterval(() => {
    if (master.paused || !master.duration) return;
    const t = master.currentTime, dur = master.duration;
    const now = performance.now();
    videos.forEach((v) => {
      if (v === master || v.readyState < 2) return;
      if (v.paused) v.play().catch(() => {});
      let d = v.currentTime - t;
      if (d > dur / 2) d -= dur;          // compare across the loop point
      if (d < -dur / 2) d += dur;
      if (Math.abs(d) > 0.35 * Math.max(1, state.speed) && now - (lastSeek.get(v) || 0) > 1500) {
        lastSeek.set(v, now);
        v.currentTime = t;
        v.playbackRate = state.speed;
      } else if (Math.abs(d) > 0.03 * Math.max(1, state.speed)) {
        v.playbackRate = state.speed * Math.min(1.15, Math.max(0.85, 1 - d * 1.5 / Math.max(1, state.speed)));
      } else if (v.playbackRate !== state.speed) {
        v.playbackRate = state.speed;
      }
    });
  }, 250);

  /* ───────────────────────── contact graph ───────────────────────── */

  const FINGER_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"]; // same as the paper
  const FINGER_NAMES = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
  const contactEl = $("contact");
  const gCanvas = $("contact-canvas");
  const gctx = gCanvas.getContext("2d");
  let contact = null;
  let graphRaf = 0;

  function setLegend() {
    $("contact-legend").innerHTML = FINGER_NAMES
      .map((n, i) => `<span><i style="--c:${FINGER_COLORS[i]}"></i>${n}</span>`).join("");
  }
  setLegend();

  async function loadContact(token) {
    const d = dataset();
    const url = `static/contact/${d.id}/${encodeURIComponent(d.sequences[state.seq].id)}.json?v=${ASSET_V}`;
    let data = null;
    try {
      const r = await fetch(url);
      if (r.ok) data = await r.json();
    } catch { /* no contact for this sequence */ }
    if (token !== loadToken) return false;
    contact = data;
    contactEl.hidden = !data;
    if (data) { sizeGraph(); kickGraph(); }
    return !!data;
  }

  // Layout inside the canvas (CSS px).
  const G = { l: 44, r: 8, t: 6, b: 22 };
  function sizeGraph() {
    const r = gCanvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    gCanvas.width = Math.round(r.width * dpr);
    gCanvas.height = Math.round(r.height * dpr);
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(() => { sizeGraph(); drawGraph(); }).observe(gCanvas);

  function drawGraph() {
    if (!contact) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = gCanvas.width / dpr, h = gCanvas.height / dpr;
    const css = getComputedStyle(document.documentElement);
    const ink3 = css.getPropertyValue("--ink-3").trim();
    const ink2 = css.getPropertyValue("--ink-2").trim();
    const line = css.getPropertyValue("--line").trim();
    const ink = css.getPropertyValue("--ink").trim();
    const n = contact.series[0].length;
    const dur = (n - 1) / contact.fps;
    const X = (t) => G.l + (t / dur) * (w - G.l - G.r);
    // One band per hand. Bimanual JSON rows: 0-4 right hand, 5-9 left hand; show left on top
    // (same order as the force-map panel, which reads left hand → right hand).
    const bands = contact.hands
      ? [{ rows: [5, 6, 7, 8, 9], label: "Left hand" }, { rows: [0, 1, 2, 3, 4], label: "Right hand" }]
      : [{ rows: contact.series.map((_, k) => k), label: "" }];
    const gap = contact.hands ? 18 : 0;
    const bandH = (h - G.t - G.b - gap * (bands.length - 1)) / bands.length;
    const top0 = contact.hands ? G.t + 12 : G.t;

    gctx.clearRect(0, 0, w, h);
    gctx.font = "11px Roboto, system-ui, sans-serif";
    const t = Math.min(master.currentTime || 0, dur);
    const iNow = Math.min(n - 1, Math.round(t * contact.fps));

    bands.forEach((band, b) => {
      const yTop = (b ? G.t + b * (bandH + gap) : top0);
      const yBot = G.t + b * (bandH + gap) + bandH;
      const Y = (v) => yBot - v * (yBot - yTop) / 1.08;
      gctx.fillStyle = ink3; gctx.strokeStyle = line; gctx.lineWidth = 1;
      gctx.textAlign = "right"; gctx.textBaseline = "middle";
      (contact.hands ? [0, 1] : [0, 0.5, 1]).forEach((v) => {
        gctx.beginPath(); gctx.moveTo(G.l, Y(v)); gctx.lineTo(w - G.r, Y(v)); gctx.stroke();
        gctx.fillText(v.toFixed(1), G.l - 6, Y(v));
      });
      if (band.label) {
        gctx.fillStyle = ink2; gctx.textAlign = "left"; gctx.textBaseline = "bottom";
        gctx.font = "600 11px Roboto, system-ui, sans-serif";
        gctx.fillText(band.label, G.l + 4, Y(1.08) - 1);
        gctx.font = "11px Roboto, system-ui, sans-serif";
      }
      // series: soft fill + line, thumb drawn last so it sits on top like the paper figure
      for (let r = band.rows.length - 1; r >= 0; r--) {
        const s = contact.series[band.rows[r]];
        const c = FINGER_COLORS[r];
        gctx.beginPath();
        s.forEach((v, k) => (k ? gctx.lineTo(X(k / contact.fps), Y(v)) : gctx.moveTo(X(0), Y(v))));
        gctx.strokeStyle = c; gctx.lineWidth = contact.hands ? 1.6 : 2; gctx.lineJoin = "round";
        gctx.stroke();
        gctx.lineTo(X(dur), Y(0)); gctx.lineTo(X(0), Y(0)); gctx.closePath();
        gctx.globalAlpha = 0.1; gctx.fillStyle = c; gctx.fill(); gctx.globalAlpha = 1;
      }
      band.rows.forEach((row, r) => {
        gctx.beginPath(); gctx.arc(X(t), Y(contact.series[row][iNow]), 3.5, 0, Math.PI * 2);
        gctx.fillStyle = FINGER_COLORS[r]; gctx.fill();
      });
    });

    // x ticks
    const step = dur > 30 ? 5 : dur > 12 ? 2 : dur > 4 ? 1 : 0.5;
    gctx.fillStyle = ink3; gctx.textAlign = "center"; gctx.textBaseline = "top";
    for (let s = 0; s <= dur + 1e-6; s += step) gctx.fillText(`${+s.toFixed(1)}s`, X(s), h - G.b + 6);
    gctx.save();
    gctx.translate(8, (G.t + h - G.b) / 2); gctx.rotate(-Math.PI / 2);
    gctx.textBaseline = "middle"; gctx.fillText("Normalized force", 0, 0);
    gctx.restore();

    // playhead
    gctx.strokeStyle = ink; gctx.lineWidth = 1.5;
    gctx.beginPath(); gctx.moveTo(X(t), G.t); gctx.lineTo(X(t), h - G.b); gctx.stroke();
  }

  function graphLoop() {
    graphRaf = 0;
    drawGraph();
    if (contact && !master.paused) graphRaf = requestAnimationFrame(graphLoop);
  }
  function kickGraph() { if (!graphRaf) graphRaf = requestAnimationFrame(graphLoop); }
  master.addEventListener("play", kickGraph);
  master.addEventListener("seeked", kickGraph);

  // Click / drag on the graph to scrub every clip.
  let scrubbing = false;
  function scrubTo(e) {
    if (!contact) return;
    const r = gCanvas.getBoundingClientRect();
    const n = contact.series[0].length;
    const dur = (n - 1) / contact.fps;
    const t = Math.min(dur, Math.max(0, ((e.clientX - r.left - G.l) / (r.width - G.l - G.r)) * dur));
    videos.forEach((v) => { v.currentTime = t; });
    kickGraph();
  }
  gCanvas.addEventListener("pointerdown", (e) => { scrubbing = true; gCanvas.setPointerCapture(e.pointerId); scrubTo(e); });
  gCanvas.addEventListener("pointermove", (e) => { if (scrubbing) scrubTo(e); });
  gCanvas.addEventListener("pointerup", () => { scrubbing = false; });

  let inView = true;
  new IntersectionObserver((entries) => {
    inView = entries[0].isIntersecting;
    if (!inView) pauseAll();
    else {
      if (state.playing) playAll();
      intro();
    }
  }, { threshold: 0.25 }).observe(panesEl);

  /* ───────────────────────── picker UI ───────────────────────── */

  function buildDatasetTabs() {
    const wrap = $("dataset-tabs");
    wrap.innerHTML = "";
    state.manifest.datasets.forEach((d, i) => {
      const b = document.createElement("button");
      b.setAttribute("role", "tab");
      b.innerHTML = `${d.name}<span class="n">${d.sequences.length}</span>`;
      b.addEventListener("click", () => selectDataset(i));
      wrap.appendChild(b);
    });
  }

  function buildSeqSelect() {
    const sel = $("seq-select");
    sel.innerHTML = "";
    const groups = new Map();
    dataset().sequences.forEach((s, i) => {
      if (!groups.has(s.group)) {
        const og = document.createElement("optgroup");
        og.label = s.group;
        groups.set(s.group, og);
        sel.appendChild(og);
      }
      const o = document.createElement("option");
      o.value = i;
      o.textContent = s.label;
      groups.get(s.group).appendChild(o);
    });
  }

  function syncUI() {
    [...$("dataset-tabs").children].forEach((b, i) => b.setAttribute("aria-selected", String(i === state.ds)));
    $("seq-select").value = state.seq;
    $("seq-counter").textContent = `${state.seq + 1} / ${dataset().sequences.length}`;
  }

  function setLayout() {
    const d = dataset();
    const ar = d.width / d.height;
    panesEl.classList.toggle("stack", ar > STACK_ASPECT);
    peels.forEach((p) => {
      p.stage.style.setProperty("--ar", `${d.width} / ${d.height}`);
      // Keep tall (4:3) clips from taking more than ~70% of the viewport height.
      p.stage.style.maxWidth = `calc(70vh * ${ar.toFixed(4)})`;
      p.stage.style.marginInline = "auto";
    });
  }

  function selectDataset(i) {
    if (i === state.ds) return;
    state.ds = i;
    state.seq = 0;
    buildSeqSelect();
    setLayout();
    syncUI();
    loadVideos();
  }

  function selectSeq(i) {
    const n = dataset().sequences.length;
    state.seq = ((i % n) + n) % n;
    syncUI();
    loadVideos();
  }

  $("seq-select").addEventListener("change", (e) => selectSeq(+e.target.value));
  $("seq-prev").addEventListener("click", () => selectSeq(state.seq - 1));
  $("seq-next").addEventListener("click", () => selectSeq(state.seq + 1));
  $("seq-rand").addEventListener("click", () => {
    const n = dataset().sequences.length;
    if (n < 2) return;
    let i;
    do { i = Math.floor(Math.random() * n); } while (i === state.seq);
    selectSeq(i);
  });

  $("btn-play").addEventListener("click", (e) => {
    state.playing = !state.playing;
    e.currentTarget.classList.toggle("paused", !state.playing);
    e.currentTarget.setAttribute("aria-label", state.playing ? "Pause" : "Play");
    state.playing ? playAll() : pauseAll();
  });
  const SPEEDS = [0.25, 0.5, 1, 2, 4];
  const speedRange = $("speed-range");
  const setSpeed = () => {
    state.speed = SPEEDS[+speedRange.value];
    videos.forEach((v) => { v.playbackRate = state.speed; });
    $("speed-val").textContent = `${state.speed}×`;
    speedRange.style.setProperty("--fill", `${(speedRange.value / 4) * 100}%`);
  };
  speedRange.addEventListener("input", setSpeed);
  setSpeed();

  $("bib-copy").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    try {
      await navigator.clipboard.writeText($("bib-text").textContent);
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = "Copy"; }, 1400);
    } catch { /* clipboard unavailable */ }
  });

  // Result tables: simple tabs.
  document.querySelectorAll("[data-tabs]").forEach((root) => {
    const tabs = root.querySelectorAll("[data-tab]");
    tabs.forEach((tab) => tab.addEventListener("click", () => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute("aria-selected", String(on));
        $(t.dataset.tab).hidden = !on;
      });
    }));
  });
  // Links that are not out yet.
  document.querySelectorAll(".btn[data-todo]").forEach((a) => a.addEventListener("click", (e) => e.preventDefault()));

  /* ───────────────────────── boot ───────────────────────── */

  // Debug: ?ds=1&seq=3&peel=0.4,0.3 opens a dataset with both corners parked (for screenshots).
  const qs = new URLSearchParams(location.search);

  fetch("static/videos.json?v=" + ASSET_V)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((manifest) => {
      state.manifest = manifest;
      buildDatasetTabs();
      selectDataset(Math.min(+(qs.get("ds") || 0), manifest.datasets.length - 1));
      if (qs.get("seq")) selectSeq(+qs.get("seq"));
      if (qs.get("peel")) {
        const [u, v] = qs.get("peel").split(",").map(Number);
        if (qs.get("hint")) introDone = true; else userTouched();   // &hint=1 keeps the fold hint visible
        requestAnimationFrame(() => peels.forEach((p) => {
          p.dragging = true; p.P.u = p.T.u = u; p.P.v = p.T.v = v; p.kick();
        }));
      }
    })
    .catch(() => {
      $("seq-counter").textContent = "videos.json missing";
    });
})();

// ── Beyond curated datasets: play each row's three clips in lockstep while it is on screen ──
document.querySelectorAll("[data-sync]").forEach((row) => {
  const all = [...row.querySelectorAll("video")];
  const vids = all.filter((v) => !v.hasAttribute("data-free"));   // the mesh turntable loops on its own
  const lead = vids[0];
  const resync = () => vids.slice(1).forEach((v) => {
    if (Math.abs(v.currentTime - lead.currentTime) > 0.08) v.currentTime = lead.currentTime;
  });
  lead.addEventListener("seeked", resync);
  lead.addEventListener("timeupdate", () => { if (lead.currentTime < 0.1) resync(); });
  new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { all.forEach((v) => v.play().catch(() => {})); resync(); }
    else all.forEach((v) => v.pause());
  }), { threshold: 0.25 }).observe(row);
});
