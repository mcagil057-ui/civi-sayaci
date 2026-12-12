// Çivi Sayacı — Telegram botu (Cloudflare Worker)
//
// GitHub görevlerinden farkı: bot 7/24 hazırda bekler. Sen Telegram'da
// yazdığın anda Telegram bu Worker'a haber verir (webhook) ve cevap
// saniyeler içinde gelir.
//
// Veri nereden geliyor?
//   1) Telefondaki Çivi Sayacı, son durumunu ntfy konusuna (RAPOR_KODU) yazar.
//      ntfy mesajları ~12 saat saklanır.
//   2) Worker her saat bu konuyu okuyup veriyi KALICI olarak KV deposuna
//      biriktirir (hasat). Komut geldiğinde de önce taze veriyi okur.
//   3) KV boşsa (ilk kurulum) geçmiş, GitHub'daki data/*.json dosyalarından
//      yüklenir.
//
// Ayarlar (Cloudflare → Worker → Settings → Variables and Secrets):
//   TELEGRAM_TOKEN   (Secret) BotFather'ın verdiği token
//   TELEGRAM_CHAT_ID (Secret) Senin Telegram Id'n — bot sadece sana cevap verir
//   RAPOR_KODU       (Secret) Çivi Sayacı → Notlar sekmesindeki Rapor Kodu
//   OTOMATIK_BILDIRIM (Text)  "acik" → gece raporu, haftalık özet ve yeni test
//                             bildirimini bu bot gönderir. "kapali" (varsayılan)
//                             → bunları hâlâ GitHub görevleri gönderir.
// Bağlantı (Bindings): KV namespace → değişken adı VERI
// Zamanlayıcı (Triggers → Cron): "7 * * * *" (saatte bir)

const GITHUB_RAW = 'https://raw.githubusercontent.com/mcagil057-ui/civi-sayaci/main/data/';
const TZ = 'Europe/Istanbul';
const KV_KEY = 'durum';
const GUN_ADI = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

// ---------------------------------------------------------------- tarih
function dayKey(date = new Date()) {
  // sv-SE biçimi YYYY-MM-DD verir.
  return new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function shiftDay(key, delta) {
  const d = new Date(key + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function dowOf(key) { return new Date(key + 'T12:00:00Z').getUTCDay(); } // 0=Pazar
function trDate(key) { const [y, m, g] = key.split('-'); return `${g}.${m}.${y}`; }
function clock(ts) {
  return new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}
function isoWeek(key) {
  const d = new Date(key + 'T12:00:00Z');
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function sureYaz(ms) {
  const dk = Math.floor((ms || 0) / 60000);
  const h = Math.floor(dk / 60);
  return h > 0 ? `${h} saat ${dk % 60} dk` : `${dk} dk`;
}
function onceYaz(ts) {
  const dk = Math.round((Date.now() - ts) / 60000);
  if (dk < 1) return 'az önce';
  if (dk < 60) return `${dk} dk önce`;
  const h = Math.round(dk / 60);
  if (h < 48) return `${h} saat önce`;
  return `${Math.round(h / 24)} gün önce`;
}

// ---------------------------------------------------------------- veri
function bosDurum() {
  return { days: {}, sent: [], weekSent: [], rate: 0, rateUnit: 'each', goal: 0, tests: [], yeniTestler: [], sonTelefon: 0 };
}

async function jsonGetir(url) {
  try {
    const r = await fetch(url, { cf: { cacheTtl: 60 } });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

async function durumYukle(env) {
  const kayit = await env.VERI.get(KV_KEY, 'json');
  if (kayit) return Object.assign(bosDurum(), kayit);
  // İlk çalışma: geçmişi GitHub'daki kalıcı dosyalardan al.
  const d = bosDurum();
  const stats = await jsonGetir(GITHUB_RAW + 'stats.json');
  if (stats) {
    d.days = stats.days || {};
    d.sent = stats.sent || [];
    d.weekSent = stats.weekSent || [];
    d.rate = stats.rate || 0;
    d.rateUnit = stats.rateUnit || 'each';
    d.goal = stats.goal || 0;
  }
  const testler = await jsonGetir(GITHUB_RAW + 'telefon-testleri.json');
  if (testler && Array.isArray(testler.tests)) d.tests = testler.tests;
  d._degisti = true;
  return d;
}

async function durumKaydet(env, d) {
  if (!d._degisti) return;
  delete d._degisti;
  // Son 60 günü ve son 50 testi tut.
  const gunler = Object.keys(d.days).sort();
  while (gunler.length > 60) delete d.days[gunler.shift()];
  d.tests = d.tests.sort((a, b) => b.t - a.t).slice(0, 50);
  d.sent = d.sent.slice(-120);
  d.weekSent = d.weekSent.slice(-30);
  await env.VERI.put(KV_KEY, JSON.stringify(d));
}

// ntfy'deki son 12 saatlik mesajları okuyup kalıcı duruma işler.
async function hasat(env, d) {
  if (!env.RAPOR_KODU) return;
  let metin = '';
  try {
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(env.RAPOR_KODU)}/json?poll=1&since=12h`);
    if (!r.ok) return;
    metin = await r.text();
  } catch (e) { return; }

  let snap = null, snapZaman = 0;
  for (const satir of metin.split('\n')) {
    if (!satir.trim()) continue;
    let m, obj;
    try { m = JSON.parse(satir); obj = JSON.parse(m.message); } catch (e) { continue; }
    if (!obj || typeof obj !== 'object') continue;
    if (obj.days) {
      const z = obj.updatedAt || (m.time || 0) * 1000;
      if (z >= snapZaman) { snap = obj; snapZaman = z; }
    }
    if (obj.reportSent && !d.sent.includes(obj.reportSent)) {
      d.sent.push(obj.reportSent); d._degisti = true;
    }
    if (obj.telefonTest && obj.telefonTest.t && !d.tests.some(t => t.t === obj.telefonTest.t)) {
      d.tests.push(obj.telefonTest);
      d.yeniTestler.push(obj.telefonTest.t);
      d._degisti = true;
    }
  }

  if (snap && snapZaman > (d.sonTelefon || 0)) {
    d.days = Object.assign({}, d.days, snap.days);
    d.sent = [...new Set([...d.sent, ...(snap.sent || [])])];
    if (snap.rate > 0) d.rate = snap.rate;
    if (snap.rateUnit) d.rateUnit = snap.rateUnit;
    if (snap.goal > 0) d.goal = snap.goal;
    d.sonTelefon = snapZaman;
    d._degisti = true;
  }
}

// ---------------------------------------------------------------- metinler
function kazanc(d, n) {
  if (!(d.rate > 0)) return null;
  const e = d.rateUnit === 'per50' ? (n / 50) * d.rate : n * d.rate;
  return e.toFixed(2);
}

function gunRaporu(d, key, baslik) {
  const ds = d.days[key];
  let t = `${baslik} (${trDate(key)})\n\n`;
  if (!ds || !ds.nails) return t + 'Bu gün hiç çivi sayılmadı.';
  t += `✅ Toplam çivi: ${ds.nails}\n`;
  t += `⏱ Çalışma süresi: ${sureYaz(ds.workMs)}`;
  if (ds.firstTs && ds.lastTs) {
    t += `\n🕐 İlk çivi: ${clock(ds.firstTs)} — Son çivi: ${clock(ds.lastTs)}`;
    if (ds.nails >= 2 && ds.lastTs > ds.firstTs) {
      const sn = (ds.lastTs - ds.firstTs) / 1000 / (ds.nails - 1);
      t += `\n⚡ Ortalama hız: ${sn.toFixed(1)} sn/çivi (${(60 / sn).toFixed(1)} çivi/dk)`;
    }
  }
  t += `\n📦 Tamamlanan 50'lik tur: ${ds.batches || 0}`;
  const k = kazanc(d, ds.nails);
  if (k) t += `\n💰 Kazanç: ₺${k}`;
  if (d.goal > 0) {
    t += ds.nails >= d.goal
      ? `\n🎯 Hedef: ${d.goal} — ✅ ulaşıldı`
      : `\n🎯 Hedef: ${d.goal} — ${ds.nails}/${d.goal} (kalan ${d.goal - ds.nails})`;
  }
  return t;
}

function haftaOzeti(d, sonGun, baslik) {
  // sonGun'ün içinde olduğu haftanın Pazartesi'sinden sonGun'e kadar.
  const geri = (dowOf(sonGun) + 6) % 7;
  let toplam = 0, is = 0, satirlar = '';
  for (let i = geri; i >= 0; i--) {
    const g = shiftDay(sonGun, -i);
    const ds = d.days[g] || {};
    toplam += ds.nails || 0; is += ds.workMs || 0;
    satirlar += `\n  ${GUN_ADI[dowOf(g)]} ${trDate(g).slice(0, 5)}: ${ds.nails || 0}`;
  }
  let t = `${baslik} (${isoWeek(sonGun)})\n\n✅ Toplam: ${toplam} çivi\n⏱ Toplam çalışma: ${sureYaz(is)}`;
  const k = kazanc(d, toplam);
  if (k) t += `\n💰 Kazanç: ₺${k}`;
  return t + `\n\nGünlük dağılım:${satirlar}`;
}

function testOzeti(test) {
  const i = test.isinma || {}, c = test.cihaz || {}, f = test.fps || {};
  let t = `🩺 Son Telefon Sağlık Testi\n📅 ${trDate(dayKey(new Date(test.t)))} ${clock(test.t)}\n\n`;
  t += `⭐ Puan: ${test.score ?? '—'}/100\n`;
  if (i.dusus != null) t += `🌡 Isınınca performans kaybı: %${i.dusus}\n`;
  if (i.sure) t += `⏳ Isınma testi süresi: ${Math.round(i.sure / 6) / 10} dk\n`;
  if (f.grafik) t += `🎞 Ekran akıcılığı: ${f.grafik} fps\n`;
  if (c.model) t += `📱 Cihaz: ${c.model}${c.os ? ' · ' + c.os : ''}`;
  return t.trim();
}

const YARDIM =
  '🔩 Çivi Sayacı Botu\n\n' +
  '/bugun — bugünün ara durumu\n' +
  '/dun — dünün raporu\n' +
  '/hafta — bu haftanın özeti\n' +
  '/gecenhafta — geçen haftanın özeti\n' +
  '/test — son telefon sağlık testi\n' +
  '/durum — verinin ne kadar güncel olduğu\n\n' +
  'Alttaki düğmeleri de kullanabilirsin.';

const KLAVYE = {
  keyboard: [
    [{ text: '📅 Bugün' }, { text: '⏪ Dün' }],
    [{ text: '📊 Hafta' }, { text: '🩺 Test' }, { text: 'ℹ️ Durum' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

function komutBul(metin) {
  const m = (metin || '').trim().toLocaleLowerCase('tr-TR').replace(/@\S+/, '');
  if (m.includes('bugün') || m.startsWith('/bugun')) return 'bugun';
  if (m.includes('dün') || m.startsWith('/dun')) return 'dun';
  if (m.startsWith('/gecenhafta') || m.includes('geçen hafta')) return 'gecenhafta';
  if (m.includes('hafta')) return 'hafta';
  if (m.includes('test')) return 'test';
  if (m.includes('durum')) return 'durum';
  return 'yardim';
}

function veriNotu(d) {
  if (!d.sonTelefon) return '\n\n⚠️ Son 12 saatte telefondan yeni veri gelmedi; gösterilen, kayıtlı son durum. Çivi Sayacı\'nı açınca güncellenir.';
  const eski = Date.now() - d.sonTelefon > 3 * 3600 * 1000;
  return `\n\n${eski ? '⚠️' : '☁️'} Telefondan son veri: ${onceYaz(d.sonTelefon)}`;
}

async function cevapUret(env, komut) {
  const d = await durumYukle(env);
  await hasat(env, d);
  await durumKaydet(env, d);
  const bugun = dayKey();
  switch (komut) {
    case 'bugun': return gunRaporu(d, bugun, '📅 Bugün — Ara Durum') + veriNotu(d);
    case 'dun': return gunRaporu(d, shiftDay(bugun, -1), '🔩 Günlük Rapor');
    case 'hafta': return haftaOzeti(d, bugun, '📊 Bu Hafta') + veriNotu(d);
    case 'gecenhafta': {
      const gecenPazar = shiftDay(bugun, -(((dowOf(bugun) + 6) % 7) + 1));
      return haftaOzeti(d, gecenPazar, '📊 Geçen Hafta');
    }
    case 'test': {
      const son = [...d.tests].sort((a, b) => b.t - a.t)[0];
      return son ? testOzeti(son) : '🩺 Henüz kayıtlı telefon testi sonucu yok.';
    }
    case 'durum': {
      const gunler = Object.keys(d.days).filter(k => d.days[k].nails > 0).sort();
      let t = 'ℹ️ Bot Durumu\n\n' + (env.CALISMA === 'github'
        ? '✅ Bot çalışıyor (GitHub, mesajlar birkaç dakikada bir kontrol edilir)\n'
        : '✅ Bot çalışıyor (7/24)\n');
      t += d.sonTelefon ? `☁️ Telefondan son veri: ${onceYaz(d.sonTelefon)}\n` : '☁️ Son 12 saatte telefondan yeni veri gelmedi\n';
      t += `📆 Kayıtlı çalışma günü: ${gunler.length}${gunler.length ? ` (son: ${trDate(gunler[gunler.length - 1])})` : ''}\n`;
      t += `🔔 Gece raporunu gönderen: ${env.OTOMATIK_BILDIRIM === 'acik' ? 'bu bot' : 'GitHub görevleri'}`;
      return t;
    }
    default: return YARDIM;
  }
}

// ---------------------------------------------------------------- Telegram
export const KOMUTLAR = [
  { command: 'bugun', description: 'Bugünün ara durumu' },
  { command: 'dun', description: 'Dünün raporu' },
  { command: 'hafta', description: 'Bu haftanın özeti' },
  { command: 'gecenhafta', description: 'Geçen haftanın özeti' },
  { command: 'test', description: 'Son telefon sağlık testi' },
  { command: 'durum', description: 'Veri ne kadar güncel' },
];

async function tg(env, metot, govde) {
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${metot}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(govde),
  });
  return r.json().catch(() => ({ ok: false }));
}

function mesajGonder(env, chatId, text, klavye = true) {
  const g = { chat_id: chatId, text };
  if (klavye) g.reply_markup = KLAVYE;
  return tg(env, 'sendMessage', g);
}

// Webhook gizli anahtarı token'dan türetilir; ayrıca ayar gerekmez.
async function webhookAnahtari(env) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('civi-webhook:' + env.TELEGRAM_TOKEN));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

async function telegramGuncelleme(request, env) {
  if (request.headers.get('x-telegram-bot-api-secret-token') !== await webhookAnahtari(env)) {
    return new Response('yetkisiz', { status: 401 });
  }
  const u = await request.json().catch(() => null);
  const msg = u && (u.message || u.edited_message);
  if (!msg || !msg.chat) return new Response('ok');

  const chatId = String(msg.chat.id);
  if (!env.TELEGRAM_CHAT_ID || chatId !== String(env.TELEGRAM_CHAT_ID).trim()) {
    await mesajGonder(env, chatId,
      `Bu bot özeldir.\n\nSenin Telegram Id'n: ${chatId}\n(Botun sahibiysen bu sayıyı Cloudflare'de TELEGRAM_CHAT_ID olarak gir.)`, false);
    return new Response('ok');
  }

  try {
    await mesajGonder(env, chatId, await cevapUret(env, komutBul(msg.text)));
  } catch (e) {
    await mesajGonder(env, chatId, '⚠️ Bir hata oluştu, biraz sonra tekrar dene.\n(' + (e && e.message) + ')');
  }
  return new Response('ok');
}

// Tarayıcıdan bir kez açılır: webhook'u ve komut menüsünü kaydeder.
async function kurulum(request, env) {
  const eksik = ['TELEGRAM_TOKEN', 'TELEGRAM_CHAT_ID', 'RAPOR_KODU'].filter(k => !env[k]);
  if (!env.VERI) eksik.push('VERI (KV bağlantısı)');
  const url = new URL(request.url);
  const sonuc = await tg(env, 'setWebhook', {
    url: `${url.origin}/telegram`,
    secret_token: await webhookAnahtari(env),
    allowed_updates: ['message', 'edited_message'],
    drop_pending_updates: true,
  });
  await tg(env, 'setMyCommands', { commands: KOMUTLAR });
  const satirlar = [];
  satirlar.push(sonuc.ok ? '✅ Bot bağlandı. Telegram\'a dönüp bota /start yaz.' : '❌ Bağlanamadı: ' + (sonuc.description || 'TELEGRAM_TOKEN doğru mu?'));
  if (eksik.length) satirlar.push('⚠️ Eksik ayar: ' + eksik.join(', '));
  return new Response(satirlar.join('\n'), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

// ---------------------------------------------------------------- zamanlayıcı
async function saatlikIs(env) {
  const d = await durumYukle(env);
  await hasat(env, d);

  if (env.OTOMATIK_BILDIRIM === 'acik' && env.TELEGRAM_CHAT_ID) {
    const chat = env.TELEGRAM_CHAT_ID;
    // Gece raporu: gece yarısından sonra, dün gönderilmemişse.
    const dun = shiftDay(dayKey(), -1);
    if (!d.sent.includes(dun) && d.days[dun] && d.days[dun].nails > 0) {
      const r = await mesajGonder(env, chat, gunRaporu(d, dun, '🔩 Çivi Sayacı — Günlük Rapor'), false);
      if (r.ok) {
        d.sent.push(dun); d._degisti = true;
        // Telefon aynı raporu tekrar göndermesin.
        await fetch(`https://ntfy.sh/${encodeURIComponent(env.RAPOR_KODU)}`, { method: 'POST', body: JSON.stringify({ reportSent: dun }) }).catch(() => {});
        const hafta = isoWeek(dun);
        if (dowOf(dun) === 0 && !d.weekSent.includes(hafta)) {
          const w = await mesajGonder(env, chat, haftaOzeti(d, dun, '📊 Çivi Sayacı — Haftalık Özet'), false);
          if (w.ok) d.weekSent.push(hafta);
        }
      }
    }
    // Yeni telefon testi bildirimi.
    for (const t of d.yeniTestler) {
      const test = d.tests.find(x => x.t === t);
      if (test) await mesajGonder(env, chat, '🔔 Yeni test sonucu geldi.\n\n' + testOzeti(test), false);
    }
  }
  if (d.yeniTestler.length) { d.yeniTestler = []; d._degisti = true; }
  await durumKaydet(env, d);
}

// ---------------------------------------------------------------- giriş
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/telegram') return telegramGuncelleme(request, env);
    if (url.pathname === '/kurulum') return kurulum(request, env);
    return new Response('Çivi Sayacı botu çalışıyor. İlk kurulum için adresin sonuna /kurulum ekleyip aç.', {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(saatlikIs(env));
  },
};

// Testler için dışa açılanlar.
export const _ic = { cevapUret, KLAVYE, dayKey, shiftDay, isoWeek, komutBul, gunRaporu, haftaOzeti, testOzeti, hasat, bosDurum };
