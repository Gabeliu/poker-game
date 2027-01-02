/**
 * Goes over the characters' drawings in pen and ink.
 *
 * art/characters holds the drawings as they're edited: plain shapes with an
 * even outline. This turns every outline into a line that swells on the
 * shadow side and thins towards the light, and every loose stroke into one
 * that starts and ends in a point, then writes the result to
 * public/characters, which is what the game shows.
 *
 *   node scripts/ink-characters.mjs            all of them
 *   node scripts/ink-characters.mjs zip ace    only these
 *   node scripts/ink-characters.mjs title      the Ace on the title page
 *
 * (That one's in pieces that move, so it's drawn in the page itself:
 * art/title/ace.json goes to src/components/poker/hero/aceTitleInk.ts.)
 *
 * Edit the copy in art/, never the one in public/: it's written over.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [FROM, TO] = [process.env.ART_FROM ?? "art/characters", process.env.ART_TO ?? "public/characters"];
const only = process.argv.slice(2);
const TITLE = ["art/title/ace.json", "src/components/poker/hero/aceTitleInk.ts"];
const files = readdirSync(FROM).filter((who) => !only.length || only.includes(who))
  .flatMap((who) => readdirSync(join(FROM, who)).filter((f) => f.endsWith(".svg")).map((f) => [who, f]));

/** Runs in the page. */
function ink(source) {
  const NS = "http://www.w3.org/2000/svg";
  document.body.innerHTML = source;
  const svg = document.querySelector("svg");
  const INK = "rgb(12, 17, 19)";
  /** Where the shadow falls: the light's up and to the right. */
  const SHADE = [-0.62, 0.785];
  const ruler = document.createElementNS(NS, "path");
  svg.append(ruler);
  const r1 = (n) => String(Math.round(n * 10) / 10).replace(/^(-?)0\./, "$1.");

  /** A path's pieces, each starting with its own absolute M. */
  function pieces(d) {
    const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
    // Arc flags may be written without a space after them ("0 01-4 5").
    const out = [];
    let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = "", now = null;
    const begin = () => { now = { d: `M${x} ${y}`, closed: false, n: 0 }; out.push(now); sx = x; sy = y; };
    while (i < tokens.length) {
      if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
      const C = cmd.toUpperCase(), rel = cmd !== C;
      if (C === "Z") { if (now) { now.d += "Z"; now.closed = true; } x = sx; y = sy; now = null; continue; }
      let a;
      if (C === "A") {
        a = [+tokens[i++], +tokens[i++], +tokens[i++]];
        for (let k = 0; k < 2; k++) { const t = tokens[i]; if (t.length > 1) { a.push(+t[0]); tokens[i] = t.slice(1); } else { a.push(+t); i++; } }
        a.push(+tokens[i++], +tokens[i++]);
      } else { a = tokens.slice(i, i + size[C]).map(Number); i += size[C]; }
      if (C === "M") { x = a[0] + (rel ? x : 0); y = a[1] + (rel ? y : 0); begin(); cmd = rel ? "l" : "L"; continue; }
      if (!now) begin();
      const abs = C === "H" ? [a[0] + (rel ? x : 0)] : C === "V" ? [a[0] + (rel ? y : 0)]
        : C === "A" ? [...a.slice(0, 5), a[5] + (rel ? x : 0), a[6] + (rel ? y : 0)]
        : a.map((v, k) => v + (rel ? (k % 2 ? y : x) : 0));
      now.d += C + abs.join(" "); now.n++;
      if (C === "H") x = abs[0]; else if (C === "V") y = abs[0]; else { x = abs.at(-2); y = abs.at(-1); }
    }
    return out.filter((p) => p.n);
  }

  /** The outline of any shape, as path data. */
  function outline(el) {
    const a = (n) => +(el.getAttribute(n) ?? 0);
    switch (el.tagName) {
      case "path": return el.getAttribute("d");
      case "line": return `M${a("x1")} ${a("y1")}L${a("x2")} ${a("y2")}`;
      case "circle": case "ellipse": {
        const rx = el.tagName === "circle" ? a("r") : a("rx"), ry = el.tagName === "circle" ? a("r") : a("ry"), x = a("cx"), y = a("cy");
        return `M${x - rx} ${y}A${rx} ${ry} 0 1 1 ${x + rx} ${y}A${rx} ${ry} 0 1 1 ${x - rx} ${y}Z`;
      }
      case "rect": {
        const x = a("x"), y = a("y"), w = a("width"), h = a("height"), r = Math.min(a("rx") || a("ry"), w / 2, h / 2);
        return r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
          : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      }
      case "polygon": case "polyline": return "M" + el.getAttribute("points") + (el.tagName === "polygon" ? "Z" : "");
    }
    return null;
  }

  function walk(d, step) {
    ruler.setAttribute("d", d);
    const len = ruler.getTotalLength(), n = Math.max(6, Math.min(700, Math.round(len / step))), ps = [];
    for (let i = 0; i <= n; i++) { const p = ruler.getPointAtLength((len * i) / n); ps.push([p.x, p.y]); }
    return { ps: ps.filter((p, i) => !i || Math.hypot(p[0] - ps[i - 1][0], p[1] - ps[i - 1][1]) > 1e-3), len };
  }
  const slim = (ps, eps) => {
    if (ps.length < 3) return ps;
    const keep = new Uint8Array(ps.length); keep[0] = keep[ps.length - 1] = 1;
    const todo = [[0, ps.length - 1]];
    while (todo.length) {
      const [a, b] = todo.pop(), dx = ps[b][0] - ps[a][0], dy = ps[b][1] - ps[a][1], l = Math.hypot(dx, dy);
      let worst = eps, at = -1;
      for (let i = a + 1; i < b; i++) { const q = l ? Math.abs((ps[i][0] - ps[a][0]) * dy - (ps[i][1] - ps[a][1]) * dx) / l : Math.hypot(ps[i][0] - ps[a][0], ps[i][1] - ps[a][1]); if (q > worst) { worst = q; at = i; } }
      if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
    }
    return ps.filter((_, i) => keep[i]);
  };
  /** Written as steps from point to point: half the length of positions. */
  const write = (ps, eps) => {
    const q = slim(ps, eps).map((p) => p.map((v) => Math.round(v * 10)));
    let x = q[0][0], y = q[0][1], d = `M${r1(x / 10)} ${r1(y / 10)}l`;
    for (const [a, b] of q.slice(1)) { if (a === x && b === y) continue; d += ` ${r1((a - x) / 10)} ${r1((b - y) / 10)}`; x = a; y = b; }
    return d.replace(/l /g, "l").replace(/ -/g, "-") + "z";
  };

  /** How far a written line may stray from the drawn one, and the thinnest line worth a pen, both in the picture's units. */
  const COARSE = 0.36, FINE = 2.3;
  let seed = 1;
  const wobble = (s, k) => Math.sin(s * 0.021 + k * 2.1) * 0.6 + Math.sin(s * 0.057 + k * 5.3) * 0.4;

  /** One line, as a shape. `w`: its even width; `m`: the way to the page. */
  function line(piece, w, m, filled) {
    const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const { ps, len } = walk(piece.d, 3 / scale);
    if (ps.length < 3) return "";
    const k = seed++, closed = piece.closed || Math.hypot(ps[0][0] - ps.at(-1)[0], ps[0][1] - ps.at(-1)[1]) < 0.5 / scale;
    let area = 0; for (let i = 0; i < ps.length; i++) { const a = ps[i], b = ps[(i + 1) % ps.length]; area += a[0] * b[1] - b[0] * a[1]; }
    const way = Math.sign(area) || 1;
    // Corners: the pen's lifted there, and the next stroke starts.
    const dir = (i, j) => Math.atan2(ps[j][1] - ps[i][1], ps[j][0] - ps[i][0]);
    const turn = (a, b) => { let t = Math.abs(a - b) % (2 * Math.PI); return t > Math.PI ? 2 * Math.PI - t : t; };
    const cuts = [0];
    for (let i = 2; i < ps.length - 2; i++) if (turn(dir(i - 2, i), dir(i, i + 2)) > 0.8 && i - cuts.at(-1) > 2) {
      let best = i; for (let j = i; j < Math.min(i + 3, ps.length - 2); j++) if (turn(dir(j - 1, j), dir(j, j + 1)) > turn(dir(best - 1, best), dir(best, best + 1))) best = j;
      cuts.push(best); i = best + 1;
    }
    cuts.push(ps.length - 1);
    const whole = closed && cuts.length === 2 && turn(dir(ps.length - 3, ps.length - 1), dir(0, 2)) < 0.8;
    let out = "", at = 0;
    for (let c = 0; c < cuts.length - 1; c++) {
      let run = ps.slice(cuts[c], cuts[c + 1] + 1); if (run.length < 2) continue;
      // A hand doesn't draw the little kinks between a path's segments.
      for (let pass = 0; pass < 3 && run.length > 8; pass++) run = run.map((p, i) => (i && i < run.length - 1 ? [0, 1].map((k) => (run[i - 1][k] + 2 * p[k] + run[i + 1][k]) / 4) : p));
      const first = c === 0 && !closed, last = c === cuts.length - 2 && !closed;
      const runLen = (len * (run.length - 1)) / (ps.length - 1), left = [], right = [];
      const halves = run.map((p, i) => {
        const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [t[1], -t[0]], s = (runLen * i) / (run.length - 1);
        // The normal on the page, for the light.
        const g = [m.a * n[0] + m.c * n[1], m.b * n[0] + m.d * n[1]], gl = Math.hypot(...g) || 1, lit = (g[0] * SHADE[0] + g[1] * SHADE[1]) / gl;
        const round = closed && filled ? 0.66 + 0.95 * Math.max(0, lit * way) ** 1.3 : 0.7 + 0.5 * Math.abs(lit);
        let h = (w / 2) * round * (1 + 0.09 * wobble((at + s) * scale, k));
        // In to a point where a line starts and stops in the open, and a
        // touch lighter where two meet.
        const reach = Math.min(runLen * 0.42, (w * 7) ), ends = (d, open) => (open ? 0.16 + 0.84 * Math.min(1, d / reach) ** 0.7 : 0.62 + 0.38 * Math.min(1, d / (w * 1.6)));
        h *= Math.min(whole ? 1 : ends(s, first), whole ? 1 : ends(runLen - s, last));
        return { p, n, t, h };
      });
      halves.forEach((q) => { left.push([q.p[0] + q.n[0] * q.h, q.p[1] + q.n[1] * q.h]); right.push([q.p[0] - q.n[0] * q.h, q.p[1] - q.n[1] * q.h]); });
      const cap = (q, sign) => { const pts = []; for (let i = 1; i < 5; i++) { const a = (Math.PI * i) / 5, c2 = Math.cos(a), s2 = Math.sin(a); pts.push([q.p[0] + (q.n[0] * c2 + q.t[0] * sign * s2) * q.h, q.p[1] + (q.n[1] * c2 + q.t[1] * sign * s2) * q.h]); } return pts; };
      out += write([...left, ...cap(halves.at(-1), 1), ...right.reverse(), ...cap(halves[0], -1).reverse()], COARSE / scale);
      at += runLen;
    }
    return out;
  }

  /** A limb or a finger drawn as one thick stroke with a thinner one over
   * it: the edge that shows, heavier on the shadow side. */
  function tube(d, w, over, m) {
    return pieces(d).map((piece) => {
      const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1, { ps } = walk(piece.d, 3 / scale), k = seed++;
      const edge = (n, s) => { const g = [m.a * n[0] + m.c * n[1], m.b * n[0] + m.d * n[1]], gl = Math.hypot(...g) || 1, lit = (g[0] * SHADE[0] + g[1] * SHADE[1]) / gl; return over / 2 + ((w - over) / 2) * (0.68 + 0.85 * Math.max(0, lit) ** 1.3) * (1 + 0.08 * wobble(s, k)); };
      const L = [], R = [];
      let t0, t1;
      ps.forEach((p, i) => {
        const a = ps[Math.max(0, i - 1)], b = ps[Math.min(ps.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [t[1], -t[0]];
        if (!i) t0 = t; t1 = t;
        const hl = edge(n, i * 3), hr = edge([-n[0], -n[1]], i * 3 + 400);
        L.push([p[0] + n[0] * hl, p[1] + n[1] * hl]); R.push([p[0] - n[0] * hr, p[1] - n[1] * hr]);
      });
      const cap = (p, t, sign) => { const n = [t[1], -t[0]], pts = []; for (let i = 1; i < 12; i++) { const a = (Math.PI * i) / 12, v = [n[0] * Math.cos(a) + t[0] * sign * Math.sin(a), n[1] * Math.cos(a) + t[1] * sign * Math.sin(a)], h = edge(v, i * 9); pts.push([p[0] + v[0] * h, p[1] + v[1] * h]); } return pts; };
      return write([...L, ...cap(ps.at(-1), t1, 1), ...R.reverse(), ...cap(ps[0], t0, -1).reverse()], COARSE / scale);
    }).join("");
  }

  const shapes = [...svg.querySelectorAll("path,line,circle,ellipse,rect,polygon,polyline,use")].filter((el) => el !== ruler && !el.closest("defs,pattern,clipPath,mask,symbol"));
  const todo = [];
  for (const el of shapes) {
    const css = getComputedStyle(el), w = parseFloat(css.strokeWidth);
    if (css.stroke === "none" || !(w > 0) || css.strokeDasharray !== "none" || css.stroke.startsWith("url") || css.display === "none") continue;
    if (el.closest("[data-even]")) continue;
    let geo = el;
    if (el.tagName === "use") { geo = svg.querySelector(el.getAttribute("href") ?? "x"); if (!geo || el.hasAttribute("x") || el.hasAttribute("transform")) continue; }
    const d = outline(geo); if (!d) continue;
    const m = el.getCTM(), filled = css.fill !== "none";
    if (w * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) < FINE) continue;
    if (w > 11) {
      // The one drawn over it, if that's what this is.
      const next = el.nextElementSibling, nw = next && parseFloat(getComputedStyle(next).strokeWidth);
      if (css.stroke === INK && !filled && next?.tagName === "path" && next.getAttribute("d") === el.getAttribute("d") && nw < w && css.strokeLinecap === "round") todo.push({ el, kind: "tube", d: tube(d, w, nw, m), stroke: css.stroke });
      continue;
    }
    const shape = pieces(d).map((p) => line(p, w, m, filled)).join("");
    if (shape) todo.push({ el, kind: "line", d: shape, stroke: css.stroke, filled });
  }
  const hex = (c) => { const n = c.match(/[\d.]+/g)?.map(Number); return !n || n.length > 3 ? c : "#" + n.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""); };
  for (const { el, kind, d, stroke, filled } of todo) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d); p.setAttribute("fill", hex(stroke)); p.setAttribute("stroke", "none");
    for (const a of ["transform", "opacity", "clip-path"]) if (el.hasAttribute(a)) p.setAttribute(a, el.getAttribute(a));
    el.after(p);
    if (kind === "tube" || !filled) {
      // Other pieces may be made from this one (<use>, in their own colours): it stays, undrawn and untouched.
      if (el.id) { const defs = document.createElementNS(NS, "defs"); el.before(defs); defs.append(el); } else el.remove();
    }
    else el.setAttribute("stroke", "none");
  }
  ruler.remove();

  // Shade is hatched, not printed: pen strokes at a slant, in two lengths.
  for (const p of svg.querySelectorAll("pattern[id$=dot], pattern[id$=dotl]")) {
    const light = p.id.endsWith("dotl");
    p.setAttribute("width", "17"); p.setAttribute("height", "58"); p.setAttribute("patternTransform", "rotate(38)");
    p.innerHTML = `<path stroke="none" fill="${light ? "#fff5de" : "#000"}" d="M4 2Q6.400 20 4.600 44Q2.600 22 4 2ZM12.500-22Q14.700-6 13 13Q11.200-5 12.500-22ZM12.500 36Q14.700 52 13 71Q11.200 53 12.500 36Z"/>`;
  }
  return svg.outerHTML.replace(/\s*\n\s*/g, "\n");
}

/** The title page's Ace: which way each piece is turned in the page (AceHost.tsx), for the light. */
const placed = (part) => (part === "body" ? "translate(-44 68) scale(.86)"
  : ["sleeve", "gloveBack", "gloveFront"].includes(part) ? "" : "translate(-16 60) scale(.965) rotate(-4 300 380)");
const title = !only.length || only.includes("title") ? JSON.parse(readFileSync(TITLE[0], "utf8")) : null;
const inked = {};

let before = 0, after = 0;
// Three browsers at once, each taking the next drawing off the pile, biggest first.
const pile = files.map(([who, file]) => ({ who, file, source: readFileSync(join(FROM, who, file), "utf8") }));
for (const [part, html] of Object.entries(title?.parts ?? {})) pile.push({
  part, source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 760" fill="none" stroke="#0c1113" stroke-linejoin="round" stroke-linecap="round"><defs>${title.defs}</defs><g transform="translate(800 0) scale(-1 1)"><g transform="${placed(part)}"><g data-part="">${html}</g></g></g></svg>`,
});
pile.sort((a, b) => b.source.length - a.source.length);
const count = pile.length;
await Promise.all([0, 1, 2].map(async () => {
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.setContent("<body></body>");
  for (let next = pile.shift(); next; next = pile.shift()) {
    const done = await page.evaluate(ink, next.source);
    if (next.part) {
      const [, defs, , html] = done.match(/<defs>([\s\S]*?)<\/defs>([\s\S]*?)<g data-part="">([\s\S]*)<\/g><\/g><\/g><\/svg>/);
      inked[next.part] = html.trim(); inked[""] = defs;
    } else {
      mkdirSync(join(TO, next.who), { recursive: true });
      writeFileSync(join(TO, next.who, next.file), done.trim() + "\n");
    }
    before += next.source.length; after += done.length;
  }
  await browser.close();
}));
if (title) writeFileSync(TITLE[1], `// Written by scripts/ink-characters.mjs from art/title/ace.json: edit that one.
// Static, trusted SVG fragments.
export const ACE_PARTS = ${JSON.stringify(Object.fromEntries(Object.keys(title.parts).map((part) => [part, inked[part]])), null, 1)} as const;
export const ACE_DEFS = ${JSON.stringify(inked[""])};
`);
console.log(`${count} drawings inked, ${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB`);
