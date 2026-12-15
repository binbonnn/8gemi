/* =====================================================================
   Game Hub — Piksel Prix: satu-satunya sumber konstanta.
   Nilai awal mengikuti Lampiran L4.1/L4.2/L4.3/L4.4. Semua angka bisa
   diubah langsung dari panel F2 dan diekspor/impor sebagai JSON.
   ===================================================================== */
(function () {
    'use strict';

    var w = typeof window !== 'undefined' ? window : {};
    var GH = w.GH = w.GH || {};
    var API = GH.pikselConfig = {};

    API.FISIKA = {
        tabrak: { lebar: 14, tinggi: 8, spriteLebar: 16, spriteTinggi: 10 },
        jalanLebarMin: 56,
        jalanLebarMaks: 72,
        radiusTikunganMin: 45,
        radiusHairpin: 40,
        trekPanjangMin: 2200,
        trekPanjangMaks: 3600,
        kecepatanPuncak: 120,
        kecepatanNitro: 150,
        akselerasi: 60,
        akselerasiNitro: 1.4,
        rem: 150,
        redamanLepasGas: 0.6,
        belok: { rendah: 1.2, menengah: 2.6, tinggi: 1.8, ambangRendah: 0.15, ambangMenengah: 0.5 },
        selipK: { aspal: 9, remTangan: 2.5, rumput: 5, pasir: 5 },
        hujanK: 0.75,
        ambangSelipDerajat: 18,
        nitro: { kapasitas: 100, drift: 12, slipstream: 8, pad: 30, lapBersih: 25, kuras: 35, akselerasi: 1.4, puncak: 1.25, jarak: 40, minimalDetik: 1 },
        dinding: { pantul: 0.35, pengurangKecepatan: 0.4 },
        peredamBelok: 0.12,
        kamera: { lookAhead: 24, peredam: 0.15 },
        radialS: 0.004,
        sudutCache: 32,
        maksDrawImage: 500,
        fps: { ambang: 50, durasi: 3, resolusi: [320, 180] },
        resetPenalti: 3,
        diamMaksDetik: 4,
        langkah: 1 / 60
    };

    // 4.4: grip dan batas kecepatan relatif terhadap aspal.
    API.PERMUKAAN = {
        aspal: { grip: 1, batas: 1, k: 9, getar: 0 },
        kerb: { grip: 0.9, batas: 0.95, k: 9, getar: 0.5 },
        rumput: { grip: 0.55, batas: 0.55, k: 5, getar: 0 },
        pasir: { grip: 0.4, batas: 0.4, k: 5, getar: 0 },
        genangan: { grip: 0.35, batas: 0.7, k: 5, getar: 0 },
        oli: { grip: 0.15, batas: 0.6, k: 5, getar: 0 },
        booster: { grip: 1, batas: 1, k: 9, getar: 0 }
    };

    // L4.2: pengali dasar tiap mobil.
    API.MOBIL = {
        seimbang: { nama: 'Seimbang', puncak: 1, akselerasi: 1, grip: 1, rem: 1, rumputBatas: 0.55 },
        ngebut: { nama: 'Ngebut', puncak: 1.1, akselerasi: 0.95, grip: 0.88, rem: 1, rumputBatas: 0.55 },
        gesit: { nama: 'Gesit', puncak: 0.92, akselerasi: 1.1, grip: 1.12, rem: 1, rumputBatas: 0.55 },
        klasik: { nama: 'Klasik 80an', puncak: 0.97, akselerasi: 0.9, grip: 1, rem: 1.2, rumputBatas: 0.7 }
    };

    API.TUNING = { min: 1, maks: 6, maksUpgrade: 8, total: 12 };

    // L4.3: warna inti tiap tema; variasi terang/gelap dibuat di kode.
    API.PALET = {
        sawah: {
            nama: 'Sawah Terasering',
            jalan: ['#4a4d57', '#3d4049'],
            latar: ['#5fa046', '#4f8a3a', '#3f7430'],
            aksen: '#6cb8c9',
            kerb: ['#d63a3a', '#f2f2f2']
        },
        pesisir: {
            nama: 'Pesisir Senja',
            jalan: ['#55505f', '#46414f'],
            latar: ['#e0b97a', '#caa066', '#2f6f9f'],
            aksen: '#ff9e5e',
            kerb: ['#e2573a', '#f6e8d0']
        },
        kota: {
            nama: 'Kota Lama',
            jalan: ['#44464f'],
            latar: ['#8a7f74', '#75695f', '#b0654a'],
            aksen: '#1e1e24',
            kerb: ['#f2c230', '#222222']
        },
        bromo: {
            nama: 'Kaldera Bromo',
            jalan: ['#3a3b44'],
            latar: ['#6b665f', '#59544e', '#b9c0c9'],
            aksen: '#d9772b',
            kerb: ['#c93b3b', '#eaeaea']
        }
    };

    API.RENDER = {
        lebar: 384,
        tinggi: 216,
        referensiLapPembagi: 72,
        maxMobil: 6,
        maxPartikel: 400
    };

    API.RING_A1 = {
        cx: 192,
        cy: 108,
        radius: 150,
        lebar: 64,
        dindingLuar: 12
    };

    // Alias huruf kecil dipakai oleh mesin inti dan panel F2.
    API.fisika = API.FISIKA;
    API.permukaan = API.PERMUKAAN;
    API.mobil = API.MOBIL;
    API.tuning = API.TUNING;
    API.aturanTuning = API.TUNING;
    API.render = API.RENDER;
    API.ringA1 = API.RING_A1;

    API.deepCopy = function (value) {
        return JSON.parse(JSON.stringify(value));
    };

    API.defaults = function () {
        return {
            fisika: API.deepCopy(API.FISIKA),
            // `mobil` adalah peta spesifikasi; pilihan pemain ada di preferensi
            // (S.getPikselPrefs().mobil), bukan di sini. Jangan timpa peta ini.
            mobil: API.deepCopy(API.MOBIL),
            mobilId: 'seimbang',
            aturanTuning: API.deepCopy(API.TUNING),
            tuning: { mesin: 3, ban: 3, rem: 3, turbo: 3 },
            warna: '#e2573a',
            gasManual: false,
            bantuanKemudi: false,
            garisBalap: false,
            radial: true,
            reducedMotion: false
        };
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof window !== 'undefined') window.GH = GH;
})();
