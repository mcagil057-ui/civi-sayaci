// Telegram nöbetçisi — bilgisayar kapalıyken botların sesi.
//
// Oyungelistirme_bot, imei_bot ve Bir_dakikada_bilim_bot asıl işlerini
// bilgisayardaki Claude oturumlarıyla yapar. Bilgisayar kapalıyken bu
// görev, bota yazılan mesaja "bilgisayar kapalı, mesajın bekletiliyor"
// diye kısa bir cevap verir.
//
// Mesajları TÜKETMEZ: getUpdates'i offset vermeden çağırır, yani Telegram
// mesajı silmez (24 saat saklar). Bilgisayar açılınca oradaki Claude
// oturumu aynı mesajı alıp asıl cevabı verir.
//
// Bilgisayar açıkken hiç karışmaz: bilgisayar 5 dakikada bir ntfy'deki
// kalp atışı konusuna yazar; son 12 dakikada kalp atışı varsa nöbetçi
// hiçbir bota dokunmadan çıkar.
//
// Ayarlar:
//   TG_NOBET_BOTLARI (secret) her satıra bir bot:  ad=token
//   KALP_KONU        (workflow içinde) kalp atışı ntfy konusu
//   data/telegram-nobet.json  hangi mesajlara cevap verildiği (yalnızca numaralar)
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const DURUM_DOSYASI = new URL('../data/telegram-nobet.json', import.meta.url);
const KALP_SURESI_DK = 12;          // bu kadar süre sinyal yoksa bilgisayar kapalı say
const SOHBET_ARALIGI_DK = 60;       // aynı sohbete en fazla saatte bir uyarı

const CEVAP =
  '🖥 Bilgisayar şu an kapalı ya da bağlantısı yok.\n' +
  'Mesajın kaybolmadı, bekletiliyor: bilgisayar açılınca Claude cevaplayacak ' +
  '(Telegram mesajları 24 saat saklar).';

function botlariOku() {
  return (process.env.TG_NOBET_BOTLARI || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s && !s.startsWith('#') && s.includes('='))
    .map(s => { const i = s.indexOf('='); return { ad: s.slice(0, i).trim(), token: s.slice(i + 1).trim() }; });
}

async function bilgisayarAcikMi(konu) {
  try {
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(konu)}/json?poll=1&since=${KALP_SURESI_DK}m`);
    if (!r.ok) return null;
    return (await r.text()).split('\n').some(s => s.includes('"event":"message"'));
  } catch (e) { return null; }
}

async function tg(token, metot, govde) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${metot}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(govde),
    });
    return await r.json();
  } catch (e) { return { ok: false, description: e.message }; }
}

export async function nobet({ botlar, konu, durum, simdi = Date.now() }) {
  const rapor = [];
  const acik = await bilgisayarAcikMi(konu);
  if (acik === null) { rapor.push('Kalp atışı okunamadı (ntfy); güvenli tarafta kalınıp hiçbir şey yapılmadı.'); return { rapor, degisti: false }; }
  if (acik) { rapor.push('Bilgisayar açık (kalp atışı var); nöbetçi karışmıyor.'); return { rapor, degisti: false }; }
  rapor.push('Bilgisayardan kalp atışı yok; botlar kontrol ediliyor.');

  let degisti = false;
  durum.cevaplanan ||= {};
  durum.sonUyari ||= {};
  for (const bot of botlar) {
    // offset YOK: mesajlar okunur ama Telegram'da bekletilmeye devam eder.
    const g = await tg(bot.token, 'getUpdates', { timeout: 0, limit: 100 });
    if (!g.ok) {
      rapor.push(`${bot.ad}: ${g.error_code === 409 ? 'başka biri dinliyor (bilgisayar açık olabilir), atlandı' : 'okunamadı: ' + (g.description || '')}`);
      continue;
    }
    const gorulen = new Set(durum.cevaplanan[bot.ad] || []);
    let yeni = 0, uyari = 0;
    for (const u of g.result || []) {
      if (gorulen.has(u.update_id)) continue;
      gorulen.add(u.update_id); yeni++; degisti = true;
      const m = u.message;
      if (!m || !m.chat || !m.from || m.from.is_bot) continue;
      if (!m.text && !m.caption && !m.photo && !m.voice && !m.document && !m.video) continue;
      // Depo herkese açık: sohbet numarası yerine kısa bir özet saklanır.
      const anahtar = createHash('sha256').update(`${bot.ad}:${m.chat.id}:${m.message_thread_id || 0}`).digest('hex').slice(0, 16);
      if (simdi - (durum.sonUyari[anahtar] || 0) < SOHBET_ARALIGI_DK * 60000) continue;
      const govde = { chat_id: m.chat.id, text: CEVAP, reply_to_message_id: m.message_id, allow_sending_without_reply: true };
      if (m.message_thread_id) govde.message_thread_id = m.message_thread_id;
      const s = await tg(bot.token, 'sendMessage', govde);
      if (s.ok) { durum.sonUyari[anahtar] = simdi; uyari++; }
    }
    durum.cevaplanan[bot.ad] = [...gorulen].sort((a, b) => a - b).slice(-300);
    rapor.push(`${bot.ad}: ${yeni} yeni mesaj, ${uyari} uyarı gönderildi`);
  }
  // Eski uyarı kayıtlarını temizle.
  for (const k of Object.keys(durum.sonUyari)) {
    if (simdi - durum.sonUyari[k] > 2 * 86400000) { delete durum.sonUyari[k]; degisti = true; }
  }
  return { rapor, degisti };
}

// Doğrudan çalıştırıldığında (GitHub görevi).
if (import.meta.url === `file://${process.argv[1]}`) {
  const botlar = botlariOku();
  const konu = process.env.KALP_KONU;
  if (!botlar.length) { console.log('TG_NOBET_BOTLARI tanımlı değil; nöbetçi atlandı.'); process.exit(0); }
  if (!konu) { console.log('KALP_KONU tanımlı değil.'); process.exit(1); }
  let durum = {};
  try { durum = JSON.parse(await readFile(DURUM_DOSYASI, 'utf8')); } catch (e) { /* ilk çalışma */ }
  const { rapor, degisti } = await nobet({ botlar, konu, durum });
  rapor.forEach(s => console.log(s));
  if (degisti) {
    await writeFile(DURUM_DOSYASI, JSON.stringify(durum, null, 1) + '\n');
    console.log('DURUM_DEGISTI');
  }
}
