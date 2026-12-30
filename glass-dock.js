/* ==========================================================================
   07essi Portfolio — Compact WebGL MaterialGlass FloatingToolbar Dock
   Adapted from Rahkeen/MaterialGlass (MIT): dual-texture crisp-outside /
   blurred-inside Snell refraction, RGB chromatic aberration, 45° Fresnel rim,
   dual-spring indicator stretch, and actor/reactor neighbor shove physics.
   ========================================================================== */
(() => {
  "use strict";

  class Spring {
    constructor(v = 0, k = 380, z = 0.85) {
      this.value = v; this.target = v; this.velocity = 0;
      this.k = k; this.z = z;
    }
    setSpec(k, z) { this.k = k; this.z = z; }
    snapTo(v) { this.value = v; this.target = v; this.velocity = 0; }
    step(dt) {
      const c = 2 * this.z * Math.sqrt(this.k);
      const h = Math.min(dt, 0.05) / 4;
      for (let i = 0; i < 4; i++) {
        this.velocity += (-this.k * (this.value - this.target) - c * this.velocity) * h;
        this.value += this.velocity * h;
      }
      if (Math.abs(this.value - this.target) < 0.0005 && Math.abs(this.velocity) < 0.0005) {
        this.value = this.target; this.velocity = 0;
      }
    }
    get settled() { return this.value === this.target && this.velocity === 0; }
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const hexRgb = (hex) => {
    const s = hex.trim().replace("#", "");
    const n = parseInt(s.length === 3 ? s.split("").map((c) => c + c).join("") : s, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };

  const VERT = `attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
  const FRAG = `
    precision highp float;
    uniform sampler2D uBgRaw;
    uniform sampler2D uBgBlur;
    uniform vec2 uRes;
    uniform float uDpr;
    uniform vec2 uCenters[2];
    uniform vec2 uHalfSizes[2];
    uniform vec4 uRadii[2];
    uniform vec4 uTints[2];
    uniform float uBevel;
    uniform float uExtrusion;
    uniform float uStrength;
    uniform float uAberration;
    uniform float uShadowAlpha;
    uniform float uRimStrength;
    const float EPS = 2.0;

    float sdRR(vec2 p, vec2 hs, vec4 r) {
      vec2 side = p.x > 0.0 ? r.yz : r.xw;
      float cr = clamp(p.y > 0.0 ? side.y : side.x, 0.0, min(hs.x, hs.y));
      vec2 q = abs(p) - hs + cr;
      return -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cr);
    }

    float sceneSDF(vec2 pt) {
      float d0 = sdRR(pt - uCenters[0], uHalfSizes[0], uRadii[0]);
      float d1 = sdRR(pt - uCenters[1], uHalfSizes[1], uRadii[1]);
      return max(d0, d1);
    }

    float sceneSDFTint(vec2 pt, out vec4 tint) {
      float d0 = sdRR(pt - uCenters[0], uHalfSizes[0], uRadii[0]);
      float d1 = sdRR(pt - uCenters[1], uHalfSizes[1], uRadii[1]);
      tint = d0 > d1 ? uTints[0] : uTints[1];
      return max(d0, d1);
    }

    float sceneH(vec2 pt) {
      float t = clamp(sceneSDF(pt) / max(uBevel, 1.0), 0.0, 1.0);
      return uExtrusion * sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
    }

    vec3 sceneN(vec2 pt) {
      return normalize(vec3(
        sceneH(pt - vec2(EPS, 0.0)) - sceneH(pt + vec2(EPS, 0.0)),
        sceneH(pt - vec2(0.0, EPS)) - sceneH(pt + vec2(0.0, EPS)),
        2.0 * EPS
      ));
    }

    vec3 rawAt(vec2 pt) { return texture2D(uBgRaw, clamp(pt / uRes, 0.001, 0.999)).rgb; }
    vec3 blurAt(vec2 pt) { return texture2D(uBgBlur, clamp(pt / uRes, 0.001, 0.999)).rgb; }

    void main() {
      vec2 pt = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
      vec3 bg = rawAt(pt);
      float sh = smoothstep(-20.0 * uDpr, 3.0 * uDpr, sceneSDF(pt - vec2(0.0, 6.0 * uDpr))) * uShadowAlpha;
      vec3 base = mix(bg, vec3(0.0), sh);

      vec4 tint;
      float d = sceneSDFTint(pt, tint);
      float mask = smoothstep(-uDpr, uDpr, d);
      if (mask <= 0.0) { gl_FragColor = vec4(base, 1.0); return; }
      if (d > uBevel + EPS) {
        gl_FragColor = vec4(mix(base, mix(blurAt(pt), tint.rgb, tint.a), mask), 1.0);
        return;
      }
      vec3 n = sceneN(pt);
      vec3 refr = refract(vec3(0.0, 0.0, 1.0), n, 1.0 / 1.5);
      vec2 off = refr.xy * uStrength;
      vec2 ab = refr.xy * uAberration;
      vec3 rc = vec3(blurAt(pt + off + ab).r, blurAt(pt + off).g, blurAt(pt + off - ab).b);
      vec3 col = mix(rc, tint.rgb, tint.a);
      float fres = pow(max(0.0, 1.0 - n.z), 1.0);
      vec2 ld = vec2(0.70710678, 0.70710678);
      float dir = pow(abs(dot(normalize(n.xy + vec2(1e-5, 0.0)), ld)), 4.0);
      float rim = fres * (0.15 + 0.85 * dir) * uRimStrength;
      gl_FragColor = vec4(mix(base, clamp(col + vec3(rim * 0.9), 0.0, 1.0), mask), 1.0);
    }
  `;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }

  function themeTokens() {
    const dark = document.documentElement.dataset.theme === "dark";
    return dark
      ? { dark: true, bg: "#0A0F14", pill: "#0F3D39", primary: "#2DD4BF", onPrimary: "#04221E", onPill: "#CCFBF1", dot: "rgba(45,212,191,0.52)" }
      : { dark: false, bg: "#F6F8FA", pill: "#C8F0EC", primary: "#007A6E", onPrimary: "#FFFFFF", onPill: "#003731", dot: "rgba(0,122,110,0.44)" };
  }

  function paintBackdrop(rawC, blurC, w, h, dpr, mode) {
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    rawC.width = blurC.width = pw;
    rawC.height = blurC.height = ph;
    const t = themeTokens();
    const ctx = rawC.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);

    if (mode === "dots") {
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, 0, w, h);
      const g1 = ctx.createRadialGradient(w * 0.16, h * 0.25, 10, w * 0.16, h * 0.25, w * 0.55);
      g1.addColorStop(0, t.dark ? "rgba(45,212,191,0.28)" : "rgba(0,122,110,0.18)");
      g1.addColorStop(1, "transparent");
      ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);

      const g2 = ctx.createRadialGradient(w * 0.85, h * 0.78, 10, w * 0.85, h * 0.78, w * 0.5);
      g2.addColorStop(0, t.dark ? "rgba(251,146,60,0.20)" : "rgba(234,88,12,0.14)");
      g2.addColorStop(1, "transparent");
      ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);

      const step = 22;
      const sx = (w / 2) % step, sy = (h / 2) % step;
      ctx.fillStyle = t.dot;
      for (let y = sy; y < h; y += step) {
        for (let x = sx; x < w; x += step) {
          ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.strokeStyle = t.dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)";
      ctx.lineWidth = 1;
      for (let y = sy; y < h; y += step * 2) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    } else {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (t.dark) { grad.addColorStop(0, "#0F172A"); grad.addColorStop(0.5, "#1E1B4B"); grad.addColorStop(1, "#042F2E"); }
      else { grad.addColorStop(0, "#CCFBF1"); grad.addColorStop(0.5, "#E0E7FF"); grad.addColorStop(1, "#FFEDD5"); }
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
      const orbs = t.dark
        ? [[0.22, 0.35, 130, "#2DD4BF"], [0.54, 0.55, 165, "#A855F7"], [0.82, 0.42, 130, "#FB923C"]]
        : [[0.22, 0.35, 135, "#14B8A6"], [0.54, 0.55, 165, "#6366F1"], [0.82, 0.42, 135, "#F97316"]];
      orbs.forEach(([ox, oy, rad, col]) => {
        const g = ctx.createRadialGradient(w * ox, h * oy, 10, w * ox, h * oy, rad);
        g.addColorStop(0, col); g.addColorStop(1, col + "00");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w * ox, h * oy, rad, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = t.dark ? 0.22 : 0.20;
      ctx.fillStyle = t.dark ? "#FFFFFF" : "#0F172A";
      for (let x = -h; x < w + h; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x + 11, 0); ctx.lineTo(x + 11 - h * 0.45, h); ctx.lineTo(x - h * 0.45, h);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();

    const bc = blurC.getContext("2d");
    bc.clearRect(0, 0, pw, ph);
    if (typeof bc.filter === "string") {
      bc.filter = `blur(${(2.0 * dpr).toFixed(2)}px)`;
      bc.drawImage(rawC, 0, 0);
      bc.filter = "none";
    } else {
      bc.drawImage(rawC, 0, 0);
    }
  }

  const ICONS = [
    `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="6" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="11" r="2"/><circle cx="18" cy="11" r="2"/><circle cx="12" cy="17" r="2"/></svg>`,
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>`,
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
  ];
  const LABELS = ["Dial", "Recents", "Contacts", "Doctor"];

  function init() {
    const stage = document.getElementById("gd-stage");
    const canvas = document.getElementById("gd-canvas");
    const overlay = document.getElementById("gd-overlay");
    const status = document.getElementById("gd-status");
    if (!stage || !canvas || !overlay) return;

    const gl = canvas.getContext("webgl", { alpha: false, antialias: false });
    if (!gl) { if (status) status.textContent = "WebGL unavailable"; return; }
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const makeTex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    const texRaw = makeTex(), texBlur = makeTex();
    const loc = (n) => gl.getUniformLocation(prog, n);
    const U = {
      uBgRaw: loc("uBgRaw"), uBgBlur: loc("uBgBlur"), uRes: loc("uRes"), uDpr: loc("uDpr"),
      uCenters: loc("uCenters"), uHalfSizes: loc("uHalfSizes"), uRadii: loc("uRadii"), uTints: loc("uTints"),
      uBevel: loc("uBevel"), uExtrusion: loc("uExtrusion"), uStrength: loc("uStrength"),
      uAberration: loc("uAberration"), uShadowAlpha: loc("uShadowAlpha"), uRimStrength: loc("uRimStrength"),
    };

    const reducedMq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reduced = Boolean(reducedMq && reducedMq.matches);
    let mode = "dots";
    let w = 800, h = 220, dpr = Math.min(window.devicePixelRatio || 1, 2);
    let bgDirty = true, rafId = 0, lastTs = performance.now();
    const rawC = document.createElement("canvas"), blurC = document.createElement("canvas");
    let tokens = themeTokens();

    let selected = 0, initSel = false;
    const widths = [new Spring(72, 380, 0.8), new Spring(48, 380, 0.8), new Spring(48, 380, 0.8), new Spring(48, 380, 0.8)];
    const selL = new Spring(0, 700, 0.7), selR = new Spring(72, 300, 0.8);
    const press = new Spring(0, 380, 0.85), shove = new Spring(0, 60, 0.45), squish = new Spring(0, 760, 0.86);

    const step = (sp, dt) => reduced ? sp.snapTo(sp.target) : sp.step(dt);
    const wake = () => { if (!rafId) { lastTs = performance.now(); rafId = requestAnimationFrame(frame); } };

    // Build overlay
    const selPill = document.createElement("div");
    selPill.className = "mg-sel-pill";
    overlay.appendChild(selPill);
    const tabBtns = LABELS.map((lbl, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "mg-hit"; b.innerHTML = ICONS[i];
      b.setAttribute("aria-label", lbl);
      b.setAttribute("aria-pressed", String(i === 0));
      b.addEventListener("click", () => {
        const prev = selected; selected = i;
        widths.forEach((sp, j) => { sp.target = j === i ? 72 : 48; });
        const right = i >= prev;
        selL.setSpec(right ? 300 : 700, right ? 0.8 : 0.7);
        selR.setSpec(right ? 700 : 300, right ? 0.7 : 0.8);
        tabBtns.forEach((el, j) => el.setAttribute("aria-pressed", String(j === i)));
        if (status) status.textContent = `${lbl} selected · dual-spring indicator stretch`;
        wake();
      });
      overlay.appendChild(b);
      return b;
    });

    const fab = document.createElement("button");
    fab.type = "button"; fab.className = "mg-hit"; fab.innerHTML = ICONS[4];
    fab.setAttribute("aria-label", "Press and hold Call FAB");
    fab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      fab.setPointerCapture?.(e.pointerId);
      press.target = shove.target = squish.target = 1;
      if (status) status.textContent = "1.12× actor growth · pill shoved (k=60, ζ=0.45)";
      wake();
    });
    const rel = () => { press.target = shove.target = squish.target = 0; wake(); };
    fab.addEventListener("pointerup", rel);
    fab.addEventListener("pointercancel", rel);
    fab.addEventListener("click", () => { if (status) status.textContent = "FAB released · spring settled crisply"; });
    overlay.appendChild(fab);

    function resize() {
      const r = stage.getBoundingClientRect();
      w = Math.max(280, Math.round(r.width));
      h = Math.max(180, Math.round(r.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      bgDirty = true;
    }

    function uploadBg() {
      tokens = themeTokens();
      paintBackdrop(rawC, blurC, w, h, dpr, mode);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texRaw);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, rawC);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texBlur);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blurC);
      bgDirty = false;
    }

    function frame(ts) {
      rafId = 0;
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      if (bgDirty) uploadBg();

      widths.forEach((sp) => step(sp, dt));
      step(press, dt); step(shove, dt); step(squish, dt);

      const fabSz = 56, pillH = 64, pad = 4, gap = 10;
      const halfGrow = fabSz * 0.06;
      const totalItemW = widths.reduce((a, s) => a + s.value, 0);
      const basePillW = totalItemW + pad * 2;
      const pillW = Math.max(140, basePillW - shove.value * halfGrow);
      const restW = basePillW + gap + fabSz;
      const pillLeft = w / 2 - restW / 2;
      const pillCx = pillLeft + pillW / 2;
      const fabCx = pillLeft + basePillW + gap + fabSz / 2;
      const fabDraw = fabSz + Math.max(0, press.value) * halfGrow * 2;
      const fabCorner = lerp(16, 16, clamp(squish.value, 0, 1));
      const midY = h / 2;

      let cx = pillLeft + pad, tL = cx, tR = cx + 72;
      const bounds = widths.map((sp, i) => {
        const bw = sp.value, pair = [cx, cx + bw];
        if (i === selected) { tL = cx; tR = cx + bw; }
        cx += bw; return pair;
      });
      if (!initSel) { selL.snapTo(tL - pillLeft); selR.snapTo(tR - pillLeft); initSel = true; }
      else { selL.target = tL - pillLeft; selR.target = tR - pillLeft; step(selL, dt); step(selR, dt); }

      const sl = pillLeft + selL.value, sr = pillLeft + selR.value;
      const cl = Math.max(pillLeft + pad, sl), cr = Math.min(pillLeft + pillW - pad, sr);
      selPill.style.background = tokens.primary;
      selPill.style.width = `${Math.max(0, cr - cl)}px`;
      selPill.style.height = "56px";
      selPill.style.transform = `translate(${cl}px, ${midY - 28}px)`;

      tabBtns.forEach((btn, i) => {
        const [l, r] = bounds[i];
        const ov = Math.min(r, sr) - Math.max(l, sl);
        const cov = ov / Math.max(1, r - l);
        btn.style.width = `${r - l}px`; btn.style.height = "56px";
        btn.style.transform = `translate(${l}px, ${midY - 28}px)`;
        btn.style.color = cov > 0.5 ? tokens.onPrimary : tokens.onPill;
      });
      fab.style.width = `${fabDraw}px`; fab.style.height = `${fabDraw}px`;
      fab.style.transform = `translate(${fabCx - fabDraw / 2}px, ${midY - fabDraw / 2}px)`;
      fab.style.color = tokens.onPrimary;

      const cPill = hexRgb(tokens.pill), cPri = hexRgb(tokens.primary);
      gl.uniform1i(U.uBgRaw, 0); gl.uniform1i(U.uBgBlur, 1);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uDpr, dpr);
      gl.uniform2fv(U.uCenters, new Float32Array([pillCx * dpr, midY * dpr, fabCx * dpr, midY * dpr]));
      gl.uniform2fv(U.uHalfSizes, new Float32Array([(pillW / 2) * dpr, (pillH / 2) * dpr, (fabDraw / 2) * dpr, (fabDraw / 2) * dpr]));
      gl.uniform4fv(U.uRadii, new Float32Array([
        (pillH / 2) * dpr, (pillH / 2) * dpr, (pillH / 2) * dpr, (pillH / 2) * dpr,
        fabCorner * dpr, fabCorner * dpr, fabCorner * dpr, fabCorner * dpr,
      ]));
      gl.uniform4fv(U.uTints, new Float32Array([cPill[0], cPill[1], cPill[2], 0.66, cPri[0], cPri[1], cPri[2], 0.86]));
      gl.uniform1f(U.uBevel, 12 * dpr);
      gl.uniform1f(U.uExtrusion, 4 * dpr);
      gl.uniform1f(U.uStrength, 86 * dpr);
      gl.uniform1f(U.uAberration, 26 * dpr);
      gl.uniform1f(U.uShadowAlpha, tokens.dark ? 0.36 : 0.14);
      gl.uniform1f(U.uRimStrength, tokens.dark ? 0.88 : 1.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const busy = widths.some((s) => !s.settled) || !selL.settled || !selR.settled || !press.settled || !shove.settled || !squish.settled;
      if (busy) rafId = requestAnimationFrame(frame);
    }

    document.querySelectorAll("[data-gd-bg]").forEach((btn) => {
      btn.addEventListener("click", () => {
        mode = btn.dataset.gdBg;
        document.querySelectorAll("[data-gd-bg]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
        bgDirty = true; wake();
      });
    });

    new MutationObserver(() => { bgDirty = true; wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    window.addEventListener("resize", () => { resize(); wake(); });
    resize();
    frame(performance.now());
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
