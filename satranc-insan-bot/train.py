# İnsan gibi hamle tahmin eden küçük model (Maia fikrine benzer, kendi kodumuz).
import sys, time, json, base64
import numpy as np
import torch, torch.nn as nn, torch.nn.functional as F

torch.set_num_threads(4)
NB = 8           # Elo grubu sayısı (extract.py ile aynı)
C, BLOCKS = int(sys.argv[3]) if len(sys.argv) > 3 else 48, int(sys.argv[4]) if len(sys.argv) > 4 else 5
DATA, OUT = sys.argv[1], sys.argv[2]
EPOCHS = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0
BS = 512

def to_input(planes, meta, ep, rating):
    n = len(planes)
    bits = np.unpackbits(planes.view(np.uint8).reshape(n, 12, 8), axis=2, bitorder='little').reshape(n, 12, 64)
    x = np.zeros((n, 12 + 4 + 1 + NB, 64), dtype=np.float32)
    x[:, :12] = bits
    for k in range(4):
        x[:, 12 + k] = ((meta >> k) & 1)[:, None]
    has = ep >= 0
    x[np.where(has)[0], 16, 40 + ep[has].astype(np.int64)] = 1
    x[np.arange(n), 17 + rating.astype(np.int64)] = 1
    return x.reshape(n, -1, 8, 8)

class Block(nn.Module):
    def __init__(s, c):
        super().__init__()
        s.c1, s.b1, s.c2, s.b2 = nn.Conv2d(c, c, 3, padding=1, bias=False), nn.BatchNorm2d(c), nn.Conv2d(c, c, 3, padding=1, bias=False), nn.BatchNorm2d(c)
    def forward(s, x):
        return F.relu(x + s.b2(s.c2(F.relu(s.b1(s.c1(x))))))

class Net(nn.Module):
    def __init__(s, cin=12 + 4 + 1 + NB, c=C, blocks=BLOCKS):
        super().__init__()
        s.inp, s.bn = nn.Conv2d(cin, c, 3, padding=1, bias=False), nn.BatchNorm2d(c)
        s.blocks = nn.Sequential(*[Block(c) for _ in range(blocks)])
        s.pol = nn.Conv2d(c, 64, 1)          # her başlangıç karesi için 64 hedef kare
    def forward(s, x):
        h = s.blocks(F.relu(s.bn(s.inp(x))))
        p = s.pol(h)                          # (n, to=64, 8, 8 = from)
        return p.flatten(2).transpose(1, 2).reshape(x.shape[0], 4096)   # index = from*64 + to

def fold(conv, bn):
    w = conv.weight.detach().clone()
    b = conv.bias.detach().clone() if conv.bias is not None else torch.zeros(w.shape[0])
    if bn is not None:
        s = bn.weight.detach() / torch.sqrt(bn.running_var + bn.eps)
        w = w * s[:, None, None, None]
        b = (b - bn.running_mean) * s + bn.bias.detach()
    return w.numpy().astype(np.float32), b.numpy().astype(np.float32)

def export(net, path, meta):
    net.eval()
    layers = [fold(net.inp, net.bn)]
    for bl in net.blocks:
        layers += [fold(bl.c1, bl.b1), fold(bl.c2, bl.b2)]
    layers.append(fold(net.pol, None))
    enc = lambda a: base64.b64encode(a.astype(np.float16).tobytes()).decode()
    json.dump({'meta': meta, 'layers': [{'shape': list(w.shape), 'w': enc(w), 'b': enc(b)} for w, b in layers]}, open(path, 'w'))

if __name__ == '__main__':
    d = np.load(DATA)
    n = len(d['move'])
    rng = np.random.default_rng(0)
    idx = rng.permutation(n)
    nval = min(60000, n // 30)
    val, tr = idx[:nval], idx[nval:]
    Xv = torch.from_numpy(to_input(d['planes'][val], d['meta'][val], d['ep'][val], d['rating'][val]))
    Yv = torch.from_numpy(d['move'][val].astype(np.int64)); Rv = d['rating'][val]
    net = Net()
    print('parametre', sum(p.numel() for p in net.parameters()), 'eğitim', len(tr), 'doğrulama', nval, flush=True)
    steps = int(len(tr) * EPOCHS / BS)
    opt = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=1e-4)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps, pct_start=0.05)
    t0 = time.time()
    def evaluate():
        net.eval(); acc = np.zeros(NB); cnt = np.zeros(NB)
        with torch.no_grad():
            pr = torch.cat([net(Xv[i:i + 4096]).argmax(1) for i in range(0, nval, 4096)])
        ok = (pr == Yv).numpy()
        for k in range(NB):
            m = Rv == k; acc[k] = ok[m].mean() if m.any() else 0; cnt[k] = m.sum()
        net.train()
        return ok.mean(), acc
    for step in range(steps):
        b = tr[rng.integers(0, len(tr), BS)]
        x = torch.from_numpy(to_input(d['planes'][b], d['meta'][b], d['ep'][b], d['rating'][b]))
        y = torch.from_numpy(d['move'][b].astype(np.int64))
        loss = F.cross_entropy(net(x), y)
        opt.zero_grad(); loss.backward(); opt.step(); sch.step()
        if step % 500 == 0 or step == steps - 1:
            msg = 'adım %d/%d kayıp %.3f süre %.0fs' % (step, steps, loss.item(), time.time() - t0)
            if step % 2000 == 0 or step == steps - 1:
                a, per = evaluate(); msg += ' | doğruluk %.3f grup: %s' % (a, ' '.join('%.2f' % v for v in per))
            print(msg, flush=True)
    torch.save(net.state_dict(), OUT + '.pt')
    a, per = evaluate()
    export(net, OUT + '.json', {'channels': C, 'blocks': BLOCKS, 'groups': NB, 'edges': [800, 1000, 1200, 1400, 1600, 1800, 2000],
                                'val_acc': round(float(a), 4), 'val_acc_by_group': [round(float(v), 4) for v in per]})
    print('bitti', a, per)
