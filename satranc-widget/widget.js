// Satranç Antrenman — mini. İki tarafı da sen oynarsın; İpucu en iyi hamleyi gösterir, Oyna onu oynar.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o = {}) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    tile: (name, o = {}) => Icon(name, { font: 20, color: accent, width: 36, height: 36, background: well, cornerRadius: 12, ...o }),
    hero: (label, value, font = 34, o = {}) => VStack({ align: "leading", spacing: 2 }, t(label, 15, "regular", { color: gray }), t(value, font, "bold", { contentTransition: "numericText", accentable: true, ...o })),
    pair: (title, line, font = 15, o = {}) => VStack({ align: "leading", spacing: font > 13 ? 6 : 4, maxWidth: "infinity", frameAlign: "leading" }, t(title, font, "semibold", o), line ? t(line, font, "regular", { color: gray, ...o }) : null),
    chip: (value, font = 15, o = {}) => t(value, font, "bold", { color: ground, background: accent, cornerRadius: 10, height: 36, padding: { horizontal: 8 }, ...o }),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const P = (light, dark) => ({ light, dark }), LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const GROUND = P("#2A2824", "#1C1B19"), INK = P("#F2F0EA", "#F2F0EA"), ACC = P("#8FB8FF", "#8FB8FF");
const { t, second, main, round, root: base } = system({ ground: GROUND, well: P("#36332E", "#2A2825"), ink: INK, gray: P("#F2F0EAB8", "#F2F0EAB3"), accent: ACC });
const LIGHT = "#EBECD0", DARK = "#8CAB68", PIECE = "#1B1A18", HINT = "#2F6FEB", SEL = "#D99A00";

// ---------- Kurallar ----------
const START = "rnbqkbnrpppppppp................................PPPPPPPPRNBQKBNR";
const sq = i => "abcdefgh"[i & 7] + (8 - (i >> 3));
const isW = c => c >= "A" && c <= "Z";
const sideOf = c => (c === "." ? "" : isW(c) ? "w" : "b");
const on = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]], KG = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const RD = [[-1, 0], [1, 0], [0, -1], [0, 1]], BD = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const NAME = { p: "Piyon", n: "At", b: "Fil", r: "Kale", q: "Vezir", k: "Şah" }, OBJ = { p: "piyonunu", n: "atını", b: "filini", r: "kalesini", q: "vezirini" };
const GL = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙", k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const glyph = x => GL[x] + "\uFE0E";
const key = p => p.b + p.t + p.cr + p.ep;
const posOf = s => ({ b: s.b, t: s.t, cr: s.cr, ep: s.ep });

function attacked(b, i, by) {
  const r = i >> 3, c = i & 7, up = x => (by === "w" ? x.toUpperCase() : x), at = (rr, cc) => (on(rr, cc) ? b[rr * 8 + cc] : "");
  const pr = by === "w" ? r + 1 : r - 1;
  if (at(pr, c - 1) === up("p") || at(pr, c + 1) === up("p")) return true;
  for (const [dr, dc] of KN) if (at(r + dr, c + dc) === up("n")) return true;
  for (const [dr, dc] of KG) if (at(r + dr, c + dc) === up("k")) return true;
  for (const [dirs, ps] of [[RD, "rq"], [BD, "bq"]]) for (const [dr, dc] of dirs) {
    let rr = r + dr, cc = c + dc;
    while (on(rr, cc)) { const x = b[rr * 8 + cc]; if (x !== ".") { if (sideOf(x) === by && ps.includes(x.toLowerCase())) return true; break; } rr += dr; cc += dc; }
  }
  return false;
}
function gen(p) {
  const b = p.b, t = p.t, out = [], add = (f, to, k = "") => out.push({ f, t: to, k });
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (sideOf(x) !== t) continue;
    const r = i >> 3, c = i & 7, l = x.toLowerCase();
    if (l === "p") {
      const d = t === "w" ? -1 : 1, st = t === "w" ? 6 : 1, one = (r + d) * 8 + c;
      if (on(r + d, c) && b[one] === ".") { add(i, one); if (r === st && b[one + d * 8] === ".") add(i, one + d * 8, "2"); }
      for (const dc of [-1, 1]) { if (!on(r + d, c + dc)) continue; const to = (r + d) * 8 + c + dc, y = b[to]; if (y !== "." && sideOf(y) !== t) add(i, to); else if (to === p.ep) add(i, to, "e"); }
      continue;
    }
    const steps = l === "n" ? KN : l === "k" ? KG : null;
    if (steps) { for (const [dr, dc] of steps) if (on(r + dr, c + dc) && sideOf(b[(r + dr) * 8 + c + dc]) !== t) add(i, (r + dr) * 8 + c + dc); continue; }
    for (const [dr, dc] of l === "r" ? RD : l === "b" ? BD : RD.concat(BD)) {
      let rr = r + dr, cc = c + dc;
      while (on(rr, cc)) { const to = rr * 8 + cc; if (b[to] === ".") add(i, to); else { if (sideOf(b[to]) !== t) add(i, to); break; } rr += dr; cc += dc; }
    }
  }
  const o = t === "w" ? "b" : "w", K = t === "w" ? 60 : 4, R = t === "w" ? "R" : "r";
  if (b[K] === (t === "w" ? "K" : "k") && !attacked(b, K, o)) {
    if (p.cr.includes(t === "w" ? "K" : "k") && b[K + 1] === "." && b[K + 2] === "." && b[K + 3] === R && !attacked(b, K + 1, o) && !attacked(b, K + 2, o)) add(K, K + 2, "c");
    if (p.cr.includes(t === "w" ? "Q" : "q") && b[K - 1] === "." && b[K - 2] === "." && b[K - 3] === "." && b[K - 4] === R && !attacked(b, K - 1, o) && !attacked(b, K - 2, o)) add(K, K - 2, "c");
  }
  return out;
}
const CRX = { 60: "KQ", 63: "K", 56: "Q", 4: "kq", 7: "k", 0: "q" };
function make(p, m) {
  const a = p.b.split(""), x = a[m.f];
  a[m.t] = x; a[m.f] = ".";
  if (x.toLowerCase() === "p" && (m.t < 8 || m.t > 55)) a[m.t] = isW(x) ? "Q" : "q";
  if (m.k === "e") a[(m.f & ~7) | (m.t & 7)] = ".";
  if (m.k === "c") { const rf = m.t > m.f ? m.f + 3 : m.f - 4, rt = m.t > m.f ? m.f + 1 : m.f - 1; a[rt] = a[rf]; a[rf] = "."; }
  let cr = p.cr;
  for (const s of [m.f, m.t]) if (CRX[s]) for (const ch of CRX[s]) cr = cr.replace(ch, "");
  return { b: a.join(""), t: p.t === "w" ? "b" : "w", cr, ep: m.k === "2" ? (m.f + m.t) / 2 : -1 };
}
const kingAt = (b, t) => b.indexOf(t === "w" ? "K" : "k");
const inCheck = p => attacked(p.b, kingAt(p.b, p.t), p.t === "w" ? "b" : "w");
const legal = p => gen(p).filter(m => { const n = make(p, m); return !attacked(n.b, kingAt(n.b, p.t), n.t); });

// ---------- Motor (küçük): alfa-beta + taş alma araması, tekrardan kaçınır ----------
const V = { p: 100, n: 310, b: 320, r: 500, q: 900, k: 0 }, MATE = 100000;
function evaluate(p) {
  const b = p.b, mat = { w: 0, b: 0 }; let s = 0, kw = 0, kb = 0;
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (x === ".") continue;
    const l = x.toLowerCase(), w = isW(x), r = i >> 3, c = i & 7, cen = 7 - Math.abs(3.5 - r) - Math.abs(3.5 - c);
    let v = V[l];
    if (l === "p") v += (w ? 6 - r : r - 1) * 8 + (c > 1 && c < 6 ? 6 : 0); else if (l === "n") v += cen * 5; else if (l === "b") v += cen * 3; else if (l === "q") v += cen;
    if (l === "k") { if (w) kw = i; else kb = i; } else if (l !== "p") mat[w ? "w" : "b"] += V[l];
    s += w ? v : -v;
  }
  const edge = i => Math.max(Math.abs(3.5 - (i >> 3)), Math.abs(3.5 - (i & 7))), dist = Math.abs((kw >> 3) - (kb >> 3)) + Math.abs((kw & 7) - (kb & 7));
  if (mat.w + mat.b <= 1600) {   // oyun sonu: şah merkeze; öndeki taraf rakip şahı kenara sıkıştırır
    s += (edge(kb) - edge(kw)) * 12;
    if (s > 250) s += edge(kb) * 20 + (14 - dist) * 6; else if (s < -250) s -= edge(kw) * 20 + (14 - dist) * 6;
  } else s += ((kw >> 3) === 7 ? 15 : 0) - ((kb >> 3) === 0 ? 15 : 0);
  return p.t === "w" ? s : -s;
}
const order = (p, ms) => ms.map(m => { const y = p.b[m.t]; return [m, y === "." ? (m.k === "e" ? 100 : 0) : V[y.toLowerCase()] * 10 - V[p.b[m.f].toLowerCase()] / 10]; }).sort((a, b) => b[1] - a[1]).map(x => x[0]);
function quies(p, a, bb, d, S) {
  const st = evaluate(p); if (st >= bb) return bb; if (st > a) a = st;
  if (d > 3 || Date.now() > S.end) return a;
  for (const m of order(p, legal(p).filter(m => p.b[m.t] !== "." || m.k === "e"))) { const v = -quies(make(p, m), -bb, -a, d + 1, S); if (v >= bb) return bb; if (v > a) a = v; }
  return a;
}
function nega(p, d, a, bb, ply, S) {
  const ms = legal(p); if (!ms.length) return inCheck(p) ? -MATE + ply : 0;
  if (d <= 0) return quies(p, a, bb, 0, S);
  let best = -Infinity;
  for (const m of order(p, ms)) { const v = -nega(make(p, m), d - 1, -bb, -a, ply + 1, S); if (v > best) best = v; if (v > a) a = v; if (a >= bb || Date.now() > S.end) break; }
  return best;
}
function search(p, keys) {
  const ms = order(p, legal(p)); if (!ms.length) return null;
  const S = { end: Date.now() + 2500 }; let best = ms[0], bv = 0;
  for (let d = 1; d <= 3; d++) {
    let cb = ms[0], cv = -Infinity, a = -Infinity;
    for (const m of ms) { const n = make(p, m), v = keys.includes(key(n)) ? 0 : -nega(n, d - 1, -Infinity, -a, 1, S); if (v > cv) { cv = v; cb = m; } if (v > a) a = v; if (Date.now() > S.end) break; }
    if (Date.now() > S.end && d > 1) break;
    best = cb; bv = cv;
  }
  return { m: best, v: bv };
}
const say = (p, m) => (m.k === "c" ? (m.t > m.f ? "Kısa rok" : "Uzun rok") : NAME[p.b[m.f].toLowerCase()] + " " + sq(m.f) + "→" + sq(m.t));
function why(p, m) {
  const n = make(p, m), l = p.b[m.f].toLowerCase(), y = p.b[m.t], chk = inCheck(n);
  if (chk && !legal(n).length) return "Şah mat, oyunu kazanır.";
  const w = [];
  if (m.k === "c") w.push("şahı güvene alır");
  if (y !== ".") w.push("rakibin " + OBJ[y.toLowerCase()] + " alır");
  if (m.k === "e") w.push("geçerken piyon alır");
  if (l === "p" && (m.t < 8 || m.t > 55)) w.push("vezir çıkarır");
  if (chk) w.push("şah çeker");
  if ([27, 28, 35, 36].includes(m.t) && l !== "k") w.push("merkezi tutar");
  if ((l === "n" || l === "b") && (m.f >> 3) === (p.t === "w" ? 7 : 0)) w.push("taşını oyuna sokar");
  if (l === "k" && m.k !== "c" && !w.length) w.push("şahı yardıma gelir");
  if (!w.length) w.push("konumu güçlendirir");
  const s = w.slice(0, 2).join(", "); return s[0].toUpperCase() + s.slice(1) + ".";
}
function statusOf(s) {
  const p = posOf(s), ms = legal(p), who = p.t === "w" ? "Beyaz" : "Siyah";
  if (!ms.length) return { over: true, text: inCheck(p) ? "Mat! " + (p.t === "w" ? "Siyah" : "Beyaz") + " kazandı" : "Pat, berabere", moves: [] };
  if (s.keys.filter(k => k === key(p)).length >= 3) return { over: true, text: "Berabere: 3 tekrar", moves: [] };
  if (!/[pnbrqPNBRQ]/.test(p.b)) return { over: true, text: "Berabere: yalnız şahlar", moves: [] };
  return { over: false, text: who + " oynayacak" + (inCheck(p) ? " · şah!" : ""), moves: ms };
}
const fresh = () => ({ b: START, t: "w", cr: "KQkq", ep: -1, sel: -1, hint: null, last: null, msg: "", note: "", hist: [], keys: [START + "wKQkq-1"] });
function doMove(s, m, note) {
  const p = posOf(s), n = make(p, m);
  s.hist = [...s.hist, { b: s.b, t: s.t, cr: s.cr, ep: s.ep, last: s.last }].slice(-40);
  s.msg = (p.t === "w" ? "Beyaz" : "Siyah") + ": " + say(p, m); s.note = note || "";
  Object.assign(s, n); s.last = { f: m.f, t: m.t }; s.sel = -1; s.hint = null;
  s.keys = [...s.keys, key(n)].slice(-120);
}
const matLine = s => { let d = 0; for (const x of s.b) if (x !== ".") d += (isW(x) ? 1 : -1) * Math.round(V[x.toLowerCase()] / 100);
  return "Malzeme: " + (d === 0 ? "eşit" : (d > 0 ? "Beyaz +" : "Siyah +") + Math.abs(d)); };
const taken = (s, white) => { const all = START.split("").filter(x => x !== "." && isW(x) === white), now = s.b.split(""); let out = "";
  for (const x of "QRBNP".split("").map(c => (white ? c : c.toLowerCase()))) { const n = all.filter(y => y === x).length - now.filter(y => y === x).length; for (let i = 0; i < n; i++) out += glyph(x); } return out; };

// ---------- Görünüm ----------
function board(s, st, B, tap) {
  const c = B / 8, ms = s.sel >= 0 ? st.moves.filter(m => m.f === s.sel).map(m => m.t) : [], H = s.hint, L = s.last, lw = 3, fs = c >= 34 ? 28 : c >= 24 ? 20 : 13;
  return VStack({ spacing: 0, width: B, height: B, cornerRadius: 6, background: LIGHT }, [0, 1, 2, 3, 4, 5, 6, 7].map(r => HStack({ spacing: 0 }, [0, 1, 2, 3, 4, 5, 6, 7].map(cc => {
    const i = r * 8 + cc, x = s.b[i], hi = H && (H.f === i || H.t === i), go = ms.includes(i);
    const z = ZStack({ width: c, height: c, label: sq(i) + (x === "." ? ", boş" : ", " + (isW(x) ? "beyaz " : "siyah ") + NAME[x.toLowerCase()].toLowerCase()) + (s.sel === i ? ", seçili" : "") + (go ? ", gidilebilir" : "") + (hi ? ", en iyi hamle" : "") },
      Rectangle({ fill: (r + cc) % 2 ? DARK : "clear" }),
      L && (L.f === i || L.t === i) ? Rectangle({ fill: "#F6F669", opacity: 0.55 }) : null,
      hi ? Rectangle({ stroke: HINT, lineWidth: lw }) : null,
      s.sel === i ? Rectangle({ stroke: SEL, lineWidth: lw }) : null,
      go ? Circle({ fill: { color: PIECE, opacity: 0.3 }, width: c * 0.32, height: c * 0.32 }) : null,
      x !== "." ? Text(glyph(x), { font: fs, color: PIECE, lineLimit: 1, width: c, textAlign: "center" }) : null);
    return tap ? Button({ action: "tap", args: { i }, style: "plain" }, z) : z;
  }))));
}
function lines(s, st) {
  const no = Math.floor((s.keys.length - 1) / 2) + 1;
  if (s.hint) return { a: st.text, b: s.hint.say, c: s.hint.why, hint: true };
  return { a: st.text, b: s.msg ? s.msg.replace(/^(Beyaz|Siyah): /, "") : "Hamle " + no, c: s.note || (s.msg ? "" : "Yeni oyun"), hint: false };
}
const moveLine = (ln, font, o = {}) => HStack({ spacing: 6, ...LEFT },
  Icon(ln.hint ? "lightbulb" : "arrow-right", { font, style: ln.hint ? "fill" : undefined, color: ln.hint ? ACC : INK, label: ln.hint ? "En iyi hamle" : "Son hamle" }),
  t(ln.b, font, "bold", { color: ln.hint ? ACC : INK, minScale: 0.87, ...o }));

widget = {
  layout: 2,
  initialState: fresh(),
  leftOut: { small: ["tap", "hint", "undo"], medium: ["tap"] },
  actions: {
    tap(ctx, args) { const s = ctx.state, st = statusOf(s), i = Number(args?.i); if (st.over || !(i >= 0 && i < 64)) return;
      if (s.sel >= 0) { const m = st.moves.find(m => m.f === s.sel && m.t === i); if (m) return doMove(s, m); }
      s.sel = sideOf(s.b[i]) === s.t && s.sel !== i ? i : -1; },
    hint(ctx) { const s = ctx.state; if (statusOf(s).over) return; const p = posOf(s), r = search(p, s.keys); if (r) s.hint = { f: r.m.f, t: r.m.t, say: say(p, r.m), why: why(p, r.m) }; },
    play(ctx) { const s = ctx.state; if (statusOf(s).over) return; const p = posOf(s), r = search(p, s.keys); if (r) doMove(s, r.m, why(p, r.m)); },
    undo(ctx) { const s = ctx.state; if (!s.hist.length) return; const h = s.hist[s.hist.length - 1];
      Object.assign(s, { b: h.b, t: h.t, cr: h.cr, ep: h.ep, last: h.last, sel: -1, hint: null, msg: "Hamle geri alındı", note: "" }); s.hist = s.hist.slice(0, -1); s.keys = s.keys.slice(0, -1); },
    reset(ctx) { Object.assign(ctx.state, fresh()); },
  },
  render(ctx) {
    const s = ctx.state, f = ctx.family, W = ctx.width, Hh = ctx.height, w = W - 40, h = Hh - 40, st = statusOf(s), ln = lines(s, st), root = { ...base };
    const hintB = round("lightbulb", "İpucu", "hint", undefined, { hidden: st.over }), playB = round("play", "En iyi hamleyi oyna", "play", undefined, { hidden: st.over, style: "fill" });
    const undoB = round("arrow-bend-up-left", "Geri al", "undo", undefined, { hidden: !s.hist.length }), resetB = round("arrow-counter-clockwise", "Yeni oyun", "reset");
    if (f === "small") {
      const K = st.over ? (st.text.startsWith("Mat") ? (s.t === "w" ? "k" : "K") : "K") : s.t === "w" ? "K" : "k";
      return VStack({ ...root, spacing: 0 },
        HStack({ spacing: 8, height: 36, ...LEFT },
          Text(glyph(K), { font: 28, color: PIECE, width: 36, height: 36, background: LIGHT, cornerRadius: 10, label: st.over ? "Oyun bitti" : (s.t === "w" ? "Beyaz" : "Siyah") + " sırada" }),
          resetB, Spacer({ minLength: 0 })),
        Spacer({ minLength: 0 }),
        VStack({ align: "leading", spacing: 6, ...LEFT }, t(ln.a, 15, "semibold", { ...LEFT, minScale: 0.87 }), second(ln.b, 13, LEFT)),
        Spacer({ minLength: 8 }),
        st.over ? main("Yeni oyun", "reset", undefined, { maxWidth: "infinity", icon: "arrow-counter-clockwise", height: 36, margin: { horizontal: -4, bottom: -4 } })
          : main("Oyna", "play", undefined, { maxWidth: "infinity", icon: "play", height: 36, margin: { horizontal: -4, bottom: -4 } }));
    }
    if (f === "medium")
      return HStack({ ...root, spacing: 16 }, board(s, st, h, false),
        VStack({ align: "leading", spacing: 6, ...FULL, frameAlign: "topLeading" },
          t(ln.a, 13, "semibold", LEFT), moveLine(ln, 15), second(ln.c, 13, { ...LEFT, lineLimit: 1 }), Spacer({ minLength: 0 }),
          HStack({ spacing: 8, margin: { bottom: -4, leading: -6 } }, hintB, playB, undoB, resetB)));
    const mats = VStack({ align: "leading", spacing: 4, ...LEFT }, second("Beyazın aldığı: " + (taken(s, false) || "yok"), 15), second("Siyahın aldığı: " + (taken(s, true) || "yok"), 15));
    const info = VStack({ align: "leading", spacing: 8, ...LEFT }, t(ln.a, 17, "semibold"), moveLine(ln, 20), second(ln.c || " ", 15, { lineLimit: 2 }));
    const bar = HStack({ spacing: 8, height: 40, maxWidth: "infinity", margin: { horizontal: -4 } },
      st.over ? main("Yeni oyun", "reset", undefined, { maxWidth: "infinity", icon: "arrow-counter-clockwise" }) : main("Oyna", "play", undefined, { maxWidth: "infinity", icon: "play" }), hintB, undoB, st.over ? null : resetB);
    if (f === "large") {
      const B = 256;
      return VStack({ ...root, spacing: 8 },
        HStack({ spacing: 8, height: B, maxWidth: "infinity", frameAlign: "leading" }, board(s, st, B, true),
          VStack({ spacing: 8, width: 32, maxHeight: "infinity", margin: { trailing: -4 } }, hintB, playB, undoB, resetB, Spacer({ minLength: 0 }))),
        VStack({ align: "leading", spacing: 6, ...LEFT }, HStack({ spacing: 8, ...LEFT }, t(ln.a, 15, "semibold"), Spacer({ minLength: 0 }), second(matLine(s), 13)),
          HStack({ spacing: 6, ...LEFT }, Icon(ln.hint ? "lightbulb" : "arrow-right", { font: 13, style: ln.hint ? "fill" : undefined, color: ln.hint ? ACC : INK, label: ln.hint ? "En iyi hamle" : "Son hamle" }),
            t(ln.b, 13, "bold", { color: ln.hint ? ACC : INK, fixedSize: true }), second(ln.c, 13, { minScale: 1 }))));
    }
    if (f === "extraWide") {
      const B = h;
      return HStack({ ...root, spacing: 32 }, HStack({ width: (w - 32) / 2, maxHeight: "infinity", frameAlign: "leading" }, board(s, st, B, true)),
        VStack({ align: "leading", spacing: 16, ...FULL }, info, mats, Spacer({ minLength: 0 }), bar));
    }
    return VStack({ ...root, spacing: 10 }, board(s, st, Math.min(w, h - 230), true), info, mats, Spacer({ minLength: 0 }), bar);
  },
  extraWide: ctx => widget.render(ctx),
};
