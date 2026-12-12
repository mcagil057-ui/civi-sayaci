# Çivi Sayacı Telegram Botu — Kurulum

> **Şu an kullanılan: GitHub sürümü, kurulum gerektirmez.**
> `.github/workflows/telegram-bot.yml` görevi bota yazılan mesajları birkaç
> dakikada bir kontrol eder ve cevaplar (genelde 5–15 dk içinde). Mevcut
> `TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID` ve `RAPOR_KODU` gizli anahtarlarını
> kullanır.
>
> Aşağıdaki Cloudflare kurulumu yalnızca **anında** cevap isteyenler için.
> Cloudflare botu kurulursa GitHub'daki "Telegram Bot" görevini kapat, yoksa
> ikisi birbirinin mesajlarını kaçırır.

Bu bot Cloudflare Workers üzerinde 7/24 çalışır. Telegram'da bota yazdığın
anda saniyeler içinde cevap verir. Cloudflare'in ücretsiz planı yeter.

**Hazır olması gerekenler** (GitHub'a girdiğin değerlerin aynısı):

| Ad | Nereden |
|---|---|
| `TELEGRAM_TOKEN` | @BotFather'ın verdiği bot token |
| `TELEGRAM_CHAT_ID` | @userinfobot'un söylediği Id. Bilmiyorsan boş bırak, bot sana söyler (adım 6) |
| `RAPOR_KODU` | Çivi Sayacı → Notlar sekmesindeki Rapor Kodu |

Hepsi telefondan, tarayıcıyla yapılabilir.

## 1) Worker'ı oluştur
1. https://dash.cloudflare.com adresine gir. Soldan **Compute (Workers)** →
   **Workers & Pages** → **Create** → **Create Worker** (ya da "Start with Hello World").
2. Ad olarak `civi-sayaci-bot` yaz → **Deploy**.
3. **Edit code** düğmesine bas. Editördeki her şeyi sil ve bu klasördeki
   `worker.js` dosyasının tamamını yapıştır.
   Dosyanın ham hali: https://raw.githubusercontent.com/mcagil057-ui/civi-sayaci/main/telegram-bot/worker.js
4. Sağ üstten **Deploy**.

## 2) Veri deposu (KV) oluştur ve bağla
1. Soldan **Storage & Databases** → **KV** (Workers KV) → **Create** →
   ad: `civi-veri` → **Add/Create**.
2. Worker'a dön: **civi-sayaci-bot** → **Bindings** (ya da **Settings → Bindings**)
   → **Add binding** → **KV namespace**.
   - Variable name: `VERI` (büyük harflerle, tam böyle)
   - KV namespace: `civi-veri`
   → **Add/Save**.

## 3) Gizli ayarları gir
**civi-sayaci-bot** → **Settings** → **Variables and Secrets** → **Add**:

| Type | Name | Value |
|---|---|---|
| Secret | `TELEGRAM_TOKEN` | bot token |
| Secret | `TELEGRAM_CHAT_ID` | Telegram Id'n |
| Secret | `RAPOR_KODU` | Rapor Kodu |
| Text | `OTOMATIK_BILDIRIM` | `kapali` |

→ **Deploy/Save**.

## 4) Saatlik zamanlayıcı
**civi-sayaci-bot** → **Settings** → **Trigger Events** (ya da **Triggers**) →
**Add** → **Cron Triggers** → ifade: `7 * * * *` → **Add**.
(Bot her saat telefon verisini kalıcı depoya alır. ntfy mesajları 12 saatte
silindiği için bu şart.)

## 5) Botu Telegram'a bağla
Worker'ın adresini aç, sonuna `/kurulum` ekle. Örnek:

    https://civi-sayaci-bot.KULLANICI-ADIN.workers.dev/kurulum

Ekranda **"✅ Bot bağlandı"** yazmalı. "Eksik ayar" yazıyorsa 2. ve 3. adımları
kontrol et, sonra bu adresi tekrar aç.

## 6) Dene
Telegram'da bota **/start** yaz. Komutlar ve alttaki düğmeler gelir:

- `/bugun`: bugünün ara durumu
- `/dun`: dünün raporu
- `/hafta`, `/gecenhafta`: haftalık özetler
- `/test`: son telefon sağlık testi
- `/durum`: telefondan son veri ne zaman geldi

Bot "Bu bot özeldir, senin Telegram Id'n: …" derse o sayıyı
`TELEGRAM_CHAT_ID` olarak gir (adım 3). Bot yalnızca bu Id'ye cevap verir.

## İsteğe bağlı: gece raporunu da bu bota devret
Şu an gece raporu, haftalık özet ve test bildirimi GitHub görevlerinden
geliyor. GitHub bu görevleri uzun süre etkinlik olmayınca kapatabiliyor.
Bunları bu bota devretmek için:

1. `OTOMATIK_BILDIRIM` değerini `acik` yap.
2. GitHub'daki iki görevi kapat. Kapatmazsan aynı rapor iki kez gelebilir:
   depo → **Actions** → "Telegram Gunluk Rapor" → **⋯** → **Disable workflow**.
   Aynısını "Telefon Testi Hasat" için de yap.

## Kod güncellenirse
Editörde (adım 1.3) `worker.js`'i yeniden yapıştırıp **Deploy**'a basman yeter.
Ayarlar ve kayıtlı veri silinmez.

## Bilgisayardan kurmak istersen (isteğe bağlı)
```
cd telegram-bot
npx wrangler login
npx wrangler kv namespace create VERI      # çıkan id'yi wrangler.toml'a yaz
npx wrangler secret put TELEGRAM_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put RAPOR_KODU
npx wrangler deploy
```
Sonra 5. adımdaki `/kurulum` adresini aç.
