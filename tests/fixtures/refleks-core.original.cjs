/* =====================================================================
   Game Hub — Duel Refleks: inti logika murni (tanpa DOM, tanpa jaringan).

   Semua hasil bergantung hanya pada input. RNG memakai mulberry32 dengan
   pencampur FNV-1a untuk benih teks, kunci harian memakai Asia/Jakarta,
   dan penyelesaian ronde tidak menyentuh elemen halaman sama sekali.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.refleksCore = {};

    var MIN_DELAY = 1500;
    var MAX_DELAY = 5000;
    var MIN_DELAY_GAP = 400;
    var NO_TAP_MS = 10000;

    var T3_INSTRUCTIONS = [
        'Ketuk hanya LINGKARAN HIJAU',
        'Ketuk hanya LINGKARAN MERAH',
        'Ketuk hanya KOTAK HIJAU',
        'Ketuk hanya KOTAK MERAH'
    ];

    /** Ubah nilai apa pun jadi angka; nilai rusak memakai pengganti. */
    function toNumber(value, fallback) {
        var n = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(n)) {
            return fallback;
        }
        return n;
    }

    /** Benih teks dicampur memakai FNV-1a 32-bit. */
    function hashSeed(value) {
        var str = String(value === null || value === undefined ? '' : value);
        var h = 2166136261;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }

    /**
     * Pembuat angka acak berbenih (mulberry32).
     * Mengembalikan fungsi next() -> [0,1) dengan pembantu int/range/pick/shuffle.
     */
    function mulberry32(seed) {
        var a = typeof seed === 'number' && isFinite(seed) ? (seed >>> 0) : hashSeed(seed);

        function next() {
            a = (a + 0x6D2B79F5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }

        next.int = function (n) {
            return Math.floor(next() * Math.max(0, n));
        };
        next.range = function (lo, hi) {
            return lo + next.int(hi - lo + 1);
        };
        next.pick = function (arr) {
            return arr[next.int(arr.length)];
        };
        next.shuffle = function (arr) {
            var copy = arr.slice();
            var i, j, tmp;
            for (i = copy.length - 1; i > 0; i--) {
                j = next.int(i + 1);
                tmp = copy[i];
                copy[i] = copy[j];
                copy[j] = tmp;
            }
            return copy;
        };
        return next;
    }

    /** Kunci tanggal YYYYMMDD menurut WIB (Asia/Jakarta), bukan zona lokal mesin. */
    function wibDateKey(date) {
        var d = date instanceof Date ? date : new Date(date);
        if (isNaN(d.getTime())) {
            return '';
        }

        var formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });

        var year = '';
        var month = '';
        var day = '';
        var i, parts, part;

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
                year = digits.slice(0, 4);
                month = digits.slice(4, 6);
                day = digits.slice(6, 8);
            }
        }

        if (!year || !month || !day) {
            return '';
        }
        return String(year).slice(-4) + ('0' + month).slice(-2) + ('0' + day).slice(-2);
    }

    /** Benih harian dari kunci WIB berupa 8 digit angka. */
    function dailySeed(dateKey) {
        var raw = dateKey === null || dateKey === undefined ? '' : String(dateKey);
        var digits = raw.replace(/[^0-9]/g, '');
        return hashSeed(digits.length === 8 ? digits : raw);
    }

    /** T1: jeda pasti 1500..5000 ms, selisih minimal 400 ms dari jeda sebelumnya. */
    function makeT1(rng, opts) {
        var last = opts && typeof opts.lastDelay === 'number' && isFinite(opts.lastDelay)
            ? opts.lastDelay : null;
        var delay = rng.range(MIN_DELAY, MAX_DELAY);
        var attempts = 0;

        if (last !== null) {
            while (Math.abs(delay - last) < MIN_DELAY_GAP && attempts < 24) {
                delay = rng.range(MIN_DELAY, MAX_DELAY);
                attempts++;
            }
            if (Math.abs(delay - last) < MIN_DELAY_GAP) {
                delay = last - MIN_DELAY_GAP >= MIN_DELAY ? last - MIN_DELAY_GAP : last + MIN_DELAY_GAP;
                if (delay < MIN_DELAY || delay > MAX_DELAY) {
                    delay = last > (MIN_DELAY + MAX_DELAY) / 2 ? MIN_DELAY : MAX_DELAY;
                }
            }
        }
        return { type: 'T1', delayMs: delay };
    }

    /** T2: target berada di kanvas 0..100 dengan diameter menyusut per ronde. */
    function makeT2(rng, round) {
        return {
            type: 'T2',
            x: rng.int(101),
            y: rng.int(101),
            diameter: Math.max(56, 96 - 8 * (round - 1))
        };
    }

    /** T3: instruksi bentuk + warna, dengan pengecoh campuran. */
    function makeT3(rng) {
        var instruction = T3_INSTRUCTIONS[rng.int(T3_INSTRUCTIONS.length)];
        var targetShape = instruction.indexOf('LINGKARAN') >= 0 ? 'lingkaran' : 'kotak';
        var targetColor = instruction.indexOf('HIJAU') >= 0 ? 'hijau' : 'merah';
        var count = 3 + rng.int(4);
        var stimuli = [];
        var foundCorrect = false;
        var foundDecoy = false;
        var i, shape, color, correct;

        for (i = 0; i < count; i++) {
            shape = rng() < 0.5 ? 'lingkaran' : 'kotak';
            color = rng() < 0.5 ? 'hijau' : 'merah';
            correct = shape === targetShape && color === targetColor;
            stimuli.push({ shape: shape, color: color, correct: correct });
            if (correct) { foundCorrect = true; } else { foundDecoy = true; }
        }
        if (!foundCorrect) {
            stimuli[0] = { shape: targetShape, color: targetColor, correct: true };
        }
        if (!foundDecoy) {
            stimuli[count - 1] = {
                shape: targetShape === 'lingkaran' ? 'kotak' : 'lingkaran',
                color: targetColor,
                correct: false
            };
        }
        return { type: 'T3', instruction: instruction, stimuli: stimuli };
    }

    /** T4: empat kotak; dua target hanya muncul mulai ronde 3. */
    function makeT4(rng, round) {
        return {
            type: 'T4',
            boxes: [0, 1, 2, 3],
            targetIndex: rng.int(4),
            color: rng() < 0.5 ? 'biru' : 'kuning',
            twoTargets: round >= 3
        };
    }

    /** Deskripsi tantangan deterministik untuk T1..T4. */
    function makeChallenge(type, round, seed, opts) {
        opts = opts || {};
        var r = Math.max(1, toNumber(round, 1));
        var rng = mulberry32(String(seed === null || seed === undefined ? '' : seed) + '|' + type + '|' + r);

        if (type === 'T1') { return makeT1(rng, opts); }
        if (type === 'T2') { return makeT2(rng, r); }
        if (type === 'T3') { return makeT3(rng); }
        if (type === 'T4') { return makeT4(rng, r); }
        return null;
    }

    /** Waktu efektif: penalti, bonus, false start, perisai, dan no-tap. */
    function effectiveTime(reactionMs, o) {
        o = o || {};
        if (o.noTap) {
            return NO_TAP_MS;
        }
        var ms = toNumber(reactionMs, 0);
        var penalty = toNumber(o.penalty, 0);
        var bonus = toNumber(o.precisionBonus, 0);
        var falseStart = !!o.falseStart;
        var shield = !!o.shield;
        var value = ms + penalty - bonus
            + (falseStart && !shield ? NO_TAP_MS : 0)
            + (falseStart && shield ? 200 : 0);
        return Math.max(0, value);
    }

    /** Skor satu percobaan; kombo dibatasi 1..5. */
    function scoreTrial(ms, combo) {
        var c = Math.round(toNumber(combo, 1));
        if (c < 1) { c = 1; }
        if (c > 5) { c = 5; }
        return Math.round(Math.max(0, 1000 - toNumber(ms, 0)) * c);
    }

    /** Simpangan baku populasi (ms), dibulatkan satu desimal. */
    function consistency(samples) {
        if (!samples || samples.length < 2) {
            return 0;
        }
        var n = samples.length;
        var i, mean = 0, sumSquares = 0, diff;
        for (i = 0; i < n; i++) {
            mean += toNumber(samples[i], 0);
        }
        mean /= n;
        for (i = 0; i < n; i++) {
            diff = toNumber(samples[i], 0) - mean;
            sumSquares += diff * diff;
        }
        return Math.round(Math.sqrt(sumSquares / n) * 10) / 10;
    }

    /** Median numerik dari sampel waktu reaksi. */
    function median(samples) {
        if (!samples || !samples.length) {
            return 0;
        }
        var arr = [];
        for (var i = 0; i < samples.length; i++) {
            arr.push(toNumber(samples[i], 0));
        }
        arr.sort(function (x, y) { return x - y; });
        var mid = Math.floor(arr.length / 2);
        return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
    }

    /** Handikap maksimal 60 ms, setengah selisih waktu pemain. */
    function handicap(avgSlower, avgFaster) {
        var gap = Math.abs(toNumber(avgSlower, 0) - toNumber(avgFaster, 0));
        return Math.round(Math.min(60, Math.max(0, gap / 2)));
    }

    /** Julukan berdasarkan rata-rata waktu reaksi. */
    function rankTitle(avgMs) {
        var ms = toNumber(avgMs, Infinity);
        if (ms <= 190) { return 'Kilat'; }
        if (ms <= 230) { return 'Elang'; }
        if (ms <= 280) { return 'Kucing'; }
        if (ms <= 350) { return 'Manusia'; }
        return 'Kura-kura';
    }

    /** Salin data pemain ke bentuk baku agar resolveRound tetap murni. */
    function normalizePlayer(p) {
        p = p || {};
        var ms = p.ms;
        return {
            ms: toNumber(ms, 0),
            hasMs: ms !== null && ms !== undefined && ms !== '' && isFinite(Number(ms)),
            falseStart: !!p.falseStart,
            missed: !!p.missed || !!p.noTap,
            disconnected: !!p.disconnected,
            penalty: toNumber(p.penalty, 0),
            precisionBonus: toNumber(p.precisionBonus, 0)
        };
    }

    /**
     * Selesaikan satu ronde. Tidak ada efek samping: tidak menyentuh DOM,
     * Firebase, maupun keadaan global selain hasil yang dikembalikan.
     */
    function resolveRound(a, b, cardA, cardB) {
        var pA = normalizePlayer(a);
        var pB = normalizePlayer(b);
        cardA = cardA || null;
        cardB = cardB || null;

        var shieldA = cardA === 'shield';
        var shieldB = cardB === 'shield';

        // Perisai menyelamatkan false start, tetapi pemain tetap harus bereaksi.
        var noTapA = pA.missed || (pA.falseStart && shieldA && !pA.hasMs);
        var noTapB = pB.missed || (pB.falseStart && shieldB && !pB.hasMs);

        var effectiveA = effectiveTime(pA.ms, {
            falseStart: pA.falseStart,
            shield: shieldA,
            penalty: pA.penalty,
            precisionBonus: pA.precisionBonus,
            noTap: noTapA
        });
        var effectiveB = effectiveTime(pB.ms, {
            falseStart: pB.falseStart,
            shield: shieldB,
            penalty: pB.penalty,
            precisionBonus: pB.precisionBonus,
            noTap: noTapB
        });

        var usedA = !!cardA;
        var usedB = !!cardB;

        // Pembatal hanya membatalkan Gandakan milik lawan; kartu lain hangus.
        var doubleA = cardA === 'double' && cardB !== 'cancel';
        var doubleB = cardB === 'double' && cardA !== 'cancel';
        var pointValue = doubleA || doubleB ? 2 : 1;

        function result(awardA, awardB, replay, reason) {
            return {
                awardA: awardA,
                awardB: awardB,
                replay: replay,
                reason: reason,
                effectiveA: effectiveA,
                effectiveB: effectiveB,
                usedA: usedA,
                usedB: usedB
            };
        }

        function replay(reason) {
            return result(0, 0, true, reason);
        }

        function award(side, reason) {
            var points = pointValue;
            return result(side === 'A' ? points : 0, side === 'B' ? points : 0, false, reason);
        }

        // 1. Putus koneksi: lawan menang WO; dua-duanya putus diulang.
        if (pA.disconnected && pB.disconnected) {
            return replay('Keduanya terputus, ronde diulang');
        }
        if (pA.disconnected) {
            return result(0, 1, false, 'A terputus, B menang WO');
        }
        if (pB.disconnected) {
            return result(1, 0, false, 'B terputus, A menang WO');
        }

        // 2. False start tanpa perisai kalah otomatis.
        var autoLossA = pA.falseStart && !shieldA;
        var autoLossB = pB.falseStart && !shieldB;
        if (autoLossA && autoLossB) {
            return replay('Keduanya false start, ronde diulang');
        }
        if (autoLossA) {
            return award('B', 'A false start, B menang');
        }
        if (autoLossB) {
            return award('A', 'B false start, A menang');
        }

        // 3 & 4. Pembatal sudah membatalkan Gandakan di atas; kartu tetap terpakai.
        // 5. Tidak menekan dalam batas waktu.
        if (noTapA && noTapB) {
            return replay('Keduanya tidak menekan, ronde diulang');
        }
        if (noTapA) {
            return award('B', 'A tidak menekan, B menang');
        }
        if (noTapB) {
            return award('A', 'B tidak menekan, A menang');
        }

        // 6. Selisih kurang dari 5 ms dianggap seri dan diulang sekali.
        if (Math.abs(effectiveA - effectiveB) < 5) {
            return replay('Seri, ronde diulang');
        }

        // 7. Waktu efektif terendah menang.
        return effectiveA < effectiveB
            ? award('A', 'A lebih cepat')
            : award('B', 'B lebih cepat');
    }

    /** Uji mandiri: satu baris LULUS/GAGAL per kasus. */
    function runTests() {
        var passed = 0;
        var failed = 0;
        var total = 0;

        function check(label, fn) {
            var ok = false;
            var detail = '';
            total++;
            try {
                var value = fn();
                if (value && typeof value === 'object') {
                    ok = !!value.ok;
                    detail = value.detail || '';
                } else {
                    ok = !!value;
                }
            } catch (err) {
                ok = false;
                detail = err && err.message ? err.message : String(err);
            }
            if (ok) { passed++; } else { failed++; }
            console.log((ok ? 'LULUS' : 'GAGAL') + ' — ' + label + (detail ? ' [' + detail + ']' : ''));
        }

        function player(ms, extra) {
            var p = { ms: ms };
            if (extra) {
                for (var key in extra) {
                    if (Object.prototype.hasOwnProperty.call(extra, key)) {
                        p[key] = extra[key];
                    }
                }
            }
            return p;
        }

        check('A 210 ms, B 245 ms — A menang 1 poin', function () {
            var r = resolveRound(player(210), player(245), null, null);
            return r.awardA === 1 && r.awardB === 0 && r.replay === false;
        });

        check('A 210 ms, B 213 ms — seri, ronde diulang sekali', function () {
            var r = resolveRound(player(210), player(213), null, null);
            return r.replay === true && r.awardA === 0 && r.awardB === 0;
        });

        check('A false start, B valid — B menang', function () {
            var r = resolveRound(player(0, { falseStart: true }), player(210), null, null);
            return r.awardB === 1 && r.awardA === 0 && r.replay === false;
        });

        check('Keduanya false start — ronde diulang tanpa dihitung', function () {
            var r = resolveRound(player(0, { falseStart: true }), player(0, { falseStart: true }), null, null);
            return r.replay === true && r.awardA === 0 && r.awardB === 0;
        });

        check('A false start + Perisai lalu 220 ms, B 300 ms — A efektif 420 ms, B menang', function () {
            var r = resolveRound(player(220, { falseStart: true }), player(300), 'shield', null);
            return r.effectiveA === 420 && r.awardB === 1 && r.awardA === 0 && r.replay === false;
        });

        check('T2: A 230 ms tepat di pusat (bonus 30 ms), B 215 ms — A efektif 200 ms, A menang', function () {
            var r = resolveRound(player(230, { precisionBonus: 30 }), player(215), null, null);
            return r.effectiveA === 200 && r.awardA === 1 && r.awardB === 0 && r.replay === false;
        });

        check('A memasang Gandakan dan kalah — B mendapat 2 poin', function () {
            var r = resolveRound(player(245), player(210), 'double', null);
            return r.awardB === 2 && r.awardA === 0 && r.replay === false && r.usedA === true;
        });

        check('A Gandakan, B Pembatal — Gandakan batal, 1 poin, dua kartu terpakai', function () {
            var r = resolveRound(player(210), player(245), 'double', 'cancel');
            return r.awardA === 1 && r.awardB === 0 && r.replay === false
                && r.usedA === true && r.usedB === true;
        });

        check('B Pembatal, A tanpa kartu — kartu B hangus', function () {
            var r = resolveRound(player(210), player(245), null, 'cancel');
            return r.awardA === 1 && r.awardB === 0
                && r.usedA === false && r.usedB === true;
        });

        check('A tidak menekan dalam 3 detik, B valid — B menang', function () {
            var r = resolveRound(player(0, { missed: true }), player(210), null, null);
            return r.awardB === 1 && r.awardA === 0 && r.replay === false && r.effectiveA === 10000;
        });

        check('Keduanya tidak menekan dalam 3 detik — ronde diulang', function () {
            var r = resolveRound(player(0, { missed: true }), player(0, { missed: true }), null, null);
            return r.replay === true && r.awardA === 0 && r.awardB === 0;
        });

        check('A terputus saat ronde berjalan — B menang WO', function () {
            var r = resolveRound(player(0, { disconnected: true }), player(210), null, null);
            return r.awardB === 1 && r.awardA === 0 && r.replay === false;
        });

        check('makeChallenge deterministik untuk benih yang sama', function () {
            var types = ['T1', 'T2', 'T3', 'T4'];
            var rounds = [1, 2, 3, 7];
            var i, j, first, second;
            for (i = 0; i < types.length; i++) {
                for (j = 0; j < rounds.length; j++) {
                    first = makeChallenge(types[i], rounds[j], 'benih-hari');
                    second = makeChallenge(types[i], rounds[j], 'benih-hari');
                    if (JSON.stringify(first) !== JSON.stringify(second)) {
                        return false;
                    }
                }
            }
            return true;
        });

        check('T2: diameter menyusut sampai batas minimum 56', function () {
            var r, d;
            if (makeChallenge('T2', 20, 'x').diameter !== 56) {
                return false;
            }
            for (r = 1; r <= 30; r++) {
                d = makeChallenge('T2', r, 'x').diameter;
                if (d < 56 || d > 96) {
                    return false;
                }
            }
            return true;
        });

        check('T3: jumlah stimulus 3..6 dengan benar dan pengecoh', function () {
            var seeds = ['a', 'b', 'c', 'd', 'e'];
            var i, r, c, count, correct, decoy;
            for (i = 0; i < seeds.length; i++) {
                for (r = 1; r <= 4; r++) {
                    c = makeChallenge('T3', r, seeds[i]);
                    count = c.stimuli.length;
                    correct = 0;
                    decoy = 0;
                    if (count < 3 || count > 6 || !c.instruction) {
                        return false;
                    }
                    for (var k = 0; k < count; k++) {
                        if (c.stimuli[k].correct) { correct++; } else { decoy++; }
                    }
                    if (correct < 1 || decoy < 1) {
                        return false;
                    }
                }
            }
            return true;
        });

        check('T4: dua target hanya mulai ronde 3', function () {
            return makeChallenge('T4', 1, 'x').twoTargets === false
                && makeChallenge('T4', 2, 'x').twoTargets === false
                && makeChallenge('T4', 3, 'x').twoTargets === true
                && makeChallenge('T4', 6, 'x').twoTargets === true;
        });

        check('wibDateKey(2026-11-29T17:30:00Z) = 20261130', function () {
            return wibDateKey(new Date('2026-11-29T17:30:00Z')) === '20261130';
        });

        check('handicap(300, 200) = 50', function () {
            return handicap(300, 200) === 50;
        });

        check('consistency([200, 200, 200]) = 0', function () {
            return consistency([200, 200, 200]) === 0;
        });

        check('rankTitle(190) = Kilat dan rankTitle(351) = Kura-kura', function () {
            return rankTitle(190) === 'Kilat' && rankTitle(351) === 'Kura-kura';
        });

        return { passed: passed, failed: failed, total: total };
    }

    API.mulberry32 = mulberry32;
    API.wibDateKey = wibDateKey;
    API.dailySeed = dailySeed;
    API.makeChallenge = makeChallenge;
    API.effectiveTime = effectiveTime;
    API.scoreTrial = scoreTrial;
    API.consistency = consistency;
    API.median = median;
    API.handicap = handicap;
    API.rankTitle = rankTitle;
    API.resolveRound = resolveRound;
    API.runTests = runTests;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = API;
    }
    if (typeof window !== 'undefined') {
        window.GH = GH;
    }
})();
