/* =====================================================================
   Game Hub — Tebak Kata Angkasa: inti logika murni (tanpa DOM/jaringan).
   Semua keluaran bergantung hanya pada input. Penilaian huruf ganda
   memakai dua tahap: semua Orbit Tepat ditandai dulu, baru sisa huruf
   dihitung untuk Orbit Lain.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.kataCore = {};

    var STATUS = { H: 'H', K: 'K', A: 'A' };
    var MODIFIERS = ['Sinyal Lemah', 'Gravitasi Nol', 'Waktu Kritis', 'Kata Kembar', 'Sektor Tenang'];
    var PILOT_RANKS = [
        { xp: 7000, name: 'Laksamana Angkasa' },
        { xp: 3500, name: 'Komandan' },
        { xp: 1500, name: 'Kapten' },
        { xp: 500, name: 'Letnan' },
        { xp: 0, name: 'Kadet' }
    ];

    /** Nilai apa pun → angka; nilai rusak memakai pengganti. */
    function toNumber(value, fallback) {
        var n = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(n)) {
            return fallback;
        }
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
        next.pick = function (arr) { return arr.length ? arr[next.int(arr.length)] : null; };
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
        var d = date instanceof Date ? date : new Date(date);
        if (isNaN(d.getTime())) return '';
        var formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
        });
        var year = '', month = '', day = '', i, parts, part;
        if (typeof formatter.formatToParts === 'function') {
            parts = formatter.formatToParts(d);
            for (i = 0; i < parts.length; i++) {
                part = parts[i];
                if (part.type === 'year') { year = part.value; }
                else if (part.type === 'month') { month = part.value; }
                else if (part.type === 'day') { day = part.value; }
            }
        }
        if (!year || !month || !day) {
            var digits = formatter.format(d).replace(/[^0-9]/g, '');
            if (digits.length >= 8) {
                year = digits.slice(0, 4); month = digits.slice(4, 6); day = digits.slice(6, 8);
            }
        }
        if (!year || !month || !day) return '';
        return String(year).slice(-4) + ('0' + month).slice(-2) + ('0' + day).slice(-2);
    }

    /** Benih harian 8 digit angka. */
    function dailySeed(dateKey) {
        var raw = dateKey === null || dateKey === undefined ? '' : String(dateKey);
        var digits = raw.replace(/[^0-9]/g, '');
        return hashSeed(digits.length === 8 ? digits : raw);
    }

    function word(value) { return String(value === null || value === undefined ? '' : value).toLowerCase().trim(); }

    function duplicateCount(value) {
        var seen = {}, dup = 0, i, ch;
        for (i = 0; i < value.length; i++) {
            ch = value.charAt(i);
            if (seen[ch]) { dup++; } else { seen[ch] = 1; }
        }
        return dup;
    }

    /** Jumlah percobaan sesuai panjang kata. */
    function maxTries(length) {
        if (Number(length) === 4) return 5;
        if (Number(length) === 6) return 7;
        return 6;
    }

    /**
     * Nilai tiap huruf tebakan.
     * H = Orbit Tepat, K = Orbit Lain, A = Kosong.
     */
    function gradeGuess(secret, guess) {
        var s = word(secret);
        var g = word(guess);
        var n = s.length;
        var out = [];
        var remaining = {};
        var i, ch;

        if (!n || g.length !== n) return out;

        for (i = 0; i < n; i++) { out.push(STATUS.A); }

        // Tahap 1: semua posisi tepat ditandai lebih dulu.
        for (i = 0; i < n; i++) {
            if (g.charAt(i) === s.charAt(i)) {
                out[i] = STATUS.H;
            } else {
                ch = s.charAt(i);
                remaining[ch] = (remaining[ch] || 0) + 1;
            }
        }

        // Tahap 2: sisa huruf rahasia dipakai untuk Orbit Lain, kiri ke kanan.
        for (i = 0; i < n; i++) {
            if (out[i] === STATUS.H) continue;
            ch = g.charAt(i);
            if (remaining[ch] > 0) {
                out[i] = STATUS.K;
                remaining[ch] -= 1;
            }
        }
        return out;
    }

    /** Status terbaik tiap huruf: H > K > A. */
    function mergeKeyStates(rows) {
        var rank = { A: 0, K: 1, H: 2 };
        var keys = {};
        var i, j, g, st, gabet;
        var rowsArr = Array.isArray(rows) ? rows : [];
        for (i = 0; i < rowsArr.length; i++) {
            g = word(rowsArr[i] && rowsArr[i].kata);
            st = rowsArr[i] && rowsArr[i].status;
            for (j = 0; j < g.length; j++) {
                gabet = g.charAt(j);
                if (!keys[gabet] || rank[st[j]] > rank[keys[gabet]]) keys[gabet] = st[j];
            }
        }
        return keys;
    }

    /**
     * Mode Sulit: petunjuk H wajib di posisi sama, petunjuk H/K wajib
     * dipakai minimal sebanyak kemunculan terbaik pada satu tebakan.
     */
    function hardModeValid(guesses, guess) {
        var g = word(guess);
        var rows = Array.isArray(guesses) ? guesses : [];
        var fixed = {};
        var needed = {};
        var i, j, st, ch, rowWord, count;

        for (i = 0; i < rows.length; i++) {
            rowWord = word(rows[i] && rows[i].kata);
            st = rows[i] && rows[i].status;
            if (!rowWord || !st || st.length !== rowWord.length) continue;
            var local = {};
            for (j = 0; j < rowWord.length; j++) {
                if (st[j] === 'H') {
                    if (fixed[j] && fixed[j] !== rowWord.charAt(j)) return false;
                    fixed[j] = rowWord.charAt(j);
                }
                if (st[j] === 'H' || st[j] === 'K') {
                    ch = rowWord.charAt(j);
                    local[ch] = (local[ch] || 0) + 1;
                }
            }
            for (ch in local) {
                if (Object.prototype.hasOwnProperty.call(local, ch)) {
                    needed[ch] = Math.max(needed[ch] || 0, local[ch]);
                }
            }
        }
        for (j in fixed) {
            if (Object.prototype.hasOwnProperty.call(fixed, j) && g.charAt(Number(j)) !== fixed[j]) return false;
        }
        for (ch in needed) {
            if (!Object.prototype.hasOwnProperty.call(needed, ch)) continue;
            count = 0;
            for (j = 0; j < g.length; j++) { if (g.charAt(j) === ch) count++; }
            if (count < needed[ch]) return false;
        }
        return true;
    }

    /** Tebakan harus ada di daftar valid untuk panjangnya. */
    function isValidGuess(guess, length, words) {
        var g = word(guess);
        var list = words && words.valid && words.valid[length];
        if (!g || g.length !== Number(length) || !Array.isArray(list)) return false;
        return list.indexOf(g) >= 0;
    }

    /** Pilih kata secara deterministik dari daftar jawaban. */
    function pickWord(opts) {
        opts = opts || {};
        var length = Number(opts.length) || 5;
        var words = opts.words || {};
        var list = (words.jawaban && words.jawaban[length]) || [];
        var avoid = (opts.avoid || []).map(word);
        var rng = mulberry32(String(opts.seed === undefined || opts.seed === null ? '' : opts.seed) + '|' + (opts.salt || ''));
        var pool = [], i, item;

        for (i = 0; i < list.length; i++) {
            item = word(list[i]);
            if (item.length !== length || avoid.indexOf(item) >= 0) continue;
            if (opts.requireDuplicate && duplicateCount(item) === 0) continue;
            pool.push(item);
        }
        if (!pool.length && !opts.requireDuplicate) {
            for (i = 0; i < list.length; i++) {
                item = word(list[i]);
                if (item.length === length && avoid.indexOf(item) < 0) pool.push(item);
            }
        }
        return pool.length ? pool[rng.int(pool.length)] : null;
    }

    function gcd(a, b) {
        while (b) { var t = b; b = a % b; a = t; }
        return a;
    }

    function dayNumber(dateKey) {
        var key = String(dateKey || '');
        if (!/^\d{8}$/.test(key)) return 0;
        var y = Number(key.slice(0, 4));
        var m = Number(key.slice(4, 6)) - 1;
        var d = Number(key.slice(6, 8));
        return Math.floor(Date.UTC(y, m, d) / 86400000);
    }

    /**
     * Kata harian deterministik lintas perangkat. Langkah koprimorial terhadap
     * panjang daftar membuat kata tidak berulang selama jumlah hari tersebut.
     */
    function pickDailyWord(dateKey, words, length) {
        var list = (words && words.jawaban && words.jawaban[length]) || [];
        if (!list.length) return null;
        var step = 37;
        while (gcd(step, list.length) !== 1 && step < list.length) { step++; }
        var index = ((dayNumber(dateKey) * step) % list.length + list.length) % list.length;
        return word(list[index]);
    }

    /** Susun lima sektor Ekspedisi: satu modifier unik per sektor. */
    function makeExpedition(seed, words, opts) {
        opts = opts || {};
        var rng = mulberry32(String(seed === undefined || seed === null ? '' : seed) + '|ekspedisi');
        var modifiers = rng.shuffle(MODIFIERS);
        var lengths = [4, 5, 5, 6, 5];
        var used = [];
        var sectors = [];
        var i, modifier, length, item;

        for (i = 0; i < 5; i++) {
            modifier = modifiers[i];
            length = lengths[i];
            item = pickWord({
                length: length, seed: seed, salt: 'sektor' + i,
                words: words, avoid: used, requireDuplicate: modifier === 'Kata Kembar'
            });
            if (!item) {
                item = pickWord({ length: length, seed: seed, salt: 'cadangan' + i, words: words, avoid: used });
            }
            if (item) used.push(item);
            sectors.push({
                sektor: i + 1,
                panjang: length,
                kata: item,
                modifier: modifier,
                maxTries: maxTries(length),
                batasMs: modifier === 'Waktu Kritis' ? 120000 : 0
            });
        }
        return sectors;
    }

    /** Skor satu sektor. Sektor gagal tetap 0 (Integritas yang berkurang). */
    function scoreSector(o) {
        o = o || {};
        if (o.gagal) return 0;
        var sisa = Math.max(0, toNumber(o.sisa, 0));
        var modul = Math.max(0, toNumber(o.modul, 0));
        var nilai = 100 + 25 * sisa - 10 * modul;
        if (o.waktuKritis) nilai += Math.floor(Math.max(0, toNumber(o.sisaMs, 0)) / 1000) / 2;
        return Math.max(0, Math.round(nilai));
    }

    /** Bonus rantai sektor ke-3, ke-4, dan ke-5 yang beruntun. */
    function chainBonus(sektor, rantai) {
        var s = Math.floor(toNumber(sektor, 0));
        var r = Math.floor(toNumber(rantai, 0));
        if (r < 3 || s < 3) return 0;
        if (s === 3) return 0.10;
        if (s === 4) return 0.20;
        if (s === 5) return 0.30;
        return 0;
    }

    function normStatus(value) {
        if (Array.isArray(value)) return value.join('');
        return String(value || '').toUpperCase().replace(/[^HKA]/g, '');
    }

    /**
     * Tinjauan Informasi: jumlah kandidat yang masih mungkin sebelum dan
     * sesudah tiap tebakan, dihitung hanya terhadap daftar jawaban.
     */
    function reviewCandidates(guesses, answers) {
        var pool = [];
        var rows = [];
        var list = Array.isArray(answers) ? answers : [];
        var i, j, before, after, g, st;

        for (i = 0; i < list.length; i++) {
            var candidate = word(list[i]);
            if (candidate && pool.indexOf(candidate) < 0) pool.push(candidate);
        }
        for (i = 0; i < (guesses || []).length; i++) {
            g = word(guesses[i] && guesses[i].kata);
            st = normStatus(guesses[i] && guesses[i].status);
            if (!g || st.length !== g.length) continue;
            before = pool.length;
            pool = pool.filter(function (candidate) {
                return gradeGuess(candidate, g).join('') === st;
            });
            after = pool.length;
            rows.push({ kata: g, sebelum: before, sesudah: after, efisiensi: efficiencyLabel(before, after) });
        }
        return { langkah: rows, sisa: pool.length, kandidat: pool.slice() };
    }

    /** Tajam ≥70%, Boros <30%, selain itu Cukup. */
    function efficiencyLabel(before, after) {
        var b = Math.max(0, toNumber(before, 0));
        var a = Math.max(0, toNumber(after, 0));
        if (!b) return 'Cukup';
        var reduction = (b - a) / b;
        if (reduction >= 0.7) return 'Tajam';
        if (reduction < 0.3) return 'Boros';
        return 'Cukup';
    }

    /** Bintang Co-op dari total percobaan untuk 3 kata (maksimal 21). */
    function rankStars(totalTries, wordCount) {
        var tries = Math.max(0, toNumber(totalTries, 0));
        var count = Math.max(1, toNumber(wordCount, 3));
        var perWord = tries / count;
        if (perWord <= 4) return 3;
        if (perWord <= 5.5) return 2;
        return 1;
    }

    /** Pangkat Pilot dari total XP. */
    function rankPilot(xp) {
        var value = Math.max(0, toNumber(xp, 0));
        for (var i = 0; i < PILOT_RANKS.length; i++) {
            if (value >= PILOT_RANKS[i].xp) return PILOT_RANKS[i].name;
        }
        return 'Kadet';
    }

    /** Skor ronde Balapan Sandi. */
    function scoreRound(sisa, detik) {
        var s = Math.max(0, toNumber(sisa, 0));
        var speed = Math.max(0, 60 - Math.floor(toNumber(detik, 0)) / 4);
        return Math.round(100 + 20 * s + speed);
    }

    /** Uji mandiri: satu baris LULUS/GAGAL per kasus. */
    function runTests() {
        var passed = 0, failed = 0, total = 0;

        function check(label, fn) {
            var ok = false, detail = '';
            total++;
            try {
                var value = fn();
                if (value && typeof value === 'object' && !Array.isArray(value)) {
                    ok = !!value.ok; detail = value.detail || '';
                } else { ok = !!value; }
            } catch (err) {
                ok = false; detail = err && err.message ? err.message : String(err);
            }
            if (ok) passed++; else failed++;
            console.log((ok ? 'LULUS' : 'GAGAL') + ' — ' + label + (detail ? ' [' + detail + ']' : ''));
        }

        function grade(rahasia, tebakan) {
            return gradeGuess(rahasia, tebakan).join('');
        }

        // T1: uji data kata. Data dibaca hanya oleh runner Node; runtime browser
        // tetap memuat words.js secara malas lewat GH.loader.
        var data = null;
        if (typeof require === 'function') {
            try { data = require('./words.js'); } catch (err) { data = null; }
        }
        var target = { 4: 250, 5: 700, 6: 250 };
        var larangan = {
            yang: 1, dan: 1, atau: 1, dengan: 1, untuk: 1, pada: 1, dalam: 1,
            oleh: 1, tetapi: 1, karena: 1, lebih: 1, sangat: 1, sudah: 1,
            belum: 1, masih: 1, akan: 1, telah: 1, anda: 1, mereka: 1,
            juga: 1, saja: 1, mana: 1, maka: 1, tadi: 1, sini: 1, sana: 1,
            para: 1, kali: 1, dulu: 1, lalu: 1, esok: 1, lusa: 1, saya: 1,
            kita: 1, kami: 1, kamu: 1, dia: 1, ini: 1, itu: 1, jika: 1,
            kepada: 1, daripada: 1
        };
        var kasar = {
            anjing: 1, bangsat: 1, bego: 1, bodoh: 1, brengsek: 1,
            goblok: 1, kampret: 1, keparat: 1, monyet: 1, tolol: 1,
            tai: 1, sic: 1, mouse: 1
        };

        check('T1 jumlah jawaban minimal 250/700/250', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                return Array.isArray(data.jawaban[n]) && data.jawaban[n].length >= target[n];
            });
        });
        check('T1 jumlah tebakan valid dari kamus Susun', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                return Array.isArray(data.valid[n]) && data.valid[n].length >= 3480;
            });
        });
        check('T1 semua jawaban ada di daftar valid', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                var set = {}, i;
                (data.valid[n] || []).forEach(function (w) { set[w] = true; });
                for (i = 0; i < (data.jawaban[n] || []).length; i++) {
                    if (!set[data.jawaban[n][i]]) return false;
                }
                return true;
            });
        });
        check('T1 tidak ada kata tugas/ganti di jawaban', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                return (data.jawaban[n] || []).every(function (w) { return !larangan[w]; });
            });
        });
        check('T1 tidak ada kata kasar atau "mouse" di jawaban', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                return (data.jawaban[n] || []).every(function (w) { return !kasar[w]; });
            });
        });
        check('T1 tidak ada duplikat di jawaban maupun valid', function () {
            if (!data) return false;
            return [4, 5, 6].every(function (n) {
                var seen = {}, kind, i, list;
                for (kind in data) {
                    if (!Object.prototype.hasOwnProperty.call(data, kind)) continue;
                    list = data[kind][n] || [];
                    seen = {};
                    for (i = 0; i < list.length; i++) {
                        if (seen[list[i]]) return false;
                        seen[list[i]] = true;
                    }
                }
                return true;
            });
        });
        check('T1 pickDailyWord 5 huruf tidak mengulang 365 hari', function () {
            if (!data) return false;
            var seen = {}, used = {}, i, d, key, item;
            for (i = 0; i < 365; i++) {
                d = new Date(Date.UTC(2026, 0, 1 + i));
                key = String(d.getUTCFullYear()) +
                    ('0' + (d.getUTCMonth() + 1)).slice(-2) +
                    ('0' + d.getUTCDate()).slice(-2);
                item = pickDailyWord(key, data, 5);
                if (!item || seen[item]) return false;
                seen[item] = true;
                used[i] = item;
            }
            return Object.keys(seen).length === 365;
        });

        // Tabel L1.3 wajib.
        check('L1.3 BALAP / PAPAN = K H A H A', function () {
            return grade('BALAP', 'PAPAN') === 'KHAHA';
        });
        check('L1.3 KAKAK / AKSAK = K K A H H', function () {
            return grade('KAKAK', 'AKSAK') === 'KKAHH';
        });
        check('L1.3 RAKIT / ARARA = K K A A A', function () {
            return grade('RAKIT', 'ARARA') === 'KKAAA';
        });

        // 17 kasus huruf ganda tambahan (termasuk tiga huruf sama).
        var cases = [
            ['AAAAA', 'AAAAA', 'HHHHH'],
            ['AAAAA', 'AAAAB', 'HHHHA'],
            ['AAAAB', 'AAAAA', 'HHHHA'],
            ['BANANA', 'ANANAS', 'KKKKKA'],
            ['KAKAK', 'KAKAK', 'HHHHH'],
            ['KAKAK', 'AKKAK', 'KKHHH'],
            ['TIGA', 'GITA', 'KHKH'],
            ['TIGA', 'TIGA', 'HHHH'],
            ['TIGA', 'PATI', 'AKKK'],
            ['RUMAH', 'HAMAR', 'KAHHK'],
            ['LARAS', 'SARAL', 'KHHHK'],
            ['KILAT', 'LATIH', 'KKKKA'],
            ['BULAN', 'BALON', 'HKHAH'],
            ['PILIH', 'HIPPI', 'KHKAK'],
            ['TIGA', 'MATA', 'AAKH'],
            ['KAKAK', 'AAAKK', 'KHAKH'],
            ['NASIB', 'SINBI', 'KKKKA']
        ];
        cases.forEach(function (item) {
            check('ganda ' + item[0] + ' / ' + item[1] + ' = ' + item[2], function () {
                return grade(item[0], item[1]) === item[2];
            });
        });

        check('gradeGuess menolak panjang berbeda', function () {
            return gradeGuess('KATA', 'KAT').length === 0;
        });
        check('maxTries 4/5/6 = 5/6/7', function () {
            return maxTries(4) === 5 && maxTries(5) === 6 && maxTries(6) === 7;
        });
        check('hardModeValid memaksa H tetap di posisi', function () {
            var rows = [{ kata: 'kaka', status: ['K', 'H', 'A', 'A'] }];
            return hardModeValid(rows, 'saka') === true && hardModeValid(rows, 'kuda') === false;
        });
        check('hardModeValid memaksa huruf K/K_used', function () {
            var rows = [{ kata: 'tiga', status: ['K', 'K', 'A', 'A'] }];
            return hardModeValid(rows, 'gita') === true && hardModeValid(rows, 'madu') === false;
        });
        check('mergeKeyStates memakai status terbaik', function () {
            var keys = mergeKeyStates([
                { kata: 'kaka', status: ['K', 'A', 'K', 'A'] },
                { kata: 'tiga', status: ['H', 'A', 'A', 'K'] }
            ]);
            return keys.k === 'K' && keys.a === 'K' && keys.t === 'H' && keys.g === 'A' && keys.i === 'A';
        });
        check('mulberry32 deterministik untuk benih sama', function () {
            var a = mulberry32('benih'), b = mulberry32('benih');
            for (var i = 0; i < 20; i++) { if (a() !== b()) return false; }
            return true;
        });
        check('wibDateKey(2026-11-29T17:30:00Z) = 20261130', function () {
            return wibDateKey(new Date('2026-11-29T17:30:00Z')) === '20261130';
        });
        check('pickDailyWord sama untuk dua perangkat', function () {
            var words = { jawaban: { 5: ['BALAP', 'RAKIT', 'RUMAH', 'PILIH', 'BULAN', 'LARAS', 'KILAT', 'TIGA'] } };
            var a = pickDailyWord('20261130', words, 5);
            var b = pickDailyWord('20261130', words, 5);
            return a === b && !!a;
        });
        check('pickDailyWord berbeda pada hari berurutan', function () {
            var words = { jawaban: { 5: ['BALAP', 'RAKIT', 'RUMAH', 'PILIH', 'BULAN', 'LARAS', 'KILAT', 'TIGA'] } };
            return pickDailyWord('20261129', words, 5) !== pickDailyWord('20261130', words, 5);
        });
        check('makeExpedisi: 5 sektor, modifier unik, kata unik', function () {
            var words = {
                jawaban: {
                    4: ['TIGA', 'KATA', 'BULAN'.slice(0, 4), 'RAPI', 'MATA', 'KAKI'],
                    5: ['BALAP', 'RAKIT', 'RUMAH', 'PILIH', 'BULAN', 'LARAS', 'KILAT', 'NASIB'],
                    6: ['BANANA', 'KAKAKA', 'LARAS1']
                }
            };
            var sectors = makeExpedition('benih', words);
            var mods = {}, kata = {}, i;
            if (sectors.length !== 5) return false;
            for (i = 0; i < sectors.length; i++) {
                if (mods[sectors[i].modifier] || kata[sectors[i].kata]) return false;
                mods[sectors[i].modifier] = 1; kata[sectors[i].kata] = 1;
            }
            return true;
        });
        check('scoreSector mengikuti rumus', function () {
            return scoreSector({ sisa: 3, modul: 1 }) === 165
                && scoreSector({ sisa: 2, modul: 0, waktuKritis: true, sisaMs: 40000 }) === 170
                && scoreSector({ gagal: true, sisa: 4 }) === 0;
        });
        check('chainBonus sektor 3/4/5 = 10%/20%/30%', function () {
            return chainBonus(3, 3) === 0.1 && chainBonus(4, 4) === 0.2
                && chainBonus(5, 5) === 0.3 && chainBonus(3, 2) === 0;
        });
        check('reviewCandidates menyaring kandidat', function () {
            var res = reviewCandidates(
                [{ kata: 'tiga', status: 'HHHH' }],
                ['tiga', 'mata', 'bulan', 'pagi', 'tiga']
            );
            return res.langkah[0].sebelum === 4 && res.langkah[0].sesudah === 1
                && res.langkah[0].efisiensi === 'Tajam';
        });
        check('efficiencyLabel Tajam/Cukup/Boros', function () {
            return efficiencyLabel(10, 2) === 'Tajam'
                && efficiencyLabel(10, 6) === 'Cukup'
                && efficiencyLabel(10, 9) === 'Boros';
        });
        check('rankStars dan rankPilot', function () {
            return rankStars(12, 3) === 3 && rankStars(16, 3) === 2 && rankStars(21, 3) === 1
                && rankPilot(0) === 'Kadet' && rankPilot(8000) === 'Laksamana Angkasa';
        });
        check('scoreRound memberi bonus kecepatan', function () {
            return scoreRound(3, 40) === 210 && scoreRound(3, 240) === 160;
        });

        return { passed: passed, failed: failed, total: total };
    }

    API.STATUS = STATUS;
    API.MODIFIERS = MODIFIERS;
    API.toNumber = toNumber;
    API.hashSeed = hashSeed;
    API.mulberry32 = mulberry32;
    API.wibDateKey = wibDateKey;
    API.dailySeed = dailySeed;
    API.word = word;
    API.duplicateCount = duplicateCount;
    API.maxTries = maxTries;
    API.gradeGuess = gradeGuess;
    API.mergeKeyStates = mergeKeyStates;
    API.isValidGuess = isValidGuess;
    API.hardModeValid = hardModeValid;
    API.pickWord = pickWord;
    API.pickDailyWord = pickDailyWord;
    API.makeExpedition = makeExpedition;
    API.scoreSector = scoreSector;
    API.chainBonus = chainBonus;
    API.normStatus = normStatus;
    API.reviewCandidates = reviewCandidates;
    API.efficiencyLabel = efficiencyLabel;
    API.rankStars = rankStars;
    API.rankPilot = rankPilot;
    API.scoreRound = scoreRound;
    API.runTests = runTests;

    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof window !== 'undefined') window.GH = GH;
})();
