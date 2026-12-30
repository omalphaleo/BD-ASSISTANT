/**
 * The approved login-page animation: envelope -> paper card -> paper plane with a dotted trail.
 *
 * Needed so the AlphaReach login page has its one decorative drawing. The design is final and
 * the code below is the supplied module, only typed for TypeScript. T-753: the drawing is sized
 * from the three feature rows (`list`), measured with getBoundingClientRect, so the page zoom
 * (T-230) cancels out and it matches the text at any zoom.
 * `components/login/LoginAnimation.tsx` mounts it; it only measures the card, never changes it.
 *
 * host: element placed directly below the feature list. card: the login card (only measured).
 * list: the element wrapping exactly the three feature rows. footer: the "Secure & Trusted"
 * line, or null. Returns a cleanup function.
 */
const NS = "http://www.w3.org/2000/svg";
const ART = `<defs>
<linearGradient id="ar-gBack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f6fe4"/><stop offset="1" stop-color="#1d56cf"/></linearGradient>
<linearGradient id="ar-gFront" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8cc0fb"/><stop offset="1" stop-color="#5a9df3"/></linearGradient>
<linearGradient id="ar-gSide" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a9d0fd"/><stop offset="1" stop-color="#7fb6f8"/></linearGradient>
<linearGradient id="ar-gFlap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6aa9f6"/><stop offset="1" stop-color="#4a8eee"/></linearGradient>
<filter id="ar-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
<clipPath id="ar-pocket"><path d="M150 300H410V670L276 716L150 670Z M150 670H410V746H150Z"/></clipPath>
</defs>
<g id="ar-anim">
<ellipse cx="276" cy="752" rx="66" ry="7" fill="#2b62c4" opacity=".22" filter="url(#ar-soft)"/>
<g id="ar-env">
<rect x="208" y="662" width="136" height="86" rx="9" fill="url(#ar-gBack)"/>
<path id="ar-flapBack" fill="#3f82ea"/>
<g id="ar-paperIn"></g>
<path d="M208 668L268 712Q276 717 284 712L344 668V739Q344 748 335 748H217Q208 748 208 739Z" fill="url(#ar-gSide)"/>
<path d="M211 746L268 700Q276 694 284 700L341 746Q339 748 335 748H217Q213 748 211 746Z" fill="url(#ar-gFront)"/>
<path id="ar-flapFront" fill="url(#ar-gFlap)"/>
</g>
<g id="ar-trail"></g>
<g id="ar-paperOut"></g>
</g>`;

/** A point as [x, y]. */
type Pt = [number, number];

export function mountLoginAnimation(
  host: HTMLElement,
  card: HTMLElement,
  list: HTMLElement,
  footer: HTMLElement | null,
): () => void {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "196 90 694 680");
  svg.setAttribute("width", "694");
  svg.setAttribute("height", "680");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  // z-index -1: behind the text and the card (the login layout is a stacking context), above the page background.
  svg.style.cssText =
    "position:absolute;left:-14px;top:-432px;z-index:-1;max-width:none;overflow:visible;pointer-events:none";
  svg.innerHTML = ART;
  host.append(svg);
  const $ = (id: string) => svg.querySelector("#" + id) as SVGElement;
  const LOOP = 10.5;
  const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const seg = (t: number, a: number, b: number) => cl((t - a) / (b - a));
  const io = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const sm = (x: number) => x * x * (3 - 2 * x);
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const mp = (p: Pt[], q: Pt[], k: number): Pt[] =>
    p.map((v, i): Pt => [mix(v[0], q[i][0], k), mix(v[1], q[i][1], k)]);
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
  const mc = (a: string, b: string, k: number) => {
    const x = hex(a);
    const y = hex(b);
    return `rgb(${x.map((v, i) => Math.round(mix(v, y[i], k)))})`;
  };
  // Flight paths. FULL climbs through the gap beside the card; LOW is the lower flight for narrower or shorter screens.
  const FULL =
    "M276 588C335 588 375 668 480 662C560 652 640 625 640 575C640 530 566 530 566 580C566 632 660 640 712 600C775 550 800 440 806 330C809 270 812 200 826 130";
  const LOW = "M276 588C335 588 360 652 470 662C580 672 690 640 756 604";
  const path = document.createElementNS(NS, "path");
  let LEN = 0;
  let dots: [number, SVGCircleElement][] = [];
  // ---- paper (local coords, nose up) ----
  const W = 31;
  const H = 40;
  function poly(pts: Pt[], fill: string, op = 1) {
    return `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(2)).join()).join(" ")}" fill="${fill}" stroke="${fill}" stroke-width=".6" stroke-linejoin="round" opacity="${op}"/>`;
  }
  const refl = (p: Pt, A: Pt, B: Pt): Pt => {
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const k = ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / (dx * dx + dy * dy);
    const q = [A[0] + k * dx, A[1] + k * dy];
    return [2 * q[0] - p[0], 2 * q[1] - p[1]];
  };
  const mir = (pts: Pt[]): Pt[] => pts.map((p): Pt => [-p[0], p[1]]);
  const N: Pt = [0, -H];
  const C: Pt = [-W, -H];
  const K: Pt = [-W, -H + W];
  const BL: Pt = [-W, H];
  const BM: Pt = [0, H];
  const E: Pt = [-W, -H + W / Math.tan(Math.PI / 8)];
  const FX: Pt = [(-W * W) / (E[1] + H), -H + W];
  const G: Pt = [-W * 0.36, H]; // N-E: second fold line
  // finished plane, nose toward +x
  const PL: Record<string, Pt[]> = {
    wingL: [[58, 0], [-42, -37], [-24, -7]],
    wingR: [[58, 0], [-38, 32], [-24, 7]],
    keelL: [[58, 0], [-24, -7], [-33, 3]],
    keelR: [[58, 0], [-24, 7], [-33, 3]],
  };
  const rot = (p: Pt, a: number): Pt => [
    p[0] * Math.cos(a) - p[1] * Math.sin(a),
    p[0] * Math.sin(a) + p[1] * Math.cos(a),
  ];
  const UP = -Math.PI / 2;
  const same = (p: Pt[]) => p;
  function paper(f1: number, f2: number, m: number) {
    let s = "";
    if (m <= 0) {
      if (f2 <= 0) {
        const flapTip: Pt = [mix(C[0], refl(C, N, K)[0], f1), mix(C[1], refl(C, N, K)[1], f1)];
        const mid: Pt = [-W / 2, -H + W / 2];
        const k = cl(f1 * 2);
        const q = mp([C], [mid], k)[0]; // sheet outline: corner pulls in to the crease
        const body: Pt[] = [N, q, K, BL, BM];
        for (const M of [same, mir]) {
          s += poly(M(body), "#ffffff");
        }
        if (f1 < 0.5) {
          const o = 1 - f1 * 2; // letter lines fade as the sheet folds
          s +=
            `<g opacity="${o}"><rect x="-19" y="-24" width="22" height="4.5" rx="2.2" fill="#2f6fe4"/>` +
            [-11, -2, 7, 16]
              .map(
                (y, i) =>
                  `<rect x="-19" y="${y}" width="${[38, 34, 38, 24][i]}" height="3.4" rx="1.7" fill="#c3daf9"/>`,
              )
              .join("") +
            "</g>";
        }
        for (const M of [same, mir])
          s += poly(M([N, K, flapTip]), mc("#ffffff", M === mir ? "#a9cffb" : "#c4defc", cl(f1 * 1.4)));
        s += `<path d="M${N}L${q}L${K}L${BL}L${[-BL[0], BL[1]]}L${[-K[0], K[1]]}L${[-q[0], q[1]]}Z" fill="none" stroke="#9cc3f3" stroke-width="1.1" stroke-linejoin="round"/>`;
      } else {
        const inner: Pt[] = [N, E, BL, BM];
        const outer: Pt[] = [N, K, E];
        const to = outer.map((p) => refl(p, N, E));
        const mv = mp(outer, to, f2);
        for (const M of [same, mir]) {
          const r = M === mir;
          s +=
            poly(M(inner), mc("#ffffff", r ? "#dcebfe" : "#eaf3ff", f2)) +
            poly(M([N, FX, [0, -H + W]]), r ? "#a9cffb" : "#c4defc");
          s += poly(M(mv), mc(r ? "#a9cffb" : "#c4defc", r ? "#7db8f9" : "#99c8fb", f2));
        }
        s += `<path d="M${N}L${E}L${BL}L${[-BL[0], BL[1]]}L${[-E[0], E[1]]}Z" fill="none" stroke="#7fb3f3" stroke-width="1" stroke-linejoin="round" opacity="${f2}"/>`;
      }
      return s;
    }
    // dart -> open plane
    const up = (pts: Pt[]) => pts.map((p) => rot(p, UP));
    const from: Record<string, Pt[]> = {
      wingL: [N, BL, G],
      wingR: [N, [-BL[0], H], [-G[0], H]],
      keelL: [N, G, BM],
      keelR: [N, [-G[0], H], BM],
    };
    const col: Record<string, [string, string]> = {
      wingL: ["#99c8fb", "#79b6fa"],
      wingR: ["#7db8f9", "#8fc4fc"],
      keelL: ["#8ec3fb", "#4d90ec"],
      keelR: ["#6fb0f8", "#cfe4fd"],
    };
    for (const k of ["keelR", "keelL", "wingR", "wingL"])
      s += poly(mp(from[k], up(PL[k]), m), mc(col[k][0], col[k][1], m));
    return s;
  }
  // ---- trail: dots drop behind the plane, then dissolve ----
  function setPath(d: string) {
    path.setAttribute("d", d);
    LEN = path.getTotalLength();
    $("ar-trail").innerHTML = "";
    dots = [];
    for (let k = 14; k < LEN - 40; k += 12) {
      const p = path.getPointAtLength(k);
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", String(p.x));
      c.setAttribute("cy", String(p.y));
      c.setAttribute("r", "2.3");
      c.setAttribute("fill", "#4f97f0");
      $("ar-trail").append(c);
      dots.push([k, c]);
    }
  }
  const T0 = 3.75;
  const FULL_END = 8.6;
  const LOW_END = 7.4;
  let T1 = FULL_END;
  const fly = (t: number) => {
    const x = seg(t, T0, T1);
    return x < 0.25 ? ((x * x * 2) / 0.875) * 1 : (0.125 + (x - 0.25)) / 0.875;
  }; // soft start, steady glide
  function flapPath(s: number) {
    const y = 662;
    const h = 52 * s;
    return `M210 ${y}H342L284 ${y + h - 4 * s}Q276 ${y + h + 2 * s} 268 ${y + h - 4 * s}Z`;
  }
  function render(t: number) {
    // flap opens, later closes
    const open = io(seg(t, 0.35, 1.0)) - io(seg(t, 4.6, 5.3));
    const s = 1 - 2 * open;
    $("ar-flapFront").setAttribute("d", s > 0 ? flapPath(s) : "");
    $("ar-flapBack").setAttribute("d", s <= 0 ? flapPath(s) : "");
    const rise = io(seg(t, 0.95, 1.95));
    const f1 = sm(seg(t, 2.05, 2.6));
    const f2 = sm(seg(t, 2.7, 3.2));
    const m = sm(seg(t, 3.3, 3.85));
    const p = fly(t);
    const L = p * LEN;
    let html = "";
    if (t > 0.5 && t < T1) {
      let x = 276;
      let y = mix(705, 588, rise);
      let a = 0;
      let sc = 1;
      let o = 1;
      if (t > 3.3) {
        const q = path.getPointAtLength(L);
        const b = path.getPointAtLength(Math.min(LEN, L + 3));
        const c = path.getPointAtLength(Math.max(0, L - 3));
        const tan = (Math.atan2(b.y - c.y, b.x - c.x) * 180) / Math.PI + 90;
        const turn = sm(seg(t, 3.35, 4.15));
        x = q.x;
        y = q.y;
        a = tan * turn;
        const e = seg(p, 0.86, 1);
        sc = mix(1, 0.86, m) * mix(1, 0.62, e);
        o = 1 - sm(seg(p, 0.9, 1));
      }
      html = `<g transform="translate(${x} ${y}) rotate(${a}) scale(${sc})" opacity="${o}">${paper(f1, f2, m)}</g>`;
    }
    const inside = t < 1.95;
    $("ar-paperIn").innerHTML = inside ? html : "";
    $("ar-paperOut").innerHTML = inside ? "" : html;
    for (const [d, c] of dots) {
      // time when the tail clears this dot
      let v = 0;
      const gap = L - 34 - d;
      if (gap > 0 && t > T0) {
        v = cl(gap / 22) * 0.85;
      }
      const back = L - d;
      v *= 1 - 0.55 * cl(back / 900);
      v *= 1 - sm(seg(t, T1 - 0.3 + (0.9 * d) / LEN, T1 + 0.5 + (0.9 * d) / LEN));
      c.setAttribute("opacity", v.toFixed(3));
    }
  }
  // ---- choose full flight, short flight or still envelope from the free width, and respect reduced motion ----
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let mode = "";
  let raf = 0;
  let start = 0;
  let css = 1;
  const LIST_H = 131; // height of the three feature rows in the approved picture
  const DROP = 234; // space the envelope needs below the feature rows in the approved picture
  function frame(n: number) {
    render(((n - start) / 1000) % LOOP);
    raf = requestAnimationFrame(frame);
  }
  function update() {
    const l = list.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const s = svg.getBoundingClientRect();
    if (!l.height || !s.width) return;
    // Size the drawing from the feature rows, so it matches the text at any zoom.
    // Every measurement comes from getBoundingClientRect, so page zoom cancels out.
    const same = l.height / LIST_H;
    const beside = c.left > l.left && c.top < l.bottom;
    const floors: number[] = [];
    if (footer) floors.push(footer.getBoundingClientRect().top);
    if (!beside) floors.push(c.top);
    const floor = Math.min(Infinity, ...floors.filter((y) => y > l.bottom));
    const k = Math.min(same, (floor - 12 - l.bottom) / DROP);
    const fits = k >= same * 0.5;
    svg.style.visibility = fits ? "visible" : "hidden";
    if (fits) {
      css *= k / (s.width / 694);
      svg.style.width = 694 * css + "px";
      svg.style.height = 680 * css + "px";
      svg.style.left = -14 * css + "px";
      svg.style.top = -432 * css + "px";
    }
    const free = beside && fits ? (c.left - l.left) / k : 0;
    const next =
      (free >= 690 && k >= same * 0.95 ? "full" : free >= 610 ? "low" : "envelope") +
      (motion.matches ? "-still" : "") +
      (fits ? "" : "-hidden");
    if (next === mode) return;
    mode = next;
    cancelAnimationFrame(raf);
    const full = mode.startsWith("full");
    T1 = full ? FULL_END : LOW_END;
    setPath(full ? FULL : LOW);
    if (mode.startsWith("envelope")) render(0);
    else if (motion.matches) render(full ? 6.9 : 6.6);
    else {
      start = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  const ro = new ResizeObserver(update);
  ro.observe(document.documentElement);
  ro.observe(card);
  ro.observe(list);
  if (footer) ro.observe(footer);
  motion.addEventListener("change", update);
  update();
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    motion.removeEventListener("change", update);
    svg.remove();
  };
}
