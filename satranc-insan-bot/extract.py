# Lichess PGN arşivinden, Elo gruplarına göre dengeli (pozisyon, insan hamlesi) örnekleri çıkarır.
import io, random, re, sys
import multiprocessing as mp
import numpy as np
import chess
import zstandard

SRC = sys.argv[1]
OUT = sys.argv[2]
GAMES_PER_BUCKET = int(sys.argv[3]) if len(sys.argv) > 3 else 60000
POS_PER_GAME = 10
MAXREAD = int(sys.argv[4]) if len(sys.argv) > 4 else 10**12
# Oynayan tarafın Lichess puanına göre gruplar
EDGES = [800, 1000, 1200, 1400, 1600, 1800, 2000]  # <800, 800-1000, ..., 2000+
NB = len(EDGES) + 1

def bucket(r):
    for i, e in enumerate(EDGES):
        if r < e:
            return i
    return len(EDGES)

HDR = re.compile(r'\[(\w+) "([^"]*)"\]')
CLEAN = re.compile(r'\{[^}]*\}|\$\d+|\d+\.(\.\.)?|[?!]+')

def encode(board):
    """Oynayan tarafın gözünden: 'biz' her zaman beyaz gibi, tahta gerekirse çevrilir."""
    b = board if board.turn == chess.WHITE else board.mirror()
    planes = np.zeros(12, dtype=np.uint64)
    for i, (pt, col) in enumerate([(p, c) for c in (chess.WHITE, chess.BLACK) for p in range(1, 7)]):
        planes[i] = np.uint64(int(b.pieces(pt, col)))
    meta = (b.has_kingside_castling_rights(chess.WHITE) << 0 | b.has_queenside_castling_rights(chess.WHITE) << 1 |
            b.has_kingside_castling_rights(chess.BLACK) << 2 | b.has_queenside_castling_rights(chess.BLACK) << 3)
    ep = chess.square_file(b.ep_square) if b.ep_square is not None else -1
    return planes, meta, ep

def move_index(board, mv):
    if board.turn == chess.BLACK:
        f, t = chess.square_mirror(mv.from_square), chess.square_mirror(mv.to_square)
    else:
        f, t = mv.from_square, mv.to_square
    return f * 64 + t

def work(item):
    text, wb, bb, seed = item
    rnd = random.Random(seed)
    toks = [t for t in CLEAN.sub(' ', text).split() if t not in ('1-0', '0-1', '1/2-1/2', '*')]
    n = len(toks)
    if n < 6:
        return []
    picks = set(rnd.sample(range(n), min(POS_PER_GAME, n)))
    last = max(picks)
    board = chess.Board()
    out = []
    try:
        for ply, san in enumerate(toks[:last + 1]):
            mv = board.parse_san(san)
            if ply in picks:
                if mv.promotion and mv.promotion != chess.QUEEN:
                    pass  # az görülen alt terfi: atla
                else:
                    planes, meta, ep = encode(board)
                    out.append((planes, meta, ep, wb if board.turn == chess.WHITE else bb, move_index(board, mv)))
            board.push(mv)
    except Exception:
        return out
    return out

def games(path):
    dctx = zstandard.ZstdDecompressor(max_window_size=2**31)
    fh = sys.stdin.buffer if path == '-' else open(path, 'rb')
    with dctx.stream_reader(fh) as r:
        txt = io.TextIOWrapper(r, encoding='utf-8', errors='ignore')
        hdr, moves = {}, []
        it = iter(txt)
        while True:
            try:
                line = next(it)
            except StopIteration:
                break
            except Exception:          # kesik dosyanın sonu
                break
            if line.startswith('['):
                if moves:
                    yield hdr, ' '.join(moves); hdr, moves = {}, []
                m = HDR.match(line)
                if m:
                    hdr[m.group(1)] = m.group(2)
            elif line.strip():
                moves.append(line.strip())
        if moves:
            yield hdr, ' '.join(moves)

def wanted(h):
    tc = h.get('TimeControl', '-')
    if tc == '-' or '+' not in tc:
        return None
    base, inc = tc.split('+')
    if int(base) + 40 * int(inc) < 180:      # mermi oyunlarını alma
        return None
    try:
        w, b = int(h['WhiteElo']), int(h['BlackElo'])
    except (KeyError, ValueError):
        return None
    if abs(w - b) > 200:
        return None
    return bucket(w), bucket(b), (w + b) // 2

def feed(counts, stats):
    for i, (h, mv) in enumerate(games(SRC)):
        stats[0] += 1
        if stats[0] > MAXREAD:
            return
        r = wanted(h)
        if not r:
            continue
        wb, bb, avg = r
        k = bucket(avg)
        if counts[k] >= GAMES_PER_BUCKET:
            if min(counts) >= GAMES_PER_BUCKET:
                return
            continue
        counts[k] += 1
        yield (mv, wb, bb, i)

if __name__ == '__main__':
    counts, stats = [0] * NB, [0]
    P, M, E, R, Y = [], [], [], [], []
    with mp.Pool(4) as pool:
        for res in pool.imap_unordered(work, feed(counts, stats), chunksize=64):
            for planes, meta, ep, rb, y in res:
                P.append(planes); M.append(meta); E.append(ep); R.append(rb); Y.append(y)
    np.savez(OUT, planes=np.array(P, dtype=np.uint64), meta=np.array(M, dtype=np.uint8),
             ep=np.array(E, dtype=np.int8), rating=np.array(R, dtype=np.int8), move=np.array(Y, dtype=np.int16))
    print('okunan oyun', stats[0], 'grup başına alınan', counts, 'örnek', len(Y))
    print('örnek/grup', np.bincount(np.array(R), minlength=NB).tolist())
