/* İnsan gibi oynayan bot: Lichess'teki gerçek oyunlarla eğitilmiş küçük model.
   Pozisyon + Elo grubu -> her hamle için "bu seviyedeki insan bunu oynar mı" puanı. */
(function (root) {
  function f16(b64) {
    var bin = atob(b64), n = bin.length / 2, out = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var h = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      var s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
      out[i] = e === 0 ? s * m * 5.960464477539063e-8 : e === 31 ? (m ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + m / 1024);
    }
    return out;
  }
  function HumanBot(model) {
    this.meta = model.meta;
    this.layers = model.layers.map(function (L) { return { shape: L.shape, w: f16(L.w), b: f16(L.b) }; });
  }
  /* 3x3 (ya da 1x1) evrişim, 8x8 tahta, kenarlarda sıfır dolgu */
  function conv(inp, L, relu, res) {
    var co = L.shape[0], ci = L.shape[1], k = L.shape[2], w = L.w, out = new Float32Array(co * 64), pad = k === 3 ? 1 : 0;
    for (var o = 0; o < co; o++) {
      var bias = L.b[o];
      for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
        var s = bias;
        for (var i = 0; i < ci; i++) {
          var wb = ((o * ci + i) * k) * k, ib = i * 64;
          for (var dr = 0; dr < k; dr++) {
            var rr = r + dr - pad; if (rr < 0 || rr > 7) continue;
            for (var dc = 0; dc < k; dc++) {
              var cc = c + dc - pad; if (cc < 0 || cc > 7) continue;
              s += w[wb + dr * k + dc] * inp[ib + rr * 8 + cc];
            }
          }
        }
        var idx = o * 64 + r * 8 + c;
        if (res) s += res[idx];
        out[idx] = relu && s < 0 ? 0 : s;
      }
    }
    return out;
  }
  HumanBot.prototype.group = function (lichessElo) {
    var e = this.meta.edges;
    for (var i = 0; i < e.length; i++) if (lichessElo < e[i]) return i;
    return e.length;
  };
  /* game: chess.js nesnesi. Dönen: [{move (verbose), p (olasılık)}] büyükten küçüğe */
  HumanBot.prototype.predict = function (game, lichessElo) {
    var NB = this.meta.groups, x = new Float32Array((17 + NB) * 64);
    var black = game.turn() === 'b', board = game.board(), FILES = 'abcdefgh';
    var order = ['p', 'n', 'b', 'r', 'q', 'k'];
    for (var rk = 0; rk < 8; rk++) for (var f = 0; f < 8; f++) {
      var pc = board[7 - rk][f]; if (!pc) continue;            // board[0] = 8. sıra
      var sq = rk * 8 + f, us = pc.color === game.turn();
      if (black) sq ^= 56;                                     // siyahsa tahtayı çevir
      x[((us ? 0 : 6) + order.indexOf(pc.type)) * 64 + sq] = 1;
    }
    var fen = game.fen().split(' '), cr = fen[2], ep = fen[3];
    var bits = black ? ['k', 'q', 'K', 'Q'] : ['K', 'Q', 'k', 'q'];
    for (var k = 0; k < 4; k++) if (cr.indexOf(bits[k]) >= 0) for (var s = 0; s < 64; s++) x[(12 + k) * 64 + s] = 1;
    if (ep !== '-') x[16 * 64 + 40 + FILES.indexOf(ep[0])] = 1;
    var g = this.group(lichessElo);
    for (var s2 = 0; s2 < 64; s2++) x[(17 + g) * 64 + s2] = 1;
    var L = this.layers, h = conv(x, L[0], true), nb = (L.length - 2) / 2;
    for (var b = 0; b < nb; b++) { var t = conv(h, L[1 + 2 * b], true); h = conv(t, L[2 + 2 * b], true, h); }
    var pol = conv(h, L[L.length - 1], false);                // (to, from)
    var sqi = function (name) { var v = (name.charCodeAt(1) - 49) * 8 + FILES.indexOf(name[0]); return black ? v ^ 56 : v; };
    var moves = game.moves({ verbose: true }), seen = {}, out = [], mx = -1e9;
    moves.forEach(function (m) {
      if (m.promotion && m.promotion !== 'q') return;
      var key = m.from + m.to; if (seen[key]) return; seen[key] = 1;
      var logit = pol[sqi(m.to) * 64 + sqi(m.from)];
      out.push({ move: m, logit: logit }); if (logit > mx) mx = logit;
    });
    var sum = 0; out.forEach(function (o) { o.p = Math.exp(o.logit - mx); sum += o.p; });
    out.forEach(function (o) { o.p /= sum; });
    return out.sort(function (a, b) { return b.p - a.p; });
  };
  /* Olasılığa göre hamle seç (insanlar her zaman en olası hamleyi oynamaz) */
  HumanBot.prototype.pick = function (game, lichessElo, temp) {
    var ps = this.predict(game, lichessElo); if (!ps.length) return null;
    temp = temp || 1; var ws = ps.map(function (o) { return Math.pow(o.p, 1 / temp); }), sum = ws.reduce(function (a, b) { return a + b; }, 0);
    var r = Math.random() * sum;
    for (var i = 0; i < ps.length; i++) { r -= ws[i]; if (r <= 0) return ps[i].move; }
    return ps[0].move;
  };
  /* Chess.com Elo'sunu Lichess karşılığına çevir (yaklaşık; düşük seviyede Lichess puanları daha yüksek) */
  HumanBot.chesscomToLichess = function (e) { return Math.round(e * 0.75 + 520); };
  root.HumanBot = HumanBot;
  if (typeof module !== 'undefined') module.exports = HumanBot;
})(typeof window !== 'undefined' ? window : globalThis);
