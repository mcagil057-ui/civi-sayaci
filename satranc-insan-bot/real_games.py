# Gerçek oyunlardan örnek: her iki oyuncu da belirli Lichess puan aralığında (blitz+)
import sys, json, random, os
LO, HI = int(os.environ.get('LO',1000)), int(os.environ.get('HI',1200))
sys.argv=[sys.argv[0],'data/snap1.zst','x']
import extract
lo, hi, N = int(sys.argv[1]) if False else LO, HI, 40
out=[]; rnd=random.Random(1)
for i,(h,mv) in enumerate(extract.games('data/snap1.zst')):
    if i < 2000000: 
        if i % 7: continue
    r=extract.wanted(h)
    if not r: continue
    w,b=int(h['WhiteElo']),int(h['BlackElo'])
    if lo<=w<hi and lo<=b<hi:
        toks=[t for t in extract.CLEAN.sub(' ',mv).split() if t not in ('1-0','0-1','1/2-1/2','*')]
        if len(toks)>=20: out.append({'w':w,'b':b,'moves':toks,'result':h.get('Result'),'term':h.get('Termination')})
    if len(out)>=N: break
json.dump(out,open('real_%d_%d.json'%(LO,HI),'w'))
print(len(out), 'oyun, ortalama hamle', sum(len(g['moves']) for g in out)/len(out)/2)
