/**
 * Parser sederhana untuk kalimat pengeluaran bahasa Indonesia.
 * Contoh: "hari ini belanja nescaffe kopi gold Rp10.000"
 * Tanpa layanan AI: aturannya jelas, gratis, dan hasilnya bisa diprediksi.
 */

export type HasilParse = {
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
  kategori: string;
  jumlah: number | null;
};

const NAMA_BULAN: Record<string, number> = {
  januari: 1,
  februari: 2,
  maret: 3,
  april: 4,
  mei: 5,
  juni: 6,
  juli: 7,
  agustus: 8,
  september: 9,
  oktober: 10,
  november: 11,
  desember: 12,
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  jun: 6,
  jul: 7,
  agu: 8,
  agt: 8,
  sep: 9,
  okt: 10,
  nov: 11,
  des: 12,
};

/**
 * Urutan penting: yang spesifik dulu, "belanja" paling akhir.
 * Alasannya: "belanja kopi" lebih berguna dicatat sebagai Makan & Minum.
 */
const KAMUS_KATEGORI: { kategori: string; kata: string[] }[] = [
  {
    kategori: "Tagihan",
    kata: [
      "tagihan",
      "listrik",
      "pdam",
      "internet",
      "wifi",
      "pulsa",
      "kuota",
      "iuran",
      "bpjs",
      "kos",
      "sewa",
      "cicilan",
      "asuransi",
    ],
  },
  {
    kategori: "Transportasi",
    kata: [
      "bensin",
      "pertalite",
      "pertamax",
      "solar",
      "bbm",
      "parkir",
      "grab",
      "gojek",
      "ojek",
      "taksi",
      "taxi",
      "bus",
      "kereta",
      "krl",
      "mrt",
      "lrt",
      "tol",
      "tiket",
      "angkot",
      "travel",
      "bengkel",
      "servis",
    ],
  },
  {
    kategori: "Kesehatan",
    kata: [
      "obat",
      "dokter",
      "apotek",
      "apotik",
      "klinik",
      "rumah sakit",
      "vitamin",
      "masker",
      "periksa",
      "imunisasi",
      "gigi",
    ],
  },
  {
    kategori: "Hiburan",
    kata: [
      "nonton",
      "bioskop",
      "game",
      "netflix",
      "spotify",
      "konser",
      "liburan",
      "wisata",
      "jalan-jalan",
    ],
  },
  {
    kategori: "Makan & Minum",
    kata: [
      "makan",
      "makanan",
      "minum",
      "kopi",
      "nescafe",
      "nescaffe",
      "teh",
      "susu",
      "roti",
      "nasi",
      "mie",
      "ayam",
      "bakso",
      "soto",
      "sate",
      "martabak",
      "jajan",
      "snack",
      "camilan",
      "cemilan",
      "kue",
      "buah",
      "sayur",
      "warung",
      "resto",
      "restoran",
      "kafe",
      "cafe",
      "pizza",
      "burger",
      "air mineral",
      "gula",
      "telur",
      "beras",
      "sarapan",
      "ngopi",
    ],
  },
  {
    kategori: "Belanja",
    kata: [
      "belanja",
      "beli",
      "toko",
      "supermarket",
      "indomaret",
      "alfamart",
      "shopee",
      "tokopedia",
      "lazada",
      "baju",
      "celana",
      "sepatu",
      "sabun",
      "odol",
      "sampo",
      "deterjen",
      "perabot",
      "alat",
      "kuas",
      "cat",
    ],
  },
];

/** Kata satuan/jumlah barang. Angka sebelum kata ini bukan nominal uang. */
const KATA_SATUAN = [
  "bungkus",
  "buah",
  "biji",
  "botol",
  "gelas",
  "porsi",
  "mangkok",
  "piring",
  "lembar",
  "batang",
  "butir",
  "pak",
  "pack",
  "pcs",
  "unit",
  "kotak",
  "dus",
  "karung",
  "sachet",
  "renteng",
  "lusin",
  "rim",
  "liter",
  "ltr",
  "ml",
  "kg",
  "kilo",
  "gram",
  "ons",
  "meter",
  "ikat",
  "ekor",
  "orang",
  "anak",
  "kali",
  "hari",
  "minggu",
  "bulan",
  "tahun",
  "jam",
  "menit",
];

const POLA_SATUAN = new RegExp(`^\\s*(?:${KATA_SATUAN.join("|")})\\b`, "i");

/** Nominal polos di bawah angka ini dianggap bukan uang (misal "2" pada "2 bungkus"). */
const BATAS_NOMINAL_POLOS = 100;

const POLA_RELATIF: { pola: RegExp; geser: number }[] = [
  { pola: /\b(?:kemarin|kmrn)\s+lusa\b/i, geser: -2 },
  { pola: /\bseminggu\s+(?:yang\s+)?lalu\b/i, geser: -7 },
  { pola: /\b(?:minggu|pekan)\s+lalu\b/i, geser: -7 },
  { pola: /\b(?:kemarin|kmrn)\b/i, geser: -1 },
  { pola: /\blusa\b/i, geser: 2 },
  { pola: /\b(?:hari ini|hr ini|sekarang|skrg)\b/i, geser: 0 },
];

function formatTanggal(d: Date) {
  const bulan = String(d.getMonth() + 1).padStart(2, "0");
  const hari = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${bulan}-${hari}`;
}

function geserHari(jumlahHari: number) {
  const d = new Date();
  d.setDate(d.getDate() + jumlahHari);
  return formatTanggal(d);
}

function geserBulan(jumlahBulan: number) {
  const sekarang = new Date();
  const hariAsli = sekarang.getDate();
  const d = new Date(sekarang.getFullYear(), sekarang.getMonth() + jumlahBulan, 1);
  const hariTerakhir = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(hariAsli, hariTerakhir));
  return formatTanggal(d);
}

function geserTahun(jumlahTahun: number) {
  const sekarang = new Date();
  const hariAsli = sekarang.getDate();
  const d = new Date(sekarang.getFullYear() + jumlahTahun, sekarang.getMonth(), 1);
  const hariTerakhir = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(hariAsli, hariTerakhir));
  return formatTanggal(d);
}

function escapeRegex(teks: string) {
  return teks.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Membuang potongan teks berdasarkan posisinya, bukan berdasarkan isi. */
function buang(teks: string, cocok: RegExpMatchArray) {
  const mulai = cocok.index ?? teks.indexOf(cocok[0]);
  if (mulai < 0) return teks;
  return `${teks.slice(0, mulai)} ${teks.slice(mulai + cocok[0].length)}`;
}

function parseAngka(teks: string): number {
  let t = teks.trim();
  if (t.includes(",")) {
    // "10.000,50" atau "1,5" -> koma sebagai desimal
    t = t.replace(/\./g, "").replace(",", ".");
  } else if ((t.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(t)) {
    // "10.000" -> titik sebagai pemisah ribuan
    t = t.replace(/\./g, "");
  }
  const angka = Number(t);
  return Number.isFinite(angka) ? angka : NaN;
}

function pengali(satuan: string | undefined) {
  if (!satuan) return 1;
  const s = satuan.toLowerCase();
  if (s === "rb" || s === "ribu" || s === "k") return 1_000;
  if (s === "jt" || s === "juta") return 1_000_000;
  return 1;
}

function cariTanggal(teksAwal: string): { tanggal: string; teks: string } {
  let teks = teksAwal;

  // "3 hari lalu", "2 minggu lalu"
  const hariLalu = teks.match(/\b(\d+)\s+hari\s+(?:yang\s+)?lalu\b/i);
  if (hariLalu) {
    return { tanggal: geserHari(-Number(hariLalu[1])), teks: buang(teks, hariLalu) };
  }
  const mingguLaluAngka = teks.match(/\b(\d+)\s+(?:minggu|pekan)\s+(?:yang\s+)?lalu\b/i);
  if (mingguLaluAngka) {
    return {
      tanggal: geserHari(-7 * Number(mingguLaluAngka[1])),
      teks: buang(teks, mingguLaluAngka),
    };
  }

  // "bulan lalu" / "tahun lalu"
  const bulanLalu = teks.match(/\b(?:bulan|bln)\s+lalu\b/i);
  if (bulanLalu) {
    return { tanggal: geserBulan(-1), teks: buang(teks, bulanLalu) };
  }
  const tahunLalu = teks.match(/\b(?:tahun|thn)\s+lalu\b/i);
  if (tahunLalu) {
    return { tanggal: geserTahun(-1), teks: buang(teks, tahunLalu) };
  }

  // "kemarin", "lusa", "hari ini", "seminggu lalu"
  for (const r of POLA_RELATIF) {
    const cocok = teks.match(r.pola);
    if (cocok) {
      return { tanggal: geserHari(r.geser), teks: buang(teks, cocok) };
    }
  }

  // Tanggal numerik: 7/12, 05-12-2026, 7.12.2026
  const polaNumerik = [
    /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
    /\b(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?\b/,
    // titik hanya dipakai bila tahunnya jelas, supaya "susu 2.5" tidak jadi tanggal
    /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/,
  ];
  for (const pola of polaNumerik) {
    const cocok = teks.match(pola);
    if (!cocok) continue;
    const hari = Number(cocok[1]);
    const bulan = Number(cocok[2]);
    let tahun = cocok[3] ? Number(cocok[3]) : new Date().getFullYear();
    if (tahun < 100) tahun += 2000;
    if (hari >= 1 && hari <= 31 && bulan >= 1 && bulan <= 12) {
      return {
        tanggal: formatTanggal(new Date(tahun, bulan - 1, hari)),
        teks: buang(teks, cocok),
      };
    }
  }

  // 5 desember / 5 des 2026
  const namaBulan = Object.keys(NAMA_BULAN)
    .sort((a, b) => b.length - a.length)
    .join("|");
  const polaNama = new RegExp(`\\b(\\d{1,2})\\s+(${namaBulan})\\b(?:\\s+(\\d{4}))?`, "i");
  const nama = teks.match(polaNama);
  if (nama) {
    const hari = Number(nama[1]);
    const bulan = NAMA_BULAN[nama[2].toLowerCase()];
    const tahun = nama[3] ? Number(nama[3]) : new Date().getFullYear();
    if (bulan && hari >= 1 && hari <= 31) {
      return {
        tanggal: formatTanggal(new Date(tahun, bulan - 1, hari)),
        teks: buang(teks, nama),
      };
    }
  }

  // "tanggal 5" / "tgl 5" -> bulan berjalan
  const polaTgl = teks.match(/\b(?:tanggal|tgl)\s+(\d{1,2})\b(?!\s*(?:rb|ribu|k|jt|juta)\b)/i);
  if (polaTgl) {
    const hari = Number(polaTgl[1]);
    if (hari >= 1 && hari <= 31) {
      const sekarang = new Date();
      return {
        tanggal: formatTanggal(new Date(sekarang.getFullYear(), sekarang.getMonth(), hari)),
        teks: buang(teks, polaTgl),
      };
    }
  }

  return { tanggal: formatTanggal(new Date()), teks };
}

function cariJumlah(teksAwal: string): { jumlah: number | null; teks: string } {
  let teks = teksAwal;

  // Rp10.000 / IDR 10.000 / rp. 10rb
  const denganMataUang = teks.match(
    /\b(?:rp|idr)\.?\s*([\d][\d.,]*)\s*(rb|ribu|k|jt|juta)?\b/i,
  );
  if (denganMataUang) {
    const angka = parseAngka(denganMataUang[1]);
    if (Number.isFinite(angka)) {
      return {
        jumlah: Math.round(angka * pengali(denganMataUang[2])),
        teks: buang(teks, denganMataUang),
      };
    }
  }

  // 10rb / 50 ribu / 2jt / 30k
  const denganSatuan = teks.match(/\b([\d][\d.,]*)\s*(rb|ribu|k|jt|juta)\b/i);
  if (denganSatuan) {
    const angka = parseAngka(denganSatuan[1]);
    if (Number.isFinite(angka)) {
      return {
        jumlah: Math.round(angka * pengali(denganSatuan[2])),
        teks: buang(teks, denganSatuan),
      };
    }
  }

  /**
   * Angka polos. Dua penyaring:
   * - angka yang diikuti kata satuan ("2 bungkus", "3 hari") bukan nominal;
   * - angka kecil (< 100) hampir selalu jumlah barang, bukan harga.
   * Dari sisanya diambil yang terbesar.
   */
  const kandidat: { potongan: string; nilai: number; index: number }[] = [];
  for (const cocok of teks.matchAll(/\b\d[\d.,]*\b/g)) {
    const index = cocok.index ?? 0;
    const setelah = teks.slice(index + cocok[0].length);
    if (POLA_SATUAN.test(setelah)) continue;

    const nilai = parseAngka(cocok[0]);
    if (!Number.isFinite(nilai) || nilai < BATAS_NOMINAL_POLOS) continue;
    kandidat.push({ potongan: cocok[0], nilai, index });
  }

  if (kandidat.length === 0) return { jumlah: null, teks };

  const terpilih = kandidat.reduce((a, b) => (b.nilai > a.nilai ? b : a));
  teks = `${teks.slice(0, terpilih.index)} ${teks.slice(terpilih.index + terpilih.potongan.length)}`;

  return { jumlah: Math.round(terpilih.nilai), teks };
}

function cariKategori(teks: string): string {
  const kecil = teks.toLowerCase();
  for (const { kategori, kata } of KAMUS_KATEGORI) {
    for (const k of kata) {
      if (new RegExp(`\\b${escapeRegex(k)}\\b`).test(kecil)) return kategori;
    }
  }
  return "Lainnya";
}

function rapikanKeterangan(teks: string) {
  let hasil = teks
    .replace(/\b(sebesar|seharga|senilai|untuk|buat|dengan harga|rupiah|saja)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:\-–—.]+|[\s,;:\-–—.]+$/g, "")
    .trim();

  if (!hasil) return "";
  hasil = hasil.charAt(0).toUpperCase() + hasil.slice(1);
  return hasil;
}

export function parseKalimat(masukan: string): HasilParse {
  const awal = (masukan ?? "").replace(/\s+/g, " ").trim();

  if (!awal) {
    return {
      tanggal: formatTanggal(new Date()),
      keterangan: "",
      kategori: "Lainnya",
      jumlah: null,
    };
  }

  const { tanggal, teks: tanpaTanggal } = cariTanggal(awal);
  const { jumlah, teks: tanpaJumlah } = cariJumlah(tanpaTanggal);

  return {
    tanggal,
    keterangan: rapikanKeterangan(tanpaJumlah),
    kategori: cariKategori(tanpaJumlah),
    jumlah,
  };
}
