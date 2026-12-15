/* =====================================================================
   Game Hub — Piksel Prix: fisika dan geometri murni.
   Tanpa DOM, tanpa Firebase, tanpa jaringan. Semua fungsi menerima
   konfigurasi dari piksel-config.js sehingga panel F2 bisa mengubah
   perilaku tanpa mengubah kode.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.pikselCore = {};

    var CFG = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
        ? require('./piksel-config.cjs')
        : (GH.pikselConfig || {});

    function toNumber(value, fallback) {
        var n = Number(value);
        if (value === null || value === undefined || value === '' || !isFinite(n)) return fallback;
        return n;
    }

    function clamp(value, lo, hi) {
        return Math.min(hi, Math.max(lo, toNumber(value, lo)));
    }

    function lerp(a, b, t) {
        return a + (b - a) * clamp(t, 0, 1);
    }

    function mulberry32(seed) {
        var a = (Number(seed) || 1) >>> 0;
        return function () {
            a = (a + 0x6d2b79f5) >>> 0;
            var t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /** Kecepatan sudut maksimum menurut L4.1. */
    function steerRate(speed, cfg) {
        var F = (cfg || CFG).fisika;
        var b = F.belok;
        var puncak = F.kecepatanPuncak;
        var rasio = Math.abs(toNumber(speed, 0)) / puncak;
        if (rasio <= b.ambangRendah) return b.rendah;
        if (rasio >= 1) return b.tinggi;
        if (rasio <= b.ambangMenengah) return lerp(b.rendah, b.menengah, (rasio - b.ambangRendah) / (b.ambangMenengah - b.ambangRendah));
        return lerp(b.menengah, b.tinggi, (rasio - b.ambangMenengah) / (1 - b.ambangMenengah));
    }

    /** Rumus tuning L4.2. n = 3 menghasilkan 1,0 persis (0,033 dibulatkan). */
    function batasTuning(cfg) {
        var source = cfg || CFG;
        // `tuning` pada konfigurasi aktif adalah pilihan pemain (mesin/ban/...),
        // sedangkan aturan batas ada di `aturanTuning`/`TUNING`.
        return source.aturanTuning || source.TUNING || { min: 1, maks: 6, maksUpgrade: 8, total: 12 };
    }

    function tuningMultipliers(tuning, cfg) {
        var T = batasTuning(cfg);
        var t = tuning || {};
        var n = {
            mesin: clamp(t.mesin, T.min, T.maksUpgrade),
            ban: clamp(t.ban, T.min, T.maksUpgrade),
            rem: clamp(t.rem, T.min, T.maksUpgrade),
            turbo: clamp(t.turbo, T.min, T.maksUpgrade)
        };
        return {
            puncak: 0.94 + 0.02 * n.mesin,
            akselerasi: 0.88 + 0.04 * n.mesin,
            // Tabel menulis 0,033n dan contoh L4.2 membulatkan ke dua angka
            // desimal (n=2 → 0,97; n=3 → 1,00).
            grip: Math.round((0.90 + 0.033 * n.ban) * 100) / 100,
            rem: 0.88 + 0.04 * n.rem,
            nitro: 0.70 + 0.10 * n.turbo
        };
    }

    function validateTuning(tuning, cfg, maks) {
        var T = batasTuning(cfg);
        var batas = clamp(maks === undefined ? T.maks : maks, T.min, T.maksUpgrade);
        var t = tuning || {};
        var keys = ['mesin', 'ban', 'rem', 'turbo'];
        var total = 0;
        for (var i = 0; i < keys.length; i++) {
            var n = Number(t[keys[i]]);
            if (!isFinite(n) || n < T.min || n > batas) return false;
            total += n;
        }
        return total === T.total;
    }

    /** Pengali akhir mobil: dasar mobil × tuning. */
    function carStats(mobilId, tuning, cfg) {
        var source = cfg || CFG;
        var dasar = source.mobil[mobilId] || source.mobil.seimbang;
        var m = tuningMultipliers(tuning, source);
        return {
            nama: dasar.nama,
            puncak: dasar.puncak * m.puncak,
            akselerasi: dasar.akselerasi * m.akselerasi,
            grip: dasar.grip * m.grip,
            rem: dasar.rem * m.rem,
            nitro: m.nitro,
            rumputBatas: dasar.rumputBatas
        };
    }

    /** TrekJarak dari garis tengah → jenis permukaan. Trek A1 berbentuk cincin. */
    function surfaceAt(x, y, ring, cfg) {
        var F = (cfg || CFG).fisika;
        var r = (ring || (cfg || CFG).ringA1 || {});
        var cx = toNumber(r.cx, 0);
        var cy = toNumber(r.cy, 0);
        var radius = toNumber(r.radius, 150);
        var lebar = clamp(r.lebar, F.jalanLebarMin, F.jalanLebarMaks);
        var d = Math.sqrt(Math.pow(x - cx, 2) + Math.pow(y - cy, 2));
        var setengah = lebar / 2;
        var dinding = radius + setengah + toNumber(r.dindingLuar, 12);
        var permukaan = (cfg || CFG).permukaan || {};
        if (d > dinding) {
            return { jenis: 'dinding', jarak: d, batas: 0.3, k: F.selipK.aspal, getar: 0 };
        }
        if (Math.abs(d - radius) <= setengah) {
            return { jenis: 'aspal', jarak: d, batas: permukaan.aspal ? permukaan.aspal.batas : 1, k: F.selipK.aspal, getar: 0 };
        }
        return {
            jenis: 'rumput',
            jarak: d,
            batas: permukaan.rumput ? permukaan.rumput.batas : 0.55,
            k: F.selipK.rumput,
            getar: 0
        };
    }

    function freshCar(ring, cfg) {
        var r = ring || (cfg || CFG).ringA1;
        return {
            x: r.cx + r.radius,
            y: r.cy,
            theta: -Math.PI / 2,
            vx: 0, vy: 0,
            steer: 0, omega: 0,
            nitro: (cfg || CFG).fisika.nitro.kapasitas,
            nitroAktif: false,
            slipDerajat: 0,
            permukaan: 'aspal'
        };
    }

    /**
     * Satu langkah fisika tetap. Mengembalikan objek mobil baru.
     * input: {gas, rem, kiri, kanan, drift, nitro, hujan}
     */
    function stepCar(car, input, cfg, surface, dt, stats) {
        var source = cfg || CFG;
        var F = source.fisika;
        var P = source.permukaan;
        var s = stats || carStats('seimbang', { mesin: 3, ban: 3, rem: 3, turbo: 3 }, source);
        var cmd = input || {};
        var langkah = toNumber(dt, F.langkah);
        var next = Object.assign({}, car);
        var surf = surface || { jenis: 'aspal', batas: 1, k: F.selipK.aspal };

        var targetSteer = (cmd.kanan ? 1 : 0) - (cmd.kiri ? 1 : 0);
        var adem = 1 - Math.exp(-langkah / F.peredamBelok);
        next.steer = (car.steer || 0) + (targetSteer - (car.steer || 0)) * adem;
        next.omega = next.steer * steerRate(Math.sqrt(car.vx * car.vx + car.vy * car.vy), source);
        next.theta = car.theta + next.omega * langkah;

        // Basis baru sesudah berputar: kecepatan lama kini punya komponen samping.
        var fx = Math.cos(next.theta);
        var fy = Math.sin(next.theta);
        var rx = -fy;
        var ry = fx;
        var vf = car.vx * fx + car.vy * fy;
        var vl = car.vx * rx + car.vy * ry;

        var puncak = F.kecepatanPuncak * s.puncak;
        var aksel = F.akselerasi * s.akselerasi;
        var nitroAktif = !!cmd.nitro && (car.nitro || 0) > 0;
        if (nitroAktif) {
            puncak *= F.nitro.puncak;
            aksel *= F.nitro.akselerasi;
            next.nitro = Math.max(0, car.nitro - F.nitro.kuras * langkah);
        } else {
            next.nitro = car.nitro || 0;
        }

        var batas = surf.batas;
        if (surf.jenis === 'rumput' && s.rumputBatas) batas = s.rumputBatas;
        var puncakPermukaan = Math.max(1, puncak * batas);
        var mundurMaks = puncakPermukaan * 0.35;

        if (cmd.gas) {
            vf += aksel * langkah;
        } else if (cmd.rem) {
            vf -= F.rem * s.rem * langkah;
        } else {
            vf *= Math.exp(-F.redamanLepasGas * langkah);
        }
        vf = clamp(vf, -mundurMaks, puncakPermukaan);

        var k = cmd.drift ? F.selipK.remTangan : toNumber(surf.k, F.selipK.aspal);
        k *= s.grip || 1;
        if (cmd.hujan) k *= F.hujanK;
        vl *= Math.exp(-k * langkah);

        next.vx = fx * vf + rx * vl;
        next.vy = fy * vf + ry * vl;
        next.x = car.x + next.vx * langkah;
        next.y = car.y + next.vy * langkah;

        next.slipDerajat = Math.atan2(Math.abs(vl), Math.abs(vf)) * 180 / Math.PI;
        if (next.slipDerajat > F.ambangSelipDerajat && !cmd.rem) {
            var kapasitas = F.nitro.kapasitas * s.nitro;
            next.nitro = Math.min(kapasitas, next.nitro + F.nitro.drift * langkah * s.nitro);
        }
        next.nitroAktif = nitroAktif;
        next.permukaan = surf.jenis;
        return next;
    }

    /** Dinding cincin: pantul komponen radial dan kurangi kecepatan 40%. */
    function collideWall(car, ring, cfg) {
        var source = cfg || CFG;
        var F = source.fisika;
        var r = ring || source.ringA1;
        var cx = toNumber(r.cx, 0);
        var cy = toNumber(r.cy, 0);
        var batas = r.radius + r.lebar / 2 + toNumber(r.dindingLuar, 12);
        var dx = car.x - cx;
        var dy = car.y - cy;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d <= batas || d === 0) return { car: car, kena: false };
        var nx = dx / d;
        var ny = dy / d;
        var next = Object.assign({}, car, { x: cx + nx * batas, y: cy + ny * batas });
        var vn = next.vx * nx + next.vy * ny;
        var faktor = 1 - toNumber(F.dinding.pengurangKecepatan, 0.4);
        if (vn > 0) {
            next.vx = (next.vx - (1 + F.dinding.pantul) * vn * nx) * faktor;
            next.vy = (next.vy - (1 + F.dinding.pantul) * vn * ny) * faktor;
        } else {
            next.vx *= faktor;
            next.vy *= faktor;
        }
        return { car: next, kena: true };
    }

    function kecepatan(car) {
        return Math.sqrt((car.vx || 0) * (car.vx || 0) + (car.vy || 0) * (car.vy || 0));
    }

    function refLap(panjang, cfg) {
        return toNumber(panjang, 0) / (cfg || CFG).render.referensiLapPembagi;
    }

    function ringPanjang(ring) {
        return 2 * Math.PI * toNumber(ring && ring.radius, 150);
    }

    function runTests() {
        var passed = 0, failed = 0, total = 0;
        function check(label, fn) {
            total++;
            var ok = false;
            try { ok = !!fn(); } catch (e) { ok = false; }
            if (ok) passed++; else failed++;
            console.log((ok ? 'LULUS ' : 'GAGAL ') + label);
        }
        var F = CFG.fisika;
        var dasar = carStats('seimbang', { mesin: 3, ban: 3, rem: 3, turbo: 3 });

        function simulasi(detik, input, awal) {
            var car = Object.assign(freshCar(CFG.ringA1), awal || {});
            var langkah = F.langkah;
            var n = Math.round(detik / langkah);
            var surface = { jenis: 'aspal', batas: 1, k: F.selipK.aspal };
            for (var i = 0; i < n; i++) car = stepCar(car, input, CFG, surface, langkah, dasar);
            return car;
        }

        check('Akselerasi: 90% puncak dalam ≈1,8 detik', function () {
            var v = kecepatan(simulasi(1.8, { gas: true }));
            return v > 106 && v < 110 && v / F.kecepatanPuncak > 0.88;
        });
        check('Rem: berhenti dari puncak dalam ≈0,8 detik', function () {
            var v = kecepatan(simulasi(0.8, { rem: true }, { theta: 0, vx: F.kecepatanPuncak, vy: 0 }));
            return v < 2;
        });
        check('Tuning 3/3/3/3 = 1,0 semua', function () {
            var m = tuningMultipliers({ mesin: 3, ban: 3, rem: 3, turbo: 3 });
            return Math.abs(m.puncak - 1) < 1e-9 && Math.abs(m.akselerasi - 1) < 1e-9 &&
                Math.abs(m.grip - 1) < 1e-9 && Math.abs(m.rem - 1) < 1e-9 && Math.abs(m.nitro - 1) < 1e-9;
        });
        check('Tuning 6/2/2/2 sesuai tabel L4.2', function () {
            var m = tuningMultipliers({ mesin: 6, ban: 2, rem: 2, turbo: 2 });
            return Math.abs(m.puncak - 1.06) < 1e-9 && Math.abs(m.akselerasi - 1.12) < 1e-9 &&
                Math.abs(m.grip - 0.97) < 1e-9 && Math.abs(m.rem - 0.96) < 1e-9 && Math.abs(m.nitro - 0.9) < 1e-9;
        });
        check('Tuning 1/1/1/1 dan batas 12 poin', function () {
            var m = tuningMultipliers({ mesin: 1, ban: 1, rem: 1, turbo: 1 });
            return Math.abs(m.grip - 0.93) < 1e-9 &&
                !validateTuning({ mesin: 9, ban: 2, rem: 2, turbo: 1 }) &&
                !validateTuning({ mesin: 8, ban: 2, rem: 2, turbo: 1 }) &&
                validateTuning({ mesin: 6, ban: 2, rem: 2, turbo: 2 });
        });
        check('Kecepatan sudut 1,2 / 2,6 / 1,8 rad/s', function () {
            return steerRate(0) === 1.2 && steerRate(60) === 2.6 && steerRate(120) === 1.8 &&
                steerRate(90) > 1.8 && steerRate(90) < 2.6;
        });
        check('Redaman selip aspal exp(-9·dt)', function () {
            var car = { x: 0, y: 0, theta: 0, vx: 0, vy: 30, steer: 0, nitro: 0 };
            var after = stepCar(car, {}, CFG, { jenis: 'aspal', batas: 1, k: 9 }, F.langkah, dasar);
            var expected = 30 * Math.exp(-9 / 60);
            return Math.abs(after.vy - expected) < 0.001;
        });
        check('Rumput membatasi kecepatan 55%', function () {
            var rumput = { jenis: 'rumput', batas: 0.55, k: 5 };
            var car = freshCar(CFG.ringA1);
            for (var i = 0; i < 240; i++) car = stepCar(car, { gas: true }, CFG, rumput, F.langkah, dasar);
            var v = kecepatan(car);
            return v > 65 && v <= 66.01;
        });
        check('Klasik 80an: batas rumput 70%', function () {
            var klasik = carStats('klasik', { mesin: 3, ban: 3, rem: 3, turbo: 3 });
            var car = freshCar(CFG.ringA1);
            var rumput = { jenis: 'rumput', batas: 0.7, k: 5 };
            for (var i = 0; i < 240; i++) car = stepCar(car, { gas: true }, CFG, rumput, F.langkah, klasik);
            return kecepatan(car) > 70 && kecepatan(car) < 82;
        });
        check('Dinding memantulkan dan mengurangi kecepatan', function () {
            var r = CFG.ringA1;
            var tepi = r.radius + r.lebar / 2 + r.dindingLuar + 1;
            var mobil = { x: r.cx + tepi, y: r.cy, vx: 60, vy: 0, theta: 0, nitro: 0 };
            var hasil = collideWall(mobil, r);
            return hasil.kena && hasil.car.vx < 0 && kecepatan(hasil.car) < 36;
        });
        check('Nitro: +25% puncak dan kuras 35/detik', function () {
            var car = freshCar(CFG.ringA1);
            var surface = { jenis: 'aspal', batas: 1, k: 9 };
            var before = car.nitro;
            car = stepCar(car, { gas: true, nitro: true }, CFG, surface, 1, dasar);
            return Math.abs(car.nitro - (before - 35)) < 1e-9 && car.nitroAktif;
        });
        check('refLap = panjang/72', function () {
            return Math.abs(refLap(2880) - 40) < 1e-9;
        });
        check('RNG berbenih deterministik', function () {
            var a = mulberry32(20261129), b = mulberry32(20261129);
            return a() === b() && a() !== mulberry32(20261130)();
        });

        console.log('');
        console.log('Ringkasan: ' + passed + ' lulus, ' + failed + ' gagal, ' + total + ' kasus.');
        return { passed: passed, failed: failed, total: total };
    }

    API.toNumber = toNumber;
    API.clamp = clamp;
    API.lerp = lerp;
    API.mulberry32 = mulberry32;
    API.steerRate = steerRate;
    API.tuningMultipliers = tuningMultipliers;
    API.validateTuning = validateTuning;
    API.carStats = carStats;
    API.surfaceAt = surfaceAt;
    API.freshCar = freshCar;
    API.stepCar = stepCar;
    API.collideWall = collideWall;
    API.kecepatan = kecepatan;
    API.refLap = refLap;
    API.ringPanjang = ringPanjang;
    API.runTests = runTests;

    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof window !== 'undefined') window.GH = GH;
})();
