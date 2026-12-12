# Bilgisayar tarafı: kapanmayan bilgisayar + nöbetçiyle uyum

Bu talimat, Telegram botlarının (Oyungelistirme_bot, imei_bot,
Bir_dakikada_bilim_bot) işini yapan **Windows bilgisayardaki** Claude oturumu
için yazıldı. Ezber_bot'a ve Jarvis'e (Claude_mcagil_rapor2_bot) dokunulmaz.

GitHub tarafında hazır olan: `.github/workflows/telegram-bot.yml` içindeki
**nöbetçi** (telegram-bot/nobetci.mjs). Bilgisayar kapalıyken bu botlara
yazılan mesajlara "bilgisayar kapalı, mesajın bekletiliyor" der. Mesajları
**tüketmez** (getUpdates'i offset'siz çağırır), Telegram onları 24 saat saklar.
Bilgisayar açılınca buradaki Claude oturumları aynı mesajları alıp asıl işi yapar.

## 1) Uyku ve hazırda beklemeyi kapat (yönetici PowerShell)
```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /change monitor-timeout-ac 15     # ekran kapanabilir, bilgisayar açık kalır
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0   # dizüstüyse: kapak kapanınca bir şey yapma
powercfg /setactive SCHEME_CURRENT
```
Windows Update: Ayarlar → Windows Update → Gelişmiş → **Etkin saatler**'i
geniş tut; güncelleme sonrası yeniden başlatma olursa 3. adım her şeyi geri açar.

## 2) Elektrik gidip gelince açılma ve otomatik oturum (kullanıcı yapar)
- **BIOS/UEFI**: "Restore on AC Power Loss" / "AC Back" → **Power On**.
- **Otomatik oturum açma**: Sysinternals **Autologon** (Microsoft) ile, ya da
  `netplwiz` → "Kullanıcıların bu bilgisayarı kullanmak için…" kutusunu kaldır.
  Şifreyi kullanıcı kendisi girer; Claude şifre istemez/saklamaz.

## 3) Açılışta her şey kendiliğinden başlasın
Görev Zamanlayıcı'da **"Oturum açıldığında"** tetiklenen görevler:
1. **Claude masaüstü uygulaması** (Ayarlar'da "Başlangıçta aç" varsa o yeter).
2. **Bir_dakikada_bilim dinleyicisi**: şu an `C:\Users\tcagil\Desktop\hemcan\instagram\`
   altındaki kalıcı dinleyici (tg_izle.ps1'in izlediği). Nasıl başlatıldığını
   bul, aynısını açılış görevine koy.
3. **Oyungelistirme_bot ve imei_bot oturumları**: Bunlar Claude Code'un
   Telegram eklentisiyle açık bir Claude oturumuna bağlı. Her biri için hangi
   klasörde, hangi komutla (ör. `claude --channels plugin:telegram@…`,
   gerekiyorsa ayrı `TELEGRAM_STATE_DIR`) başlatıldığını bul ve açılışta
   kendiliğinden başlatan bir betik yaz (Windows Terminal'de ayrı sekmeler).
   Eklenti açılırken **bekleyen mesajları silmemeli** (drop_pending_updates
   kullanılmamalı); yoksa bilgisayar kapalıyken yazılanlar kaybolur.
4. Claude'daki zamanlanmış görevler (Ülkeyi yazı masası, onay+üretim, yükleme,
   20 dakikalık Telegram cevaplayıcı) uygulama açıkken zaten çalışır.

## 4) Kalp atışı (nöbetçi bilgisayarın açık olduğunu buradan anlar)
Görev Zamanlayıcı'da **5 dakikada bir** çalışan görev. Yalnızca Claude gerçekten
çalışıyorsa sinyal göndersin:
```powershell
# C:\Users\tcagil\kalp.ps1
if (Get-Process -Name "claude*" -ErrorAction SilentlyContinue) {
  curl.exe -s -m 10 -d "kalp" https://ntfy.sh/civi-nobet-kalp-d9451187cf68 | Out-Null
}
```
```powershell
$a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\Users\tcagil\kalp.ps1"
$t = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName "Claude kalp atisi" -Action $a -Trigger $t -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries)
```

## 5) Bot anahtarlarını GitHub'a ver (bir kez)
Nöbetçinin bu botlar adına "bekletiliyor" diyebilmesi için GitHub'da
`TG_NOBET_BOTLARI` adlı gizli anahtar gerekir. Değeri, her satırda bir bot:
```
oyun=OYUNGELISTIRME_BOT_TOKENI
imei=IMEI_BOT_TOKENI
bilim=BIR_DAKIKADA_BILIM_BOT_TOKENI
```
Tokenlar bu bilgisayardaki eklenti/dinleyici ayarlarında (`.env` dosyaları)
duruyor. `gh` kuruluysa, tokenları ekrana yazdırmadan:
```powershell
# geçici dosyaya yaz → gizli anahtar olarak yükle → dosyayı sil
gh secret set TG_NOBET_BOTLARI -R mcagil057-ui/civi-sayaci < $env:TEMP\nobet.txt
Remove-Item $env:TEMP\nobet.txt
```
`gh` yoksa: github.com/mcagil057-ui/civi-sayaci → Settings → Secrets and
variables → Actions → New repository secret → ad `TG_NOBET_BOTLARI`, değer
yukarıdaki üç satır. (Ezber_bot ve Jarvis **eklenmez**.)

## 6) Deneme
1. Kalp atışı görevini 15 dakika durdur, botlardan birine yaz → 5–15 dk içinde
   "bilgisayar kapalı" cevabı gelmeli.
2. Kalp atışını aç → aynı mesaja Claude asıl cevabı vermeli, nöbetçi susmalı.
