/* =====================================================================
   Game Hub — Piksel Prix: sepuluh sirkuit panjang + arena latihan A1.
   Geometri murni: spline Catmull-Rom tertutup, panjang terukur,
   checkpoint, permukaan, dan tabrakan dinding. Tanpa DOM/Firebase.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.pikselTracks = {};

    var CFG = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
        ? require('./piksel-config.cjs')
        : (GH.pikselConfig || {});

    // Bentuk: harmonik tertutup yang diskalakan ke panjang target.
    // elipsX/elipsY memberi identitas visual, harmonik memberi tikungan.
    var DAFTAR = [
        { id: 'sawah', nama: 'Sawah Terasering', tema: 'sawah', kesulitan: 1, target: 2400, gerbang: 6,
          bentuk: { n: 16, r: 400, elipsX: 1.25, elipsY: 0.85, rot: 0.25,
            harmonik: [{ k: 3, a: 0.16, p: 0.4 }, { k: 5, a: 0.07, p: 1.3 }] } },
        { id: 'pesisir', nama: 'Pesisir Senja', tema: 'pesisir', kesulitan: 1, target: 2550, gerbang: 6,
          bentuk: { n: 18, r: 420, elipsX: 1.35, elipsY: 0.8, rot: 0.7,
            harmonik: [{ k: 2, a: 0.22, p: 0.2 }, { k: 7, a: 0.06, p: 2.0 }] } },
        { id: 'teh', nama: 'Ladang Teh', tema: 'sawah', kesulitan: 2, target: 2600, gerbang: 6,
          bentuk: { n: 18, r: 410, elipsX: 1.3, elipsY: 0.9, rot: 1.1,
            harmonik: [{ k: 4, a: 0.14, p: 0.6 }, { k: 7, a: 0.09, p: 2.2 }] } },
        { id: 'kota', nama: 'Kota Lama', tema: 'kota', kesulitan: 2, target: 2700, gerbang: 7,
          bentuk: { n: 20, r: 430, elipsX: 1.0, elipsY: 1.15, rot: 0.4,
            harmonik: [{ k: 4, a: 0.20, p: 0.8 }, { k: 9, a: 0.05, p: 0.1 }] } },
        { id: 'pelabuhan', nama: 'Pelabuhan Kapal', tema: 'kota', kesulitan: 2, target: 2750, gerbang: 7,
          bentuk: { n: 20, r: 440, elipsX: 1.2, elipsY: 0.85, rot: 1.6,
            harmonik: [{ k: 2, a: 0.18, p: 1.4 }, { k: 6, a: 0.12, p: 0.2 }] } },
        { id: 'bromo', nama: 'Kaldera Bromo', tema: 'bromo', kesulitan: 2, target: 2850, gerbang: 7,
          bentuk: { n: 20, r: 450, elipsX: 1.1, elipsY: 0.95, rot: 0.9,
            harmonik: [{ k: 3, a: 0.25, p: 1.1 }, { k: 6, a: 0.10, p: 0.5 }] } },
        { id: 'pasar', nama: 'Pasar Malam', tema: 'kota', kesulitan: 3, target: 2900, gerbang: 8,
          bentuk: { n: 22, r: 450, elipsX: 1.0, elipsY: 1.05, rot: 0.2,
            harmonik: [{ k: 3, a: 0.20, p: 0.9 }, { k: 9, a: 0.08, p: 1.5 }] } },
        { id: 'hutan', nama: 'Hutan Hujan', tema: 'sawah', kesulitan: 3, target: 3000, gerbang: 8,
          bentuk: { n: 22, r: 460, elipsX: 0.9, elipsY: 1.2, rot: 1.3,
            harmonik: [{ k: 5, a: 0.18, p: 0.3 }, { k: 8, a: 0.07, p: 1.7 }] } },
        { id: 'kopi', nama: 'Bukit Kopi', tema: 'bromo', kesulitan: 3, target: 3150, gerbang: 8,
          bentuk: { n: 24, r: 470, elipsX: 1.15, elipsY: 1.0, rot: 0.6,
            harmonik: [{ k: 4, a: 0.22, p: 0.2 }, { k: 7, a: 0.10, p: 2.6 }] } },
        { id: 'garam', nama: 'Gurun Garam', tema: 'pesisir', kesulitan: 4, target: 3400, gerbang: 9,
          bentuk: { n: 24, r: 500, elipsX: 1.25, elipsY: 0.95, rot: 1.9,
            harmonik: [{ k: 5, a: 0.20, p: 1.2 }, { k: 11, a: 0.06, p: 0.4 }] } }
    ];

    var LATIHAN = {
        id: 'latihan', nama: 'Arena Latihan A1', tema: 'sawah', kesulitan: 0, target: 0, gerbang: 0,
        latihan: true,
        bentuk: { n: 16, r: 150, elipsX: 1, elipsY: 1, rot: 0, harmonik: [] }
    };

    var cache = {};

    function toNumber(v, fallback) {
        var n = Number(v);
        return (v === null || v === undefined || v === '' || !isFinite(n)) ? fallback : n;
    }

    function catmull(p0, p1, p2, p3, t) {
        var t2 = t * t, t3 = t2 * t;
        return 0.5 * ((2 * p1) + (-p0 + p2) * t +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
            (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    }

    function titikBentuk(b) {
        var n = Math.max(6, toNumber(b.n, 16));
        var out = [];
        for (var i = 0; i < n; i++) {
            var th = 2 * Math.PI * i / n + toNumber(b.rot, 0);
            var r = toNumber(b.r, 400);
            (b.harmonik || []).forEach(function (h) {
                r *= (1 + toNumber(h.a, 0) * Math.sin(toNumber(h.k, 1) * th + toNumber(h.p, 0)));
            });
            out.push({
                x: Math.cos(th) * r * toNumber(b.elipsX, 1),
                y: Math.sin(th) * r * toNumber(b.elipsY, 1)
            });
        }
        return out;
    }

    function panjangPolyline(pts, tutup) {
        var total = 0;
        for (var i = 0; i < pts.length - 1; i++) {
            total += Math.sqrt(Math.pow(pts[i + 1].x - pts[i].x, 2) + Math.pow(pts[i + 1].y - pts[i].y, 2));
        }
        if (tutup && pts.length > 2) {
            var a = pts[pts.length - 1], b = pts[0];
            total += Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
        }
        return total;
    }

    /** Bangun sirkuit dari definisi. Hasil bisa dipakai ulang (cache di `byId`). */
    function buildTrack(def, cfg) {
        var source = cfg || CFG;
        var F = source.fisika || {};
        var ctrl = def.titik ? def.titik.map(function (p) { return { x: p[0], y: p[1] }; }) : titikBentuk(def.bentuk || {});
        var n = ctrl.length;
        var subdiv = Math.max(4, toNumber(def.subdiv, 10));
        var raw = [];
        for (var i = 0; i < n; i++) {
            var p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
            for (var j = 0; j < subdiv; j++) {
                var t = j / subdiv;
                raw.push({
                    x: catmull(p0.x, p1.x, p2.x, p3.x, t),
                    y: catmull(p0.y, p1.y, p2.y, p3.y, t)
                });
            }
        }
        var target = toNumber(def.target, 0);
        if (target > 0) {
            var mentah = panjangPolyline(raw, true);
            var f = target / mentah;
            raw.forEach(function (p) { p.x *= f; p.y *= f; });
        }

        var samples = [];
        var total = 0;
        var bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        raw.forEach(function (p) {
            bounds.minX = Math.min(bounds.minX, p.x); bounds.maxX = Math.max(bounds.maxX, p.x);
            bounds.minY = Math.min(bounds.minY, p.y); bounds.maxY = Math.max(bounds.maxY, p.y);
            samples.push({ x: p.x, y: p.y, s: total });
        });
        samples[0].s = 0;
        for (var k = 0; k < raw.length - 1; k++) {
            var a = raw[k], b = raw[k + 1];
            total += Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
            samples[k + 1].s = total;
        }
        var penutup = raw[raw.length - 1], awalPenutup = raw[0];
        total += Math.sqrt(Math.pow(awalPenutup.x - penutup.x, 2) + Math.pow(awalPenutup.y - penutup.y, 2));
        // sample terakhir berada tepat sebelum garis start; sample ke-0 tetap s=0.

        var segmen = [];
        for (var m = 0; m < samples.length; m++) {
            var s1 = samples[m], s2 = samples[(m + 1) % samples.length];
            var dx = s2.x - s1.x, dy = s2.y - s1.y;
            var panjang = Math.sqrt(dx * dx + dy * dy) || 1;
            segmen.push({
                ax: s1.x, ay: s1.y, dx: dx, dy: dy,
                len2: dx * dx + dy * dy, panjang: panjang,
                tx: dx / panjang, ty: dy / panjang,
                nx: -dy / panjang, ny: dx / panjang,
                s0: s1.s
            });
        }

        var lebar = Math.min((source.fisika && source.fisika.jalanLebarMaks) || 72,
            Math.max((source.fisika && source.fisika.jalanLebarMin) || 56, toNumber(def.lebar, 64)));
        var gerbang = Math.max(0, toNumber(def.gerbang, 0));
        var gerbangS = [];
        for (var g = 0; g < gerbang; g++) gerbangS.push(total * g / gerbang);

        var awal = samples[0];
        var seg0 = segmen[0];
        return {
            id: def.id, nama: def.nama, tema: def.tema || 'sawah',
            kesulitan: toNumber(def.kesulitan, 1), latihan: !!def.latihan,
            lebar: lebar, dindingLuar: toNumber(def.dindingLuar, 12),
            rumput: toNumber(def.rumputLebar, 14),
            samples: samples, segmen: segmen, panjang: total, bounds: bounds,
            gerbangS: gerbangS,
            start: { x: awal.x, y: awal.y, theta: Math.atan2(seg0.ty, seg0.tx) }
        };
    }

    function byId(id, cfg) {
        var k = id || DAFTAR[0].id;
        if (!cache[k]) {
            var def = k === LATIHAN.id ? LATIHAN : DAFTAR.filter(function (d) { return d.id === k; })[0];
            if (!def) def = DAFTAR[0];
            cache[k] = buildTrack(def, cfg);
        }
        return cache[k];
    }

    function semua(cfg) {
        return DAFTAR.map(function (d) { return byId(d.id, cfg); });
    }

    /** Titik terdekat di garis tengah. `hint` mempercepat pencarian. */
    function nearest(x, y, track, hint) {
        var segs = track.segmen;
        var terbaik = { d2: Infinity, index: 0, t: 0, x: 0, y: 0, s: 0, tx: 1, ty: 0, nx: 0, ny: 1 };
        var m = toNumber(hint, -1);
        var urut = [];
        var sudah = new Uint8Array(segs.length);
        if (m >= 0) {
            for (var d = -24; d <= 24; d++) {
                var idx = (m + d + segs.length) % segs.length;
                if (!sudah[idx]) { sudah[idx] = 1; urut.push(idx); }
            }
        }
        for (var q = 0; q < segs.length; q++) if (!sudah[q]) urut.push(q);
        for (var i = 0; i < urut.length; i++) {
            var sg = segs[urut[i]];
            var px = x - sg.ax, py = y - sg.ay;
            var t = (px * sg.dx + py * sg.dy) / sg.len2;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            var cx = sg.ax + sg.dx * t, cy = sg.ay + sg.dy * t;
            var ddx = x - cx, ddy = y - cy;
            var d2 = ddx * ddx + ddy * ddy;
            if (d2 < terbaik.d2) {
                terbaik = {
                    d2: d2, index: urut[i], t: t, x: cx, y: cy,
                    s: sg.s0 + sg.panjang * t,
                    tx: sg.tx, ty: sg.ty, nx: sg.nx, ny: sg.ny
                };
            }
        }
        terbaik.d = Math.sqrt(terbaik.d2);
        return terbaik;
    }

    function surfaceAt(x, y, track, cfg, hint) {
        var source = cfg || CFG;
        var F = source.fisika || {};
        var P = source.permukaan || {};
        var tr = track || byId('latihan', source);
        var near = nearest(x, y, tr, hint);
        var setengah = tr.lebar / 2;
        var jenis = near.d <= setengah ? 'aspal' : (near.d <= setengah + tr.rumput ? 'rumput' : 'dinding');
        var data = P[jenis] || { batas: 1, k: F.selipK ? F.selipK.aspal : 9, getar: 0 };
        return {
            jenis: jenis, jarak: near.d, batas: data.batas,
            k: (F.selipK && F.selipK[jenis === 'rumput' ? 'rumput' : 'aspal']) || data.k || 9,
            getar: data.getar || 0, s: near.s, indeks: near.index
        };
    }

    function collideWall(car, track, cfg, hint) {
        var source = cfg || CFG;
        var F = source.fisika || {};
        var tr = track || byId('latihan', source);
        var near = nearest(car.x, car.y, tr, hint);
        var batas = tr.lebar / 2 + tr.dindingLuar;
        if (near.d <= batas || near.d === 0) return { car: car, kena: false };
        var nx = (car.x - near.x) / near.d, ny = (car.y - near.y) / near.d;
        var next = Object.assign({}, car, {
            x: near.x + nx * batas, y: near.y + ny * batas
        });
        var vn = next.vx * nx + next.vy * ny;
        var faktor = 1 - (F.dinding && F.dinding.pengurangKecepatan != null ? F.dinding.pengurangKecepatan : 0.4);
        var pantul = (F.dinding && F.dinding.pantul != null) ? F.dinding.pantul : 0.35;
        if (vn > 0) {
            next.vx = (next.vx - (1 + pantul) * vn * nx) * faktor;
            next.vy = (next.vy - (1 + pantul) * vn * ny) * faktor;
        } else {
            next.vx *= faktor;
            next.vy *= faktor;
        }
        return { car: next, kena: true };
    }

    function startCar(track, cfg) {
        var source = cfg || CFG;
        var tr = track || byId('latihan', source);
        var kapasitas = (source.fisika && source.fisika.nitro && source.fisika.nitro.kapasitas) || 100;
        return {
            x: tr.start.x, y: tr.start.y, theta: tr.start.theta,
            vx: 0, vy: 0, steer: 0, omega: 0,
            nitro: kapasitas, nitroAktif: false, slipDerajat: 0, permukaan: 'aspal'
        };
    }

    function progress(car, track, hint) {
        return nearest(car.x, car.y, track, hint).s;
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
        var tracks = semua();

        check('Ada 10 sirkuit + arena latihan', function () {
            return DAFTAR.length === 10 && tracks.length === 10 && byId('latihan').latihan;
        });
        check('Semua sirkuit panjang 2.200–3.600 px', function () {
            return tracks.every(function (t) { return t.panjang >= 2200 && t.panjang <= 3600; });
        });
        check('Panjang sesuai target masing-masing', function () {
            return tracks.every(function (t) {
                var def = DAFTAR.filter(function (d) { return d.id === t.id; })[0];
                return Math.abs(t.panjang - def.target) < 0.5;
            });
        });
        check('Sirkuit terurut panjang dan berbeda', function () {
            var xs = tracks.map(function (t) { return t.panjang; });
            return xs.every(function (v, i) { return i === 0 || v > xs[i - 1]; });
        });
        check('Garis tengah tertutup dan mulus', function () {
            return tracks.every(function (t) {
                var a = t.samples[0], b = t.samples[t.samples.length - 1], c = t.samples[1];
                var tutup = Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.y - a.y, 2));
                var biasa = Math.sqrt(Math.pow(c.x - a.x, 2) + Math.pow(c.y - a.y, 2));
                return tutup > 0 && tutup < biasa * 1.6;
            });
        });
        check('Gerbang checkpoint berada di dalam lintasan', function () {
            return tracks.every(function (t) {
                var def = DAFTAR.filter(function (d) { return d.id === t.id; })[0];
                return t.gerbangS.length === def.gerbang && t.gerbangS.every(function (s) {
                    return s >= 0 && s < t.panjang;
                });
            });
        });
        check('Permukaan tengah = aspal, rumput, lalu dinding', function () {
            var t = tracks[0], sg = t.segmen[10];
            var p = t.samples[10];
            var tengah = surfaceAt(p.x, p.y, t);
            var rumput = surfaceAt(p.x + sg.nx * (t.lebar / 2 + 5), p.y + sg.ny * (t.lebar / 2 + 5), t);
            var jauh = surfaceAt(p.x + sg.nx * (t.lebar / 2 + t.rumput + 30),
                p.y + sg.ny * (t.lebar / 2 + t.rumput + 30), t);
            return tengah.jenis === 'aspal' && rumput.jenis === 'rumput' && jauh.jenis === 'dinding';
        });
        check('nearest mengembalikan s sesuai posisi', function () {
            var t = tracks[3], p = t.samples[40];
            var near = nearest(p.x, p.y, t);
            return near.d < 0.01 && Math.abs(near.s - p.s) < t.panjang / t.samples.length;
        });
        check('Garis start memiliki s=0, bukan s=panjang penuh', function () {
            return tracks.every(function (t) {
                var awal = t.samples[0], akhir = t.samples[t.samples.length - 1];
                return awal.s === 0 && akhir.s < t.panjang &&
                    Math.abs(nearest(awal.x, awal.y, t).s) < 0.01;
            });
        });
        check('Dinding mendorong mobil kembali ke trek', function () {
            var t = tracks[0], p = t.samples[10];
            var sg = t.segmen[10];
            var jauh = t.lebar / 2 + t.dindingLuar + 20;
            var mobil = { x: p.x + sg.nx * jauh, y: p.y + sg.ny * jauh, vx: 0, vy: 0 };
            var hasil = collideWall(mobil, t);
            return hasil.kena && nearest(hasil.car.x, hasil.car.y, t).d <= t.lebar / 2 + t.dindingLuar + 0.5;
        });
        check('Mobil mulai tepat di garis tengah', function () {
            return tracks.every(function (t) {
                var c = startCar(t);
                return nearest(c.x, c.y, t).d < 0.01;
            });
        });
        check('Lima sirkuit terakhir lebih panjang dari yang pertama', function () {
            return tracks[9].panjang - tracks[0].panjang > 900;
        });

        console.log('');
        console.log('Ringkasan: ' + passed + ' lulus, ' + failed + ' gagal, ' + total + ' kasus.');
        return { passed: passed, failed: failed, total: total };
    }

    API.DAFTAR = DAFTAR;
    API.LATIHAN = LATIHAN;
    API.buildTrack = buildTrack;
    API.byId = byId;
    API.semua = semua;
    API.nearest = nearest;
    API.surfaceAt = surfaceAt;
    API.collideWall = collideWall;
    API.startCar = startCar;
    API.progress = progress;
    API.runTests = runTests;

    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof window !== 'undefined') window.GH = GH;
})();
