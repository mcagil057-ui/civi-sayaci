// İnsan benzeri bot, eski Elo ayarı ve gerçek oyunlar: hata oranlarını Stockfish ile karşılaştırır.
const STOCKFISH = require('../sim/stockfish.asm.js');
const Chess = require('../sim/chess.js').Chess;
const HumanBot = require('./humanbot.js');
const fs = require('fs');
const [,, modelPath, plan, outFile] = process.argv;   // plan örn: "H700-H1500:10,R:20"
const bot = new HumanBot(JSON.parse(fs.readFileSync(modelPath, 'utf8')));
const real = JSON.parse(fs.readFileSync(__dirname + '/' + (process.env.REAL || 'real_1000_1200.json'), 'utf8'));

function cpOf(i){if(!i)return 0;if(i.kind==='mate')return (i.val>0?1:-1)*(100000-Math.abs(i.val)*100);return i.val;}
function pickElo(lines,best,userElo){var T=userElo+75,base=cpOf(best),c=[],w=[],sum=0;var tau=T<=400?260:T>=2600?6:260*Math.pow(6/260,(T-400)/2200);var maxLoss=Math.max(40,650-T*0.28);
  for(var k in lines){var L=lines[k];if(!L||!L.pv||!L.pv.length)continue;var loss=base-cpOf(L);if(loss>maxLoss)continue;var x=Math.exp(-loss/tau);c.push(L);w.push(x);sum+=x;}
  if(!c.length)return null;var r=Math.random()*sum;for(var i=0;i<c.length;i++){r-=w[i];if(r<=0)return c[i];}return c[c.length-1];}

const sf = STOCKFISH(); let waiter = null, lines = {};
sf.onmessage = l => { if (typeof l !== 'string') return;
  if (l.startsWith('info') && l.includes(' pv ') && !l.includes('bound')) { const sc = l.match(/score (cp|mate) (-?\d+)/), pv = l.match(/ pv (.+)$/), mp = l.match(/ multipv (\d+)/);
    if (sc) lines[mp ? +mp[1] : 1] = { kind: sc[1], val: +sc[2], pv: pv ? pv[1].split(' ') : [] }; }
  else if (l.startsWith('bestmove') && waiter) { const w = waiter; waiter = null; w(lines); } };
sf.postMessage('uci');
function analyse(fen, mpv, ms, sm) { return new Promise(res => { lines = {}; waiter = res; sf.postMessage('setoption name MultiPV value ' + mpv); sf.postMessage('position fen ' + fen); sf.postMessage('go movetime ' + ms + (sm ? ' searchmoves ' + sm.join(' ') : '')); }); }
async function evalPos(g) { if (g.in_checkmate()) return -100000; if (g.game_over()) return 0; const L = await analyse(g.fen(), 1, 100); return cpOf(L[1]); }

async function chooseMove(g, p) {
  if (p.t === 'H') { const T = +(process.env.TEMP || 1); if (T === 0) return bot.predict(g, HumanBot.chesscomToLichess(p.elo))[0].move; return bot.pick(g, HumanBot.chesscomToLichess(p.elo), T); }
  if (p.t === 'X') return hybrid(g, p.elo);
  const L = await analyse(g.fen(), 8, 200); const o = pickElo(L, L[1], p.elo) || L[1];
  const u = o.pv[0]; return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' };
}
// Birleşik: insan modelinin ilk 6 adayı, Stockfish ile puanlanır; Elo'ya göre hatalara ne kadar dikkat edileceği
function tauFor(lichess) { return +(process.env.TAU || 0) || Math.max(15, 100 * Math.pow(2, (1500 - lichess) / 200)); }
async function hybrid(g, chesscom) {
  const le = HumanBot.chesscomToLichess(chesscom), ps = bot.predict(g, le).slice(0, 6);
  if (ps.length === 1) return ps[0].move;
  const ucis = ps.map(o => o.move.from + o.move.to + (o.move.promotion || ''));
  const L = await analyse(g.fen(), ps.length, 300, ucis), sc = {};
  for (const k in L) if (L[k].pv[0]) sc[L[k].pv[0]] = cpOf(L[k]);
  let best = Math.max(...ucis.map(u => sc[u] ?? -1e6)), tau = tauFor(le);
  if (best > 300) {   // açık ara öndeyken: Stockfish'in hamlesini de aday yap, daha dikkatli oyna, tekrardan kaçın
    const B = await analyse(g.fen(), 1, 200), bu = B[1] && B[1].pv[0];
    if (bu && !ucis.includes(bu)) { const mv = g.moves({ verbose: true }).find(m => m.from + m.to + (m.promotion || '') === bu || m.from + m.to + 'q' === bu);
      if (mv) { ps.push({ move: mv, p: ps[0].p * 0.5 }); ucis.push(bu); sc[bu] = cpOf(B[1]); best = Math.max(best, sc[bu]); } }
    tau = Math.min(tau, 30);
    ps.forEach((o, i) => { g.move(o.move); if (g.in_threefold_repetition()) sc[ucis[i]] = 0; g.undo(); });
  }
  const w = ps.map((o, i) => o.p * Math.exp(-Math.max(0, best - (sc[ucis[i]] ?? best - 300)) / tau));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < ps.length; i++) { r -= w[i]; if (r <= 0) return ps[i].move; }
  return ps[0].move;
}
function parseP(s) { return { t: s[0], elo: +s.slice(1), name: s }; }

async function play(wp, bp) {
  const g = new Chess(), st = { w: [], b: [] }; let e = await evalPos(g);
  while (!g.game_over() && g.history().length < 200) {
    const p = g.turn() === 'w' ? wp : bp, side = g.turn();
    const m = await chooseMove(g, p); if (!g.move(m)) { console.error('geçersiz', p.name, m); break; }
    const e2 = await evalPos(g); st[side].push(Math.max(0, Math.min(1000, e + e2))); e = e2;
  }
  let res = '1/2'; if (g.in_checkmate()) res = g.turn() === 'w' ? '0-1' : '1-0';
  return { white: wp.name, black: bp.name, res, plies: g.history().length, st };
}
async function replay(gm) {
  const g = new Chess(), st = { w: [], b: [] }; let e = await evalPos(g);
  for (const san of gm.moves) { const side = g.turn(); if (!g.move(san, { sloppy: true })) break; const e2 = await evalPos(g); st[side].push(Math.max(0, Math.min(1000, e + e2))); e = e2; }
  return { white: 'R' + gm.w, black: 'R' + gm.b, res: gm.result, plies: g.history().length, st, real: true };
}
(async () => {
  for (const part of plan.split(',')) { const [m, n] = part.split(':');
    if (m === 'R') { const off = +(process.env.ROFF || 0); for (let i = 0; i < +n; i++) fs.appendFileSync(outFile, JSON.stringify(await replay(real[off + i])) + '\n'); continue; }
    const [a, b] = m.split('-').map(parseP);
    for (let i = 0; i < +n; i++) { const r = i % 2 ? await play(b, a) : await play(a, b); fs.appendFileSync(outFile, JSON.stringify(r) + '\n'); } }
  process.exit(0);
})();
