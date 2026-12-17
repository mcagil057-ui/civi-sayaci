# -*- coding: utf-8 -*-
"""
Satranç Koçu — kendi satranç uygulamanı canlı izleyen Türkçe koç.

Gerekli: python-chess  (pip install chess)
İsteğe bağlı: Stockfish programı. Bulunursa onu kullanır (çok güçlü);
bulunamazsa içindeki küçük motorla çalışır (daha zayıf ama tamamen yerel).

Uygulamana bağlamak için:
    from koc import Koc
    koc = Koc(yardim="ikisi")              # "beyaz", "siyah" veya "ikisi"
    ...her hamleden sonra:
    metin = koc.izle(tahta)                # tahta: chess.Board (hamle geçmişiyle)
    # ya da arayüz donmasın diye arka planda:
    koc.izle_arkaplanda(tahta, lambda metin: panel_goster(metin))

Kendi başına denemek için:  python koc.py
"""
import shutil
import threading
import time

import chess
import chess.engine

ISIM = {chess.PAWN: "piyon", chess.KNIGHT: "at", chess.BISHOP: "fil",
        chess.ROOK: "kale", chess.QUEEN: "vezir", chess.KING: "şah"}
TARAF = {chess.WHITE: "Beyaz", chess.BLACK: "Siyah"}
MAT = 100000


def tr_san(san):
    """Uluslararası gösterimi Türkçeye çevirir: K→Ş, Q→V, R→K, B→F, N→A."""
    return "".join({"K": "Ş", "Q": "V", "R": "K", "B": "F", "N": "A"}.get(c, c) for c in san)


# ------------------------------------------------------------------ Motor
class Analiz:
    """Bir pozisyonun sonucu. puan: sırası gelen tarafın gözünden (santipiyon)."""
    def __init__(self, tur, deger, pv):
        self.tur = tur          # "cp" ya da "mat"
        self.deger = deger      # cp: santipiyon, mat: kaç hamlede (+ biz, - rakip)
        self.pv = pv            # en iyi devam (hamle listesi)

    @property
    def hamle(self):
        return self.pv[0] if self.pv else None

    def cp(self):
        """Mat puanını da karşılaştırılabilir sayıya çevirir."""
        if self.tur == "mat":
            return (MAT - abs(self.deger) * 100) * (1 if self.deger > 0 else -1)
        return self.deger


# Konum tabloları (beyazın gözünden, a8'den h1'e)
PST = {
    chess.PAWN: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    chess.KNIGHT: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    chess.BISHOP: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    chess.ROOK: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    chess.QUEEN: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    chess.KING: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
}
DEGER = {chess.PAWN: 100, chess.KNIGHT: 320, chess.BISHOP: 330, chess.ROOK: 500, chess.QUEEN: 900, chess.KING: 0}


class IcMotor:
    """Stockfish yokken kullanılan küçük motor: alfa-beta + taş alma araması."""

    def __init__(self):
        self.bitis = 0

    def degerlendir(self, b):
        s = 0
        for kare, tas in b.piece_map().items():
            r, f = chess.square_rank(kare), chess.square_file(kare)
            idx = (7 - r) * 8 + f if tas.color == chess.WHITE else r * 8 + f
            v = DEGER[tas.piece_type] + PST[tas.piece_type][idx]
            s += v if tas.color == chess.WHITE else -v
        return s if b.turn == chess.WHITE else -s

    def _sirala(self, b):
        def puan(m):
            if b.is_capture(m):
                kurban = b.piece_at(m.to_square)
                return 10 * (DEGER[kurban.piece_type] if kurban else 100) - DEGER[b.piece_at(m.from_square).piece_type] + 10000
            return 900 if m.promotion else 0
        return sorted(b.legal_moves, key=puan, reverse=True)

    def _sakin(self, b, a, be, derin):
        dur = self.degerlendir(b)
        if dur >= be:
            return be
        a = max(a, dur)
        if derin > 4 or time.time() > self.bitis:
            return a
        for m in self._sirala(b):
            if not b.is_capture(m):
                break
            b.push(m)
            v = -self._sakin(b, -be, -a, derin + 1)
            b.pop()
            if v >= be:
                return be
            a = max(a, v)
        return a

    def _ara(self, b, d, a, be, ply, pv):
        if b.is_checkmate():
            return -MAT + ply
        if b.is_stalemate() or b.is_insufficient_material():
            return 0
        if d <= 0:
            return self._sakin(b, a, be, 0)
        en = -MAT * 2
        for m in self._sirala(b):
            b.push(m)
            alt = []
            v = 0 if b.is_repetition(2) else -self._ara(b, d - 1, -be, -a, ply + 1, alt)
            b.pop()
            if v > en:
                en = v
                pv[:] = [m] + alt
            a = max(a, v)
            if a >= be or time.time() > self.bitis:
                break
        return en

    def analiz(self, b, sure):
        b = b.copy()
        self.bitis = time.time() + sure
        sonuc = None
        for d in range(1, 7):
            pv = []
            v = self._ara(b, d, -MAT * 2, MAT * 2, 0, pv)
            if time.time() > self.bitis and sonuc is not None:
                break
            sonuc = (v, pv)
            if abs(v) > MAT - 100:
                break
        v, pv = sonuc
        if abs(v) > MAT - 100:
            hamle = (MAT - abs(v) + 1) // 2
            return Analiz("mat", hamle if v > 0 else -hamle, pv)
        return Analiz("cp", v, pv)


class Motor:
    """Stockfish varsa onu, yoksa iç motoru kullanır."""

    def __init__(self, stockfish_yolu=None):
        self.sf = None
        yol = stockfish_yolu or shutil.which("stockfish")
        if yol:
            try:
                self.sf = chess.engine.SimpleEngine.popen_uci(yol)
            except Exception:
                self.sf = None
        self.ic = IcMotor()
        self.kilit = threading.Lock()

    @property
    def guclu(self):
        return self.sf is not None

    def analiz(self, b, sure=1.5):
        with self.kilit:
            if self.sf:
                bilgi = self.sf.analyse(b, chess.engine.Limit(time=sure))
                puan = bilgi["score"].pov(b.turn)
                pv = bilgi.get("pv", [])
                if puan.is_mate():
                    return Analiz("mat", puan.mate(), pv)
                return Analiz("cp", puan.score(), pv)
            return self.ic.analiz(b, sure)

    def kapat(self):
        if self.sf:
            self.sf.quit()
            self.sf = None


# ------------------------------------------------------------------ Koç
class Koc:
    def __init__(self, yardim="ikisi", otomatik=True, sure=1.5, stockfish_yolu=None):
        self.yardim = yardim          # "beyaz", "siyah", "ikisi"
        self.otomatik = otomatik      # False ise sadece istenince öneri verir
        self.sure = sure              # saniye: motorun düşünme süresi
        self.motor = Motor(stockfish_yolu)
        self._sira_no = 0

    # --- tek tek kullanılabilen parçalar
    def yardim_var_mi(self, renk):
        return self.yardim == "ikisi" or (self.yardim == "beyaz") == (renk == chess.WHITE)

    def aciklama(self, b, m):
        """Bir hamlenin neden iyi olduğunu Türkçe anlatır."""
        san = b.san(m)
        if "#" in san:
            return "Bu hamle şah mat — oyunu kazanıyor!"
        tas = b.piece_at(m.from_square)
        parca = []
        if b.is_castling(m):
            parca.append("rok yaparak şahını güvene alıyor")
        if b.is_capture(m):
            kurban = b.piece_at(m.to_square)
            parca.append("rakibin " + (ISIM[kurban.piece_type] if kurban else "piyon") + " taşını alıyor")
        if m.promotion:
            parca.append("piyonu " + ISIM[m.promotion] + " yapıyor")
        if "+" in san:
            parca.append("şah çekiyor")
        if m.to_square in (chess.D4, chess.E4, chess.D5, chess.E5):
            parca.append("merkezi kontrol ediyor")
        ev = 0 if tas.color == chess.WHITE else 7
        if tas.piece_type in (chess.KNIGHT, chess.BISHOP) and chess.square_rank(m.from_square) == ev:
            parca.append("bir taşını geliştiriyor")
        if not parca and tas.piece_type == chess.KING:
            parca.append("şahını oyuna sokuyor, diğer taşlarına yardıma getiriyor")
        if not parca:
            parca.append("konumu iyileştiren sağlam bir hamle")
        s = ", ".join(parca)
        return s[0].upper() + s[1:] + "."

    def degerlendirme(self, a, taraf):
        if a.tur == "mat":
            if a.deger > 0:
                return "Mat var! %s doğru oynarsa %d hamlede mat ediyor." % (taraf, a.deger)
            return "Dikkat: rakibin %d hamlede mat tehdidi var. Savunmaya bak!" % abs(a.deger)
        p = a.deger / 100.0
        if p >= 3:
            t = taraf + " açık ara önde, kazanılacak oyun."
        elif p >= 1.5:
            t = taraf + " önde."
        elif p >= 0.5:
            t = taraf + " biraz daha iyi."
        elif p > -0.5:
            t = "Konum dengeye yakın."
        elif p > -1.5:
            t = taraf + " biraz geride."
        else:
            t = taraf + " geride, dikkatli savun."
        return "Değerlendirme: %s (%+.1f)" % (t, p)

    def tavsiye(self, a):
        if a.tur == "mat":
            return ""
        if a.cp() >= 300:
            return ("Öndeyken kazanmanın yolu: aynı hamleleri tekrarlama (aynı konum 3 kez olursa berabere biter). "
                    "Rakip şahı kenara sıkıştır, kendi şahını da yardıma getir, piyonunu vezire yürüt.")
        if a.cp() <= -300:
            return "Gerideyken: taşlarını koru, değişimden kaçın. Konum tekrarı ya da pat beraberliği kurtuluşun olabilir."
        return ""

    def acilis_ipucu(self, b):
        """Sadece normal başlangıçtan oynanan oyunlarda, ilk 11 hamlede."""
        if b.root().fen() != chess.STARTING_FEN or len(b.move_stack) >= 22:
            return ""
        renk = b.turn
        merkez = ["d4", "e4", "d3", "e3", "c4", "f4"] if renk == chess.WHITE else ["d5", "e5", "d6", "e6", "c5", "f5"]
        merkez_cikti = any(b.piece_at(chess.parse_square(k)) == chess.Piece(chess.PAWN, renk) for k in merkez)
        evler = {"b1": chess.KNIGHT, "g1": chess.KNIGHT, "c1": chess.BISHOP, "f1": chess.BISHOP} if renk == chess.WHITE \
            else {"b8": chess.KNIGHT, "g8": chess.KNIGHT, "c8": chess.BISHOP, "f8": chess.BISHOP}
        gelismemis = sum(1 for k, t in evler.items() if b.piece_at(chess.parse_square(k)) == chess.Piece(t, renk))
        kopya = b.root()
        rok = False
        for m in b.move_stack:
            if kopya.turn == renk and kopya.is_castling(m):
                rok = True
            kopya.push(m)
        if not merkez_cikti and len(b.move_stack) < 6:
            return "Önce merkezi tut: e ya da d piyonunu iki kare ileri oyna."
        if gelismemis >= 2:
            return "Taşlarını geliştir: atlarını ve fillerini oyuna sok. Veziri daha çıkarma."
        if gelismemis == 1:
            return "Kalan fil/atını da geliştir, sonra rok yapmaya hazırlan."
        if not rok:
            return "Şahını rok ile güvene al (çoğunlukla kısa rok)."
        return "Açılış iyi gidiyor. Artık plan yap: kaleleri açık dikeylere getir."

    def oneri(self, b, analiz=None):
        """Sırası gelen taraf için en iyi hamleyi ve açıklamasını döndürür (sözlük)."""
        a = analiz or self.motor.analiz(b, self.sure)
        if not a.hamle:
            return None
        m = a.hamle
        plan, kopya = [], b.copy()
        for h in a.pv[:6]:
            if h not in kopya.legal_moves:
                break
            plan.append(tr_san(kopya.san(h)))
            kopya.push(h)
        taraf = TARAF[b.turn]
        return {
            "hamle": m,                                          # chess.Move
            "uci": m.uci(),                                      # "g1f3" — ok çizmek için
            "baslik": "%s için en iyi hamle: %s (%s → %s)" % (taraf, tr_san(b.san(m)),
                                                              chess.square_name(m.from_square), chess.square_name(m.to_square)),
            "aciklama": self.aciklama(b, m),
            "degerlendirme": self.degerlendirme(a, taraf),
            "plan": plan,
            "tavsiye": self.tavsiye(a),
            "acilis": self.acilis_ipucu(b),
        }

    def hamle_yorumu(self, b, sonra=None):
        """Son oynanan hamle iyi miydi? (Hamleden ÖNCEKİ en iyi hamleyle karşılaştırır.)"""
        if not b.move_stack:
            return ""
        oynanan = b.peek()
        once = b.copy()
        once.pop()
        en_iyi = self.motor.analiz(once, self.sure)
        if en_iyi.hamle == oynanan:
            return "✅ %s — en iyi hamle!" % tr_san(once.san(oynanan))
        if b.is_checkmate():
            return "✅ Şah mat!"
        sonra = sonra or self.motor.analiz(b, self.sure)
        kayip = en_iyi.cp() - (-sonra.cp())     # oynayanın gözünden kaybedilen puan
        ad = tr_san(once.san(oynanan))
        daha_iyi = tr_san(once.san(en_iyi.hamle)) if en_iyi.hamle else "?"
        if kayip <= 50:
            return "👍 %s — iyi hamle." % ad
        if kayip <= 120:
            return "🙂 %s — fena değil ama %s daha iyiydi." % (ad, daha_iyi)
        if kayip <= 300:
            return "⚠️ %s bir hataydı. Daha iyisi: %s. %s" % (ad, daha_iyi, self.aciklama(once, en_iyi.hamle))
        return "❌ %s büyük hata! Daha iyisi: %s. %s" % (ad, daha_iyi, self.aciklama(once, en_iyi.hamle))

    # --- canlı izleme
    def izle(self, b, zorla=False):
        """Her hamleden sonra çağır: son hamleye yorum + sıradaki taraf için öneri (metin)."""
        satirlar = []
        if b.is_game_over():
            return self.durum(b)
        oner = zorla or (self.otomatik and self.yardim_var_mi(b.turn))
        simdi = self.motor.analiz(b, self.sure) if oner else None     # iki iş için tek analiz
        if b.move_stack and self.yardim_var_mi(not b.turn):
            satirlar.append(self.hamle_yorumu(b, simdi))
        if b.is_repetition(2):
            satirlar.append("🔁 Bu konum daha önce oldu. Bir kez daha tekrarlanırsa oyun berabere biter.")
        if oner:
            o = self.oneri(b, simdi)
            if o:
                if o["acilis"]:
                    satirlar.append("📖 Açılış tavsiyesi: " + o["acilis"])
                satirlar += ["➡️ " + o["baslik"], o["aciklama"], o["degerlendirme"]]
                if len(o["plan"]) > 1:
                    satirlar.append("Devamı (plan): " + " → ".join(o["plan"]))
                if o["tavsiye"]:
                    satirlar.append("💡 " + o["tavsiye"])
        elif self.otomatik:
            satirlar.append("Sıra %s tarafında. Yardım şu an sadece %s için açık." % (TARAF[b.turn], self.yardim.capitalize()))
        return "\n".join(s for s in satirlar if s)

    def izle_arkaplanda(self, b, geri_cagir, zorla=False):
        """Arayüz donmasın diye izle()'yi ayrı iş parçacığında çalıştırır.
        Bu arada yeni hamle gelirse eski sonuç atılır; sadece en güncel sonuç geri_cagir'a gider."""
        self._sira_no += 1
        no, kopya = self._sira_no, b.copy()

        def calis():
            metin = self.izle(kopya, zorla)
            if no == self._sira_no:
                geri_cagir(metin)
        threading.Thread(target=calis, daemon=True).start()

    def durum(self, b):
        if b.is_checkmate():
            return "🏁 Şah mat! %s kazandı." % TARAF[not b.turn]
        if b.is_stalemate():
            return "🤝 Pat — berabere."
        if b.is_insufficient_material():
            return "🤝 Mat için yeterli taş kalmadı — berabere."
        if b.can_claim_threefold_repetition() or b.is_fivefold_repetition():
            return "🤝 Aynı konum 3 kez oldu — berabere."
        if b.is_fifty_moves() or b.is_seventyfive_moves():
            return "🤝 50 hamle kuralı — berabere."
        return ""

    def kapat(self):
        self.motor.kapat()


# ------------------------------------------------------------------ Deneme (terminal)
TASLAR = {"P": "♙", "N": "♘", "B": "♗", "R": "♖", "Q": "♕", "K": "♔",
          "p": "♟", "n": "♞", "b": "♝", "r": "♜", "q": "♛", "k": "♚"}


def tahta_ciz(b, alttaki=chess.WHITE):
    satirlar = []
    sira = range(7, -1, -1) if alttaki == chess.WHITE else range(8)
    sutun = range(8) if alttaki == chess.WHITE else range(7, -1, -1)
    for r in sira:
        s = "%d " % (r + 1)
        for f in sutun:
            t = b.piece_at(chess.square(f, r))
            s += (TASLAR[t.symbol()] if t else "·") + " "
        satirlar.append(s)
    satirlar.append("  " + " ".join("abcdefgh"[f] for f in sutun))
    return "\n".join(satirlar)


def hamle_coz(b, yazi):
    yazi = yazi.strip().replace(" ", "").replace("-", "")
    try:
        m = chess.Move.from_uci(yazi.lower())
        if m not in b.legal_moves and len(yazi) == 4:          # piyon son sıraya: vezir yap
            m = chess.Move.from_uci(yazi.lower() + "q")
        if m in b.legal_moves:
            return m
    except ValueError:
        pass
    try:
        return b.parse_san(yazi)
    except ValueError:
        return None


def deneme():
    koc = Koc()
    b = chess.Board()
    print("Satranç Koçu — deneme")
    print("Motor:", "Stockfish" if koc.motor.guclu else "iç motor (Stockfish bulunamadı)")
    print("Hamle yaz: e2e4 ya da Nf3. Komutlar: ipucu, geri, yeni, beyaz/siyah/ikisi (yardım tarafı), oto (aç/kapat), cik")
    alttaki = chess.WHITE
    while True:
        print()
        print(tahta_ciz(b, alttaki))
        if b.is_game_over():
            print(koc.durum(b))
        g = input("%s > " % TARAF[b.turn]).strip().lower()
        if g in ("cik", "çık", "q"):
            break
        if g == "yeni":
            b = chess.Board()
            continue
        if g == "geri":
            if b.move_stack:
                b.pop()
            continue
        if g in ("beyaz", "siyah", "ikisi"):
            koc.yardim = g
            alttaki = chess.BLACK if g == "siyah" else chess.WHITE
            print("Yardım tarafı:", g)
            continue
        if g == "oto":
            koc.otomatik = not koc.otomatik
            print("Otomatik yardım", "açık" if koc.otomatik else "kapalı")
            continue
        if g == "ipucu":
            print(koc.izle(b, zorla=True))
            continue
        m = hamle_coz(b, g)
        if not m:
            print("Geçersiz hamle.")
            continue
        b.push(m)
        print(koc.izle(b))
    koc.kapat()


if __name__ == "__main__":
    deneme()
