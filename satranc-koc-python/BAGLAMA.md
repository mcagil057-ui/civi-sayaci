# Satranç Koçu: uygulamaya bağlama (Codex için talimat)

`koc.py` tek dosya. Gereken: `python-chess` (`pip install chess`).
Bilgisayarda `stockfish` programı bulunursa onu kullanır, yoksa içindeki küçük motorla çalışır.

## Uygulamaya ekleme

```python
from koc import Koc

koc = Koc(yardim="ikisi", otomatik=True, sure=1.5)
# yardim: "beyaz" | "siyah" | "ikisi"  -> hangi tarafa öneri verilsin
# otomatik: False ise sadece istenince öneri verir
# sure: motorun düşünme süresi (saniye)
```

Uygulamanın tahtası bir `chess.Board` olmalı (hamle geçmişiyle birlikte, `board.push(hamle)` ile oynanmış).
Kendi tahta yapısı varsa her hamleden sonra `chess.Board()` üzerine aynı hamleleri `push` etsin
veya en azından `chess.Board(fen)` versin (FEN ile verilirse açılış tavsiyesi ve tekrar uyarısı çalışmaz).

**Her hamleden sonra** (arayüz donmasın diye arka planda):

```python
koc.izle_arkaplanda(tahta, lambda metin: koc_paneli_guncelle(metin))
```

`metin` şunları içerir: son hamle iyi miydi/hata mıydı, sıradaki taraf için en iyi hamle,
neden iyi olduğu, kim önde, plan, açılış ve tekrar uyarıları. Panelde olduğu gibi gösterilebilir.

Arayüz ana iş parçacığından güncellenmeli (Pythonista'da `ui` için `@ui.in_background` / `ui.delay`).

## Tahtada ok çizmek için

```python
o = koc.oneri(tahta)        # sözlük ya da None (oyun bittiyse)
o["uci"]                    # "g1f3" -> ok g1'den f3'e
o["baslik"], o["aciklama"], o["degerlendirme"], o["plan"], o["tavsiye"], o["acilis"]
```

## "İpucu" düğmesi (otomatik kapalıyken)

```python
metin = koc.izle(tahta, zorla=True)
```

## Kapatırken

```python
koc.kapat()
```

## Deneme

`python koc.py` terminalde koçla oynatır: `e2e4` / `Nf3` hamle, `ipucu`, `geri`, `yeni`,
`beyaz` / `siyah` / `ikisi`, `oto`, `cik`.
