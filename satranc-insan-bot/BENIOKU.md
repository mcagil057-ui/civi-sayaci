# İnsan gibi satranç botu

Lichess açık oyun arşivindeki (CC0) gerçek oyunlarla eğitilmiş küçük model. Pozisyona ve Elo grubuna bakıp
"bu seviyedeki bir insan burada ne oynardı" diye tahmin eder. Antrenman uygulamasında Stockfish ile birlikte kullanılır:
model aday hamleleri verir, Stockfish puanlar, Elo hatalara ne kadar dikkat edileceğini belirler.

- `extract.py` — arşivden Elo gruplarına göre dengeli (pozisyon, insan hamlesi) örnekleri çıkarır.
  Örnek: `python3 extract.py lichess.pgn.zst train.npz 40000`
- `train.py` — modeli eğitir (48 kanal, 5 blok, ~222 bin parametre) ve `.json` olarak dışa aktarır.
  Örnek: `python3 train.py train.npz model 48 5 1.0`
- `humanbot.js` — modeli tarayıcıda/Node'da çalıştırır (dış kütüphane gerekmez).
- `insan_model.json` — eğitilmiş model (Ocak 2024 arşivinin ilk ~3,2 milyon oyunu, 3 milyon pozisyon;
  insan hamlesini birebir tahmin oranı %34,5).
- `sim_human.js`, `summ.js`, `real_games.py` — botun hata oranını gerçek oyuncularla karşılaştıran test düzeneği.

Elo grupları (Lichess puanı): <800, 800–1000, …, 1800–2000, 2000+.
Chess.com → Lichess yaklaşık dönüşüm: `lichess ≈ chesscom × 0.75 + 520`.
