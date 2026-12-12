// Çivi Sayacı Telegram botu — GitHub Actions sürümü.
//
// .github/workflows/telegram-bot.yml bunu birkaç dakikada bir çalıştırır.
// Telegram'da bota yazılan ama henüz cevaplanmamış mesajları alır
// (getUpdates), worker.js'teki aynı komut mantığıyla cevaplar ve
// mesajları "okundu" olarak işaretler. Telegram cevaplanmamış mesajları
// 24 saat sakladığı için ayrıca bir kayıt tutmaya gerek yok.
//
// Geçmiş veri depodaki data/*.json dosyalarından, güncel veri telefonun
// yazdığı ntfy konusundan okunur.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { _ic, KOMUTLAR } from './worker.js';

const VERI_KLASORU = fileURLToPath(new URL('../data/', import.meta.url));

// worker.js geçmişi GitHub'ın ham dosya adresinden okur; burada depo zaten
// indirilmiş olduğundan aynı dosyaları yerelden ver (daha güncel).
const gercekFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const u = String(url);
  const m = u.match(/raw\.githubusercontent\.com\/.+\/data\/([\w.-]+\.json)$/);
  if (m) {
    try { return new Response(await readFile(VERI_KLASORU + m[1], 'utf8')); }
    catch (e) { return new Response('', { status: 404 }); }
  }
  return gercekFetch(url, opt);
};

const env = {
  TELEGRAM_TOKEN: process.env.TG_TOKEN,
  TELEGRAM_CHAT_ID: (process.env.TG_CHAT || '').trim(),
  RAPOR_KODU: process.env.TOPIC,
  OTOMATIK_BILDIRIM: 'kapali', // gece raporunu telegram-report.yml gönderiyor
  CALISMA: 'github',
  VERI: { get: async () => null, put: async () => {} }, // her çalışmada taze okunur
};

async function tg(metot, govde) {
  const r = await gercekFetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/${metot}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(govde),
  });
  const j = await r.json().catch(() => ({ ok: false, description: 'cevap okunamadı' }));
  if (!j.ok) console.log(`Telegram ${metot} hatası: ${j.error_code || ''} ${j.description || ''}`);
  return j;
}

if (!env.TELEGRAM_TOKEN || !env.TELEGRAM_CHAT_ID || !env.RAPOR_KODU) {
  console.log('Eksik secret: TELEGRAM_TOKEN, TELEGRAM_CHAT_ID ve RAPOR_KODU tanımlanmalı.');
  process.exit(1);
}

const ben = await tg('getMe', {});
if (ben.ok) console.log(`Bot: @${ben.result.username} (${ben.result.first_name})`);
const wh = await tg('getWebhookInfo', {});
if (wh.ok && wh.result.url) console.log('Uyarı: bota bağlı bir webhook var, mesajlar oraya gidiyor.');

let g = await tg('getUpdates', { timeout: 0, allowed_updates: ['message', 'edited_message'] });
if (!g.ok && g.error_code === 409) {
  // Daha önce bir webhook (ör. Cloudflare) kurulmuşsa getUpdates çalışmaz.
  console.log('Bota bağlı bir webhook var; kaldırılıp tekrar deneniyor.');
  await tg('deleteWebhook', { drop_pending_updates: false });
  g = await tg('getUpdates', { timeout: 0, allowed_updates: ['message', 'edited_message'] });
}
if (!g.ok) process.exit(1);

const guncellemeler = g.result || [];
console.log(`Bekleyen mesaj: ${guncellemeler.length}`);
if (guncellemeler.length === 0) process.exit(0);

let sonId = 0, komutMenusu = false;
for (const u of guncellemeler) {
  sonId = Math.max(sonId, u.update_id);
  const msg = u.message || u.edited_message;
  if (!msg || !msg.chat) continue;
  const chatId = String(msg.chat.id);

  if (chatId !== env.TELEGRAM_CHAT_ID) {
    await tg('sendMessage', { chat_id: chatId, text: 'Bu bot özeldir.' });
    console.log('Yabancı bir sohbetten gelen mesaj reddedildi.');
    continue;
  }
  if (!komutMenusu) { await tg('setMyCommands', { commands: KOMUTLAR }); komutMenusu = true; }

  const komut = _ic.komutBul(msg.text);
  let metin;
  try { metin = await _ic.cevapUret(env, komut); }
  catch (e) { metin = '⚠️ Bir hata oluştu, biraz sonra tekrar dene.\n(' + (e && e.message) + ')'; }
  const r = await tg('sendMessage', { chat_id: chatId, text: metin, reply_markup: _ic.KLAVYE });
  console.log(`"${komut}" komutu cevaplandı: ${r.ok ? 'tamam' : 'başarısız'}`);
}

// İşlenen mesajları Telegram'da okundu olarak işaretle.
await tg('getUpdates', { offset: sonId + 1, timeout: 0 });
