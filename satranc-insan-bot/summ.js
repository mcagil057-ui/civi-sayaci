const fs=require('fs');const L=process.argv.slice(2).flatMap(f=>fs.readFileSync(f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse));
const agg={},res={};
for(const r of L){for(const [k,a] of [[r.real?'Gerçek '+(+r.white.slice(1)>=1500?'1600-1800':'1000-1200'):r.white,r.st.w],[r.real?'Gerçek '+(+r.black.slice(1)>=1500?'1600-1800':'1000-1200'):r.black,r.st.b]]){const s=agg[k]=agg[k]||{g:0,n:0,sum:0,bl:0,mi:0};s.g++;s.n+=a.length;s.sum+=a.reduce((x,y)=>x+y,0);s.bl+=a.filter(x=>x>300).length;s.mi+=a.filter(x=>x>100&&x<=300).length;}
 if(!r.real){const k=[r.white,r.black].join(' vs ');res[k]=res[k]||{};const w=r.res==='1-0'?r.white:r.res==='0-1'?r.black:'berabere';res[k][w]=(res[k][w]||0)+1;}}
for(const k in agg){const s=agg[k];console.log(k.padEnd(22),'oyun',String(s.g).padStart(3),'| ort.kayıp',String(Math.round(s.sum/s.n)).padStart(4),'| büyük hata/oyun',(s.bl/s.g).toFixed(1),'| hata/oyun',(s.mi/s.g).toFixed(1),'| hamle/oyun',(s.n/s.g).toFixed(0));}
console.log(JSON.stringify(res));
