/* =====================================================================
   Game Hub — Susun Kata: inti logika murni (tanpa DOM/jaringan).
   Semua keluaran bergantung hanya pada input. Rumus skor mengikuti
   Lampiran L3.1: pembulatan sekali di akhir, bonus kata kunci tidak
   dikalikan, dan skor Unik Race = floor(skor tanpa bonus × 1,5) + bonus.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.susunCore = {};

    var WORDS = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
        ? require('./susun-words.cjs')
        : (GH.susunWords || {});

    var VALUES = {
        a: 1, n: 1, i: 1, e: 1, r: 1, t: 1, s: 1, k: 1, u: 1, d: 1, m: 1, l: 1,
        p: 2, b: 2, g: 2, h: 2, o: 2, y: 2,
        c: 3, j: 3, w: 3,
        f: 4, v: 4, z: 4,
        q: 5, x: 5
    };
    var LENGTH_MULT = { 3: 1, 4: 1.5, 5: 2, 6: 3, 7: 4, 8: 5 };
    var MIN_KATA = { 6: 18, 7: 25, 8: 35 };
    var VOKAL = { a: true, i: true, u: true, e: true, o: true };
    var COMBO = [1, 1.2, 1.4, 1.6, 1.8, 2, 2];
    var ABJAD = 'abcdefghijklmnopqrstuvwxyz'.split('');

    /** Nilai apa pun → angka; nilai rusak memakai pengganti. */
    function toNumber(value, fallback) {
        var n = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(n)) return fallback;
        return n;
    }

    /** FNV-1a 32-bit untuk benih tekstual. */
    function hashSeed(value) {
        var str = String(value === null || value === undefined ? '' : value);
        var h = 2166136261;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    /** Pembuat acak berbenih mulberry32 + pembantu int/range/pick/shuffle. */
    function mulberry32(seed) {
        var a = typeof seed === 'number' && isFinite(seed) ? (seed >>> 0) : hashSeed(seed);
        function next() {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }
        next.int = function (n) { return Math.floor(next() * Math.max(0, n)); };
        next.range = function (lo, hi) { return lo + next.int(hi - lo + 1); };
        next.pick = function (arr) { return arr && arr.length ? arr[next.int(arr.length)] : null; };
        next.shuffle = function (arr) {
            var copy = arr.slice(), i, j, tmp;
            for (i = copy.length - 1; i > 0; i--) {
                j = next.int(i + 1);
                tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
            }
            return copy;
        };
        return next;
    }

    /** Kunci tanggal YYYYMMDD menurut WIB (Asia/Jakarta). */
    function wibDateKey(date) {
        var d = date instanceof Date ? date : new Date();
        try {
            var parts = new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
            }).format(d).split('-');
            if (parts.length === 3) return parts[0] + parts[1] + parts[2];
        } catch (e) { /* lingkungan tanpa Intl memakai UTC */ }
        var local = new Date(d.getTime() + 7 * 3600000);
        return String(local.getUTCFullYear()) +
            String(local.getUTCMonth() + 1).padStart(2, '0') +
            String(local.getUTCDate()).padStart(2, '0');
    }

    function dailySeed(dateKey, ukuran) {
        return hashSeed('susun:' + (dateKey || wibDateKey()) + ':' + (ukuran || 7));
    }

    function normWord(value) {
        return String(value == null ? '' : value).toLowerCase().trim();
    }

    function toLetters(value) {
        if (Array.isArray(value)) return value.slice();
        return String(value == null ? '' : value).split('');
    }

    function counts(letters) {
        var out = {};
        toLetters(letters).forEach(function (ch) {
            if (ch && ch !== '?') out[ch] = (out[ch] || 0) + 1;
        });
        return out;
    }

    function fits(word, letters) {
        var need = counts(word), have = counts(letters), keys = Object.keys(need);
        for (var i = 0; i < keys.length; i++) {
            if ((have[keys[i]] || 0) < need[keys[i]]) return false;
        }
        return true;
    }

    function nilaiHuruf(letters) {
        var total = 0;
        toLetters(letters).forEach(function (ch) {
            if (ch && ch !== '?') total += VALUES[ch] || 1;
        });
        return total;
    }

    /**
     * Skor satu kata. `huruf` boleh berisi '?' (Joker, bernilai 0).
     * Pembulatan hanya sekali, setelah semua pengali; bonus +50 ditambahkan
     * setelahnya dan tidak ikut dikalikan (L3.1.1).
     */
    function scoreWord(o) {
        o = o || {};
        var letters = Array.isArray(o.huruf) ? o.huruf : String(o.kata || '').split('');
        var panjang = letters.length;
        var pengali = LENGTH_MULT[panjang] || 1;
        var kombo = toNumber(o.kombo, 1);
        var emas = !!o.emas;
        var shortIndex = toNumber(o.shortIndex, 0);
        var shortFactor = (panjang === 3 && shortIndex >= 8) ? 0.5 : 1;
        var skor = Math.floor(nilaiHuruf(letters) * pengali * (emas ? 2 : 1) * kombo * shortFactor);
        if (o.keyword) skor += 50;
        return skor;
    }

    /** Skor kata Unik di Race. `bonusKunci` dikecualikan dari pengali 1,5. */
    function finalizeWordScore(word, unik) {
        word = word || {};
        var dasar = Math.max(0, toNumber(word.skorDasar, 0));
        var bonus = Math.max(0, toNumber(word.bonusKunci, 0));
        var tanpaBonus = Math.max(0, dasar - bonus);
        return Math.floor(tanpaBonus * (unik ? 1.5 : 1)) + bonus;
    }

    /** Kombo: kata pertama ×1,0; ke-2 ×1,2; ... maksimal ×2,0. */
    function comboMultiindex(streak) {
        var i = Math.max(0, Math.floor(toNumber(streak, 0)));
        return COMBO[Math.min(i, COMBO.length - 1)];
    }
    API.comboMultiplier = comboMultiindex;

    /** Kata 3 huruf ke-9 (indeks 8) dan seterusnya bernilai 50%. */
    function shortWordFactor(index) {
        return toNumber(index, 0) >= 8 ? 0.5 : 1;
    }

    function popcount(mask) {
        var n = 0;
        while (mask) { n += mask & 1; mask >>= 1; }
        return n;
    }

    /** Semua kata valid yang tersusun dari ubin (tanpa Joker). */
    function subwordsOf(letters, o) {
        o = o || {};
        var indeks = o.indeks || WORDS.indeks || {};
        var arr = Array.isArray(letters) ? letters.slice() : String(letters || '').split('');
        var jokerAt = arr.indexOf('?');
        if (jokerAt >= 0 && o.joker !== false) {
            var union = {}, hasil = [];
            ABJAD.forEach(function (ch) {
                var ganti = arr.slice();
                ganti[jokerAt] = ch;
                subwordsOf(ganti, Object.assign({}, o, { joker: false })).forEach(function (word) {
                    if (!union[word]) { union[word] = 1; hasil.push(word); }
                });
            });
            hasil.sort();
            return hasil;
        }
        var n = arr.length, seen = {}, out = [];
        for (var mask = 1; mask < (1 << n); mask++) {
            if (popcount(mask) < 3) continue;
            var picked = [];
            for (var i = 0; i < n; i++) if (mask & (1 << i)) picked.push(arr[i]);
            var sig = picked.sort().join('');
            var list = indeks[sig] || [];
            for (var j = 0; j < list.length; j++) {
                var word = list[j];
                if (!seen[word] && fits(word, arr)) { seen[word] = 1; out.push(word); }
            }
        }
        out.sort();
        return out;
    }

    /** Cek kata terhadap kamus dan rak; Joker boleh memilih huruf pengganti. */
    function checkWord(kata, letters, o) {
        o = o || {};
        var word = normWord(kata);
        var arr = Array.isArray(letters) ? letters.slice() : String(letters || '').split('');
        var kamus = o.kamus || WORDS.kamus || {};
        if (word.length < 3 || word.length > arr.length || !/^[a-z]+$/.test(word)) {
            return { ok: false, reason: 'panjang', joker: [] };
        }
        if (!kamus[word]) return { ok: false, reason: 'kamus', joker: [] };
        var jokerAt = arr.indexOf('?');
        if (jokerAt < 0) {
            return { ok: fits(word, arr), reason: fits(word, arr) ? null : 'huruf', joker: [] };
        }
        var pilihan = [];
        ABJAD.forEach(function (ch) {
            var ganti = arr.slice();
            ganti[jokerAt] = ch;
            if (fits(word, ganti)) pilihan.push(ch);
        });
        if (o.jokerHuruf) {
            var chosen = normWord(o.jokerHuruf).charAt(0);
            return {
                ok: pilihan.indexOf(chosen) >= 0,
                reason: pilihan.indexOf(chosen) >= 0 ? null : 'joker',
                joker: pilihan
            };
        }
        return { ok: pilihan.length > 0, reason: pilihan.length ? null : 'huruf', joker: pilihan };
    }

    function jumlahVokal(letters) {
        return toLetters(letters).filter(function (ch) { return !!VOKAL[ch]; }).length;
    }

    function kataValidEmas(letters, kataValid) {
        var original = Array.isArray(letters) ? letters.join('') : String(letters || '');
        var hasil = [];
        for (var i = 0; i < original.length; i++) {
            if (original.charAt(i) === '?') continue;
            var used = 0;
            kataValid.forEach(function (word) { if (word.indexOf(original.charAt(i)) >= 0) used++; });
            hasil.push({ indeks: i, huruf: original.charAt(i), dipakai: used });
        }
        return hasil;
    }

    /** Skor maksimum rak: tanpa Emas, tanpa kombo, tanpa Joker. */
    function rackScoreMaximum(rack, o) {
        rack = rack || {};
        var huruf = Array.isArray(rack) ? rack : (rack.huruf || []);
        var kataKunci = normWord((rack.kataKunci || (rack.kata_valid || [])[0] || '').toString());
        var kataValid = rack.kataValid || subwordsOf(huruf, o);
        var total = 0;
        kataValid.forEach(function (word) {
            total += scoreWord({ kata: word, kombo: 1, keyword: word === kataKunci });
        });
        return total;
    }

    function vokalLolos(ukuran, jumlah) {
        if (ukuran === 8) return jumlah >= 3 && jumlah <= 4;
        return jumlah >= 2 && jumlah <= 4;
    }

    var bobotKunciCache = {};

    /** Bobot pilihan kata kunci = kekayaan skor raknya (L3.2). */
    function bobotKunci(keyword) {
        if (bobotKunciCache[keyword] == null) {
            var huruf = keyword.split('');
            var kataValid = subwordsOf(huruf);
            var skor = rackScoreMaximum({ huruf: huruf, kataKunci: keyword, kataValid: kataValid });
            // Pangkat 0,7: cukup mengangkat median skor ke rentang 600-1800
            // tanpa mendorong jumlah kata melewati batas atas 90.
            bobotKunciCache[keyword] = Math.pow(Math.max(1, skor), 0.7);
        }
        return bobotKunciCache[keyword];
    }

    function pickWeighted(list, rng) {
        if (!list.length) return null;
        var total = 0, bobot = list.map(function (keyword) {
            var b = bobotKunci(keyword);
            total += b;
            return b;
        });
        var x = rng() * total;
        for (var i = 0; i < list.length; i++) {
            x -= bobot[i];
            if (x <= 0) return list[i];
        }
        return list[list.length - 1];
    }

    /**
     * Generator rak. `recent` berisi kata kunci 100 rak terakhir; pemanggil
     * yang menyimpan jendela tersebut supaya fungsi ini tetap murni.
     */
    function generateRack(seed, ukuran, o) {
        o = o || {};
        ukuran = toNumber(ukuran, 7);
        if (MIN_KATA[ukuran] == null) return null;
        var daftar = (o.kunci && o.kunci.length ? o.kunci : (WORDS.kunci || [])).slice();
        var recent = Array.isArray(o.recent) ? o.recent : [];
        // Kata kunci harus tepat sepanjang ukuran rak yang diminta.
        daftar = daftar.filter(function (keyword) { return keyword.length === ukuran; });
        daftar = daftar.filter(function (keyword) { return recent.indexOf(keyword) < 0; });
        if (!daftar.length) return null;
        var rng = mulberry32(seed);
        var attempts = toNumber(o.attempts, 120);
        var butuh = MIN_KATA[ukuran];
        var jumlahEmas = ukuran === 8 ? 2 : 1;

        for (var attempt = 0; attempt < attempts; attempt++) {
            var keyword = pickWeighted(daftar, rng);
            if (!keyword) break;
            var asli = keyword.split('');
            var acak = asli.slice();
            for (var t = 0; t < 24 && acak.join('') === keyword; t++) acak = rng.shuffle(asli);
            if (acak.join('') === keyword) continue;
            if (!vokalLolos(ukuran, jumlahVokal(acak))) continue;

            var kataValid = subwordsOf(acak, o);
            if (kataValid.length < butuh || kataValid.indexOf(keyword) < 0) continue;

            var emasInfo = kataValidEmas(acak, kataValid).filter(function (item) { return item.dipakai >= 5; });
            if (emasInfo.length < jumlahEmas) continue;

            var emas = rng.shuffle(emasInfo).slice(0, jumlahEmas).map(function (item) { return item.indeks; });
            return {
                seed: seed,
                kataKunci: keyword,
                huruf: acak,
                kataValid: kataValid,
                emas: emas,
                skorMaks: rackScoreMaximum({ huruf: acak, kataKunci: keyword, kataValid: kataValid })
            };
        }
        return null;
    }

    /** Jadwal pergeseran Huruf Emas pada detik 30 dan 60 (L3.1.3). */
    function goldSchedule(seed, ukuran, emasAwal) {
        var rng = mulberry32(hashSeed('emas:' + seed));
        var n = toNumber(ukuran, 7);
        var awal = Array.isArray(emasAwal) ? emasAwal.slice() : [toNumber(emasAwal, 0)];
        var hasil = [], sebelumnya = awal.slice();
        [30, 60].forEach(function (detik) {
            var pool = [];
            for (var i = 0; i < n; i++) if (sebelumnya.indexOf(i) < 0) pool.push(i);
            pool = rng.shuffle(pool);
            var next = pool.slice(0, Math.min(sebelumnya.length, pool.length));
            hasil.push({ detik: detik, indeks: next });
            sebelumnya = next.slice();
        });
        return hasil;
    }

    /** Bintang memakai persentase skor maksimum rak (L3.1.2). */
    function starThresholds(maks) {
        var m = Math.max(0, toNumber(maks, 0));
        return { satu: Math.floor(m * 0.25), dua: Math.floor(m * 0.40), tiga: Math.floor(m * 0.55) };
    }

    function rankStars(skor, maks) {
        var t = starThresholds(maks), s = toNumber(skor, 0);
        if (s >= t.tiga) return 3;
        if (s >= t.dua) return 2;
        if (s >= t.satu) return 1;
        return 0;
    }

    /** Konfigurasi 30 level kampanye; deterministik, tidak bergantung tanggal. */
    function levelConfig(nomor) {
        var n = Math.max(1, Math.min(30, Math.floor(toNumber(nomor, 1))));
        var rng = mulberry32(hashSeed('susun-level-' + n));
        var ukuran = n <= 5 ? 6 : (n <= 20 ? 7 : 8);
        var joker = n >= 10;
        var minPanjang = (n >= 25 || n % 7 === 0) ? 4 : 3;
        var wajib = n >= 12 ? ABJAD[rng.int(ABJAD.length)] : null;
        var durasi = n >= 20 ? 60 : 90;
        return {
            nomor: n,
            ukuran: ukuran,
            joker: joker,
            minPanjang: minPanjang,
            wajib: wajib,
            durasi: durasi,
            seed: hashSeed('susun-level-' + n + '-rack')
        };
    }

    function unikList(daftar) {
        var seen = {}, out = [];
        (Array.isArray(daftar) ? daftar : []).forEach(function (item) {
            var word = normWord(item);
            if (!word || seen[word]) return;
            seen[word] = 1;
            out.push(word);
        });
        return out;
    }

    /**
     * Validasi ulang kata lawan saat pembeberan. Kata di luar kamus ditolak
     * untuk kedua pemain; sisanya Unik atau Bersama.
     */
    function verifyRaceWords(daftarA, daftarB, o) {
        o = o || {};
        var kamus = o.kamus || WORDS.kamus || {};
        var a = unikList(daftarA), b = unikList(daftarB);
        var setB = {}, status = {};
        b.forEach(function (word) { setB[word] = true; });
        a.concat(b).forEach(function (word) {
            if (!kamus[word]) status[word] = 'ditolak';
            else status[word] = (a.indexOf(word) >= 0 && setB[word]) ? 'bersama' : 'unik';
        });
        return {
            a: a.map(function (word) { return { kata: word, status: status[word] }; }),
            b: b.map(function (word) { return { kata: word, status: status[word] }; }),
            status: status
        };
    }

    /**
     * Petunjuk: pilih satu kata belum ditemukan, lalu ungkap huruf pertama
     * dan panjangnya saja. Pilihan bergantung pada benih sehingga sama di
     * ronde yang sama, dan tidak mengulang petunjuk sebelumnya.
     */
    function pilihPetunjuk(rack, ditemukan, o) {
        o = o || {};
        var tidak = {};
        unikList(ditemukan).forEach(function (word) { tidak[word] = true; });
        unikList(o.sudah).forEach(function (word) { tidak[word] = true; });
        var kataValid = (rack && rack.kataValid) || [];
        var kandidat = kataValid.filter(function (word) {
            return tidak[word] !== true && word.length >= 4;
        });
        if (!kandidat.length) {
            kandidat = kataValid.filter(function (word) { return tidak[word] !== true && word.length >= 3; });
        }
        if (!kandidat.length) return null;
        // Utamakan kata yang kombinasi huruf awal + panjangnya unik, supaya
        // petunjuk tidak ambigu saat beberapa kata punya tanda yang sama.
        var sisaSemua = kataValid.filter(function (word) { return tidak[word] !== true; });
        var tanda = {};
        sisaSemua.forEach(function (word) {
            var kunci = word.charAt(0) + ':' + word.length;
            tanda[kunci] = (tanda[kunci] || 0) + 1;
        });
        var jelas = kandidat.filter(function (word) {
            return tanda[word.charAt(0) + ':' + word.length] === 1;
        });
        var pool = jelas.length ? jelas : kandidat;
        var rng = mulberry32((o.seed == null ? 1 : o.seed) ^ 0x5bd1e995);
        var teratas = pool.slice().sort(function (x, y) {
            return y.length - x.length ||
                scoreWord({ kata: y }) - scoreWord({ kata: x }) ||
                x.localeCompare(y);
        }).slice(0, Math.min(40, pool.length));
        var kata = rng.pick(teratas);
        return kata ? { kata: kata, awal: kata.charAt(0), panjang: kata.length } : null;
    }

    /** Kata terlewat dengan nilai tertinggi, maksimal lima (L3.1.7). */
    function kataTerlewat(rack, ditemukan, batas) {
        var found = {}, out = [];
        (Array.isArray(ditemukan) ? ditemukan : []).forEach(function (word) { found[normWord(word)] = true; });
        var kataValid = (rack && rack.kataValid) || [];
        kataValid.forEach(function (word) {
            if (found[word]) return;
            out.push({ kata: word, skor: scoreWord({ kata: word, kombo: 1 }) });
        });
        out.sort(function (x, y) { return y.skor - x.skor || y.kata.length - x.kata.length || x.kata.localeCompare(y.kata); });
        return out.slice(0, Math.max(0, toNumber(batas, 5)));
    }

    /* ---------------- Uji otomatis ---------------- */
    function runTests() {
        var passed = 0, failed = 0, total = 0;
        function check(label, fn) {
            total++;
            var ok = false;
            try { ok = !!fn(); } catch (e) { ok = false; }
            if (ok) passed++; else failed++;
            console.log((ok ? 'LULUS ' : 'GAGAL ') + label);
        }

        check('ADA = 3', function () { return scoreWord({ kata: 'ada' }) === 3; });
        check('KAMI = 6', function () { return scoreWord({ kata: 'kami' }) === 6; });
        check('BAKAR = 12', function () { return scoreWord({ kata: 'bakar' }) === 12; });
        check('BAKAR emas kombo ×1,4 = 33', function () {
            return scoreWord({ kata: 'bakar', emas: true, kombo: 1.4 }) === 33;
        });
        check('BERKATA kata kunci = 82', function () { return scoreWord({ kata: 'berkata', keyword: true }) === 82; });
        check('BERKATA emas kata kunci = 114', function () {
            return scoreWord({ kata: 'berkata', emas: true, keyword: true }) === 114;
        });
        check('Kata 3 huruf ke-9 bernilai 50%', function () {
            return scoreWord({ kata: 'ada', shortIndex: 8 }) === 1 && shortWordFactor(7) === 1;
        });
        check('Kombo maksimal ×2,0', function () {
            return comboMultiindex(0) === 1 && comboMultiindex(3) === 1.6 && comboMultiindex(99) === 2;
        });
        check('Unik Race: floor(skor×1,5) tanpa mengali bonus', function () {
            return finalizeWordScore({ skorDasar: 33 }, true) === 49 &&
                finalizeWordScore({ skorDasar: 82, bonusKunci: 50 }, true) === 98 &&
                finalizeWordScore({ skorDasar: 82, bonusKunci: 50 }, false) === 82;
        });
        check('Bintang 25/40/55%', function () {
            var t = starThresholds(1000);
            return t.satu === 250 && t.dua === 400 && t.tiga === 550 && rankStars(551, 1000) === 3;
        });
        check('Harian deterministik per tanggal', function () {
            return dailySeed('20261129', 7) === dailySeed('20261129', 7) &&
                dailySeed('20261129', 7) !== dailySeed('20261130', 7);
        });
        check('Jadwal Emas detik 30 dan 60', function () {
            var jadwal = goldSchedule(123, 7, [2]);
            return jadwal.length === 2 && jadwal[0].detik === 30 && jadwal[1].detik === 60 &&
                jadwal[0].indeks[0] !== 2 && jadwal[1].indeks[0] !== jadwal[0].indeks[0];
        });
        check('Verifikasi Unik/Bersama/ditolak', function () {
            var v = verifyRaceWords(['kucing', 'secretword'], ['kucing', 'bintang']);
            return v.status.kucing === 'bersama' && v.status.bintang === 'unik' &&
                v.status.secretword === 'ditolak';
        });
        check('Joker menerima satu huruf pengganti', function () {
            var cek = checkWord('bakar', ['b', '?', 'k', 'a', 'r'], { jokerHuruf: 'a' });
            return cek.ok;
        });
        check('Level 10 menyalakan Joker, Level 1 tidak', function () {
            return levelConfig(1).joker === false && levelConfig(10).joker === true &&
                levelConfig(30).ukuran === 8;
        });

        var racks = [], recent = [], generatorOk = true, detail = '';
        for (var i = 1; i <= 200 && generatorOk; i++) {
            var rack = generateRack(hashSeed('uji-rak-' + i), 7, { recent: recent });
            if (!rack) { generatorOk = false; detail = 'rak ' + i + ' gagal dibuat'; break; }
            var vokal = jumlahVokal(rack.huruf);
            var emasBisa = kataValidEmas(rack.huruf, rack.kataValid).filter(function (x) { return x.dipakai >= 5; });
            if (rack.kataValid.length < 25 || !vokalLolos(7, vokal) ||
                rack.huruf.join('') === rack.kataKunci ||
                rack.kataValid.indexOf(rack.kataKunci) < 0 ||
                emasBisa.length < 1 || !rack.skorMaks) {
                generatorOk = false;
                detail = 'rak ' + i + ' melanggar syarat';
                break;
            }
            racks.push(rack);
            recent.push(rack.kataKunci);
            if (recent.length > 100) recent.shift();
        }
        check('200 rak 7 huruf lolos syarat L3.1.4' + (detail ? ' (' + detail + ')' : ''), function () {
            return generatorOk && racks.length === 200 && racks.every(function (r) {
                return recent.length <= 100;
            });
        });

        var keywordCounts = racks.reduce(function (acc, r) {
            acc[r.kataKunci] = (acc[r.kataKunci] || 0) + 1;
            return acc;
        }, {});
        check('Tidak ada kata kunci berulang dalam 100 rak terakhir', function () {
            var tail = racks.slice(-100).map(function (r) { return r.kataKunci; });
            return new Set(tail).size === tail.length && Object.keys(keywordCounts).length > 50;
        });
        check('Sub-kata memakai tiap ubin paling banyak sekali', function () {
            return racks.slice(0, 20).every(function (r) {
                return r.kataValid.every(function (word) { return fits(word, r.huruf); });
            });
        });
        check('Kata terlewat diurutkan dari nilai tertinggi', function () {
            var r = racks[0];
            var miss = kataTerlewat(r, [r.kataKunci], 5);
            return miss.length === 5 && miss.every(function (item, idx) {
                return idx === 0 || miss[idx - 1].skor >= item.skor;
            });
        });
        check('Petunjuk mengungkap awal dan panjang, bukan kata penuh', function () {
            var r = racks[0];
            var h = pilihPetunjuk(r, [], { seed: 7 });
            return !!h && r.kataValid.indexOf(h.kata) >= 0 &&
                h.awal === h.kata.charAt(0) && h.panjang === h.kata.length &&
                h.panjang >= 4 && h.kata.indexOf('?') < 0;
        });
        check('Petunjuk memilih tanda awal + panjang yang tidak ambigu bila mungkin', function () {
            var r = racks[0];
            var h = pilihPetunjuk(r, [], { seed: 7 });
            var unikAda = r.kataValid.some(function (w) {
                return r.kataValid.filter(function (x) {
                    return x.charAt(0) === w.charAt(0) && x.length === w.length;
                }).length === 1;
            });
            var sama = r.kataValid.filter(function (w) {
                return w.charAt(0) === h.awal && w.length === h.panjang;
            }).length;
            return !unikAda || sama === 1;
        });
        check('Petunjuk deterministik dan tidak mengulang kata', function () {
            var r = racks[0];
            var a = pilihPetunjuk(r, [], { seed: 7 });
            var b = pilihPetunjuk(r, [], { seed: 7 });
            var c = pilihPetunjuk(r, [], { seed: 7, sudah: [a.kata] });
            return JSON.stringify(a) === JSON.stringify(b) && !!c && c.kata !== a.kata;
        });
        check('Petunjuk habis bila semua kata sudah ditemukan', function () {
            var r = racks[0];
            return pilihPetunjuk(r, r.kataValid, { seed: 7 }) === null;
        });

        console.log('');
        console.log('Ringkasan: ' + passed + ' lulus, ' + failed + ' gagal, ' + total + ' kasus.');
        return { passed: passed, failed: failed, total: total };
    }

    API.VALUES = VALUES;
    API.LENGTH_MULT = LENGTH_MULT;
    API.MIN_KATA = MIN_KATA;
    API.COMBO = COMBO;
    API.WORDS = WORDS;
    API.toNumber = toNumber;
    API.hashSeed = hashSeed;
    API.mulberry32 = mulberry32;
    API.wibDateKey = wibDateKey;
    API.dailySeed = dailySeed;
    API.normWord = normWord;
    API.toLetters = toLetters;
    API.counts = counts;
    API.fits = fits;
    API.nilaiHuruf = nilaiHuruf;
    API.scoreWord = scoreWord;
    API.finalizeWordScore = finalizeWordScore;
    API.comboMultiplier = comboMultiindex;
    API.shortWordFactor = shortWordFactor;
    API.subwordsOf = subwordsOf;
    API.checkWord = checkWord;
    API.jumlahVokal = jumlahVokal;
    API.kataValidEmas = kataValidEmas;
    API.rackScoreMaximum = rackScoreMaximum;
    API.vokalLolos = vokalLolos;
    API.generateRack = generateRack;
    API.goldSchedule = goldSchedule;
    API.starThresholds = starThresholds;
    API.rankStars = rankStars;
    API.levelConfig = levelConfig;
    API.unikList = unikList;
    API.verifyRaceWords = verifyRaceWords;
    API.kataTerlewat = kataTerlewat;
    API.pilihPetunjuk = pilihPetunjuk;
    API.runTests = runTests;

    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof window !== 'undefined') window.GH = GH;
})();
