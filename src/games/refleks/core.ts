// @ts-nocheck -- port verbatim dari inti deterministik sumber; kebenaran dijamin tes paritas (bukan tipe).
/* Inti deterministik Duel Refleks. Port TypeScript dari refleks-core.js sumber; perilaku dipertahankan persis.
   Kesetaraan dengan berkas asli diuji di tests/refleks-core.parity.test.ts. */
/* eslint-disable */
let MIN_DELAY = 1500;
    let MAX_DELAY = 5000;
    let MIN_DELAY_GAP = 400;
    let NO_TAP_MS = 10000;

    let T3_INSTRUCTIONS = [
        'Ketuk hanya LINGKARAN HIJAU',
        'Ketuk hanya LINGKARAN MERAH',
        'Ketuk hanya KOTAK HIJAU',
        'Ketuk hanya KOTAK MERAH'
    ];

    /** Ubah nilai apa pun jadi angka; nilai rusak memakai pengganti. */
    function toNumber(value, fallback) {
        let n = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(n)) {
            return fallback;
        }
        return n;
    }

    /** Benih teks dicampur memakai FNV-1a 32-bit. */
    function hashSeed(value) {
        let str = String(value === null || value === undefined ? '' : value);
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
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
        let a = typeof seed === 'number' && isFinite(seed) ? (seed >>> 0) : hashSeed(seed);

        function next() {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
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
            let copy = arr.slice();
            let i, j, tmp;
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
        let d = date instanceof Date ? date : new Date(date);
        if (isNaN(d.getTime())) {
            return '';
        }

        let formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });

        let year = '';
        let month = '';
        let day = '';
        let i, parts, part;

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
            let digits = formatter.format(d).replace(/[^0-9]/g, '');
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
        let raw = dateKey === null || dateKey === undefined ? '' : String(dateKey);
        let digits = raw.replace(/[^0-9]/g, '');
        return hashSeed(digits.length === 8 ? digits : raw);
    }

    /** T1: jeda pasti 1500..5000 ms, selisih minimal 400 ms dari jeda sebelumnya. */
    function makeT1(rng, opts) {
        let last = opts && typeof opts.lastDelay === 'number' && isFinite(opts.lastDelay)
            ? opts.lastDelay : null;
        let delay = rng.range(MIN_DELAY, MAX_DELAY);
        let attempts = 0;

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
        let instruction = T3_INSTRUCTIONS[rng.int(T3_INSTRUCTIONS.length)];
        let targetShape = instruction.indexOf('LINGKARAN') >= 0 ? 'lingkaran' : 'kotak';
        let targetColor = instruction.indexOf('HIJAU') >= 0 ? 'hijau' : 'merah';
        let count = 3 + rng.int(4);
        let stimuli = [];
        let foundCorrect = false;
        let foundDecoy = false;
        let i, shape, color, correct;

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
        let r = Math.max(1, toNumber(round, 1));
        let rng = mulberry32(String(seed === null || seed === undefined ? '' : seed) + '|' + type + '|' + r);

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
        let ms = toNumber(reactionMs, 0);
        let penalty = toNumber(o.penalty, 0);
        let bonus = toNumber(o.precisionBonus, 0);
        let falseStart = !!o.falseStart;
        let shield = !!o.shield;
        let value = ms + penalty - bonus
            + (falseStart && !shield ? NO_TAP_MS : 0)
            + (falseStart && shield ? 200 : 0);
        return Math.max(0, value);
    }

    /** Skor satu percobaan; kombo dibatasi 1..5. */
    function scoreTrial(ms, combo) {
        let c = Math.round(toNumber(combo, 1));
        if (c < 1) { c = 1; }
        if (c > 5) { c = 5; }
        return Math.round(Math.max(0, 1000 - toNumber(ms, 0)) * c);
    }

    /** Simpangan baku populasi (ms), dibulatkan satu desimal. */
    function consistency(samples) {
        if (!samples || samples.length < 2) {
            return 0;
        }
        let n = samples.length;
        let i, mean = 0, sumSquares = 0, diff;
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
        let arr = [];
        for (let i = 0; i < samples.length; i++) {
            arr.push(toNumber(samples[i], 0));
        }
        arr.sort(function (x, y) { return x - y; });
        let mid = Math.floor(arr.length / 2);
        return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
    }

    /** Handikap maksimal 60 ms, setengah selisih waktu pemain. */
    function handicap(avgSlower, avgFaster) {
        let gap = Math.abs(toNumber(avgSlower, 0) - toNumber(avgFaster, 0));
        return Math.round(Math.min(60, Math.max(0, gap / 2)));
    }

    /** Julukan berdasarkan rata-rata waktu reaksi. */
    function rankTitle(avgMs) {
        let ms = toNumber(avgMs, Infinity);
        if (ms <= 190) { return 'Kilat'; }
        if (ms <= 230) { return 'Elang'; }
        if (ms <= 280) { return 'Kucing'; }
        if (ms <= 350) { return 'Manusia'; }
        return 'Kura-kura';
    }

    /** Salin data pemain ke bentuk baku agar resolveRound tetap murni. */
    function normalizePlayer(p) {
        p = p || {};
        let ms = p.ms;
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
        let pA = normalizePlayer(a);
        let pB = normalizePlayer(b);
        cardA = cardA || null;
        cardB = cardB || null;

        let shieldA = cardA === 'shield';
        let shieldB = cardB === 'shield';

        // Perisai menyelamatkan false start, tetapi pemain tetap harus bereaksi.
        let noTapA = pA.missed || (pA.falseStart && shieldA && !pA.hasMs);
        let noTapB = pB.missed || (pB.falseStart && shieldB && !pB.hasMs);

        let effectiveA = effectiveTime(pA.ms, {
            falseStart: pA.falseStart,
            shield: shieldA,
            penalty: pA.penalty,
            precisionBonus: pA.precisionBonus,
            noTap: noTapA
        });
        let effectiveB = effectiveTime(pB.ms, {
            falseStart: pB.falseStart,
            shield: shieldB,
            penalty: pB.penalty,
            precisionBonus: pB.precisionBonus,
            noTap: noTapB
        });

        let usedA = !!cardA;
        let usedB = !!cardB;

        // Pembatal hanya membatalkan Gandakan milik lawan; kartu lain hangus.
        let doubleA = cardA === 'double' && cardB !== 'cancel';
        let doubleB = cardB === 'double' && cardA !== 'cancel';
        let pointValue = doubleA || doubleB ? 2 : 1;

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
            let points = pointValue;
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
        let autoLossA = pA.falseStart && !shieldA;
        let autoLossB = pB.falseStart && !shieldB;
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


export { MIN_DELAY, MAX_DELAY, NO_TAP_MS, mulberry32, wibDateKey, dailySeed, makeChallenge, effectiveTime, scoreTrial, consistency, median, handicap, rankTitle, resolveRound, hashSeed };
