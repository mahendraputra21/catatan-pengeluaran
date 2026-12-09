/**
 * Membaca file CSV hasil ekspor (atau buatan Excel) menjadi daftar pengeluaran.
 * Tidak ada library tambahan: pemisah, tanda kutip, dan baris baru ditangani sendiri.
 */

export type BarisImpor = {
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
  kategori: string;
  jumlah: number;
};

export type GalatBaris = {
  baris: number; // nomor baris di file, judul = baris 1
  alasan: string;
};

export type HasilBacaImpor = {
  baris: BarisImpor[];
  galat: GalatBaris[];
  /** Jumlah baris data yang dibaca, termasuk yang gagal. */
  jumlahData: number;
};

export const BATAS_BARIS = 5000;
export const BATAS_BYTE = 2 * 1024 * 1024;
export const MAKS_GALAT = 20;

/** Pemisah yang paling banyak muncul di baris pertama. */
function pilihPemisah(teks: string) {
  const awal = teks.replace(/^\uFEFF/, "");
  const akhir = awal.search(/\r?\n/);
  const contoh = akhir === -1 ? awal : awal.slice(0, akhir);
  const titikKoma = (contoh.match(/;/g) ?? []).length;
  const koma = (contoh.match(/,/g) ?? []).length;
  return titikKoma >= koma ? ";" : ",";
}

/** Pecah teks menjadi baris dan sel, dengan dukungan tanda kutip ganda. */
function bacaSel(teks: string, pemisah: string): string[][] {
  const hasil: string[][] = [];
  let baris: string[] = [];
  let sel = "";
  let dalamKutip = false;

  for (let i = 0; i < teks.length; i++) {
    const huruf = teks[i];

    if (dalamKutip) {
      if (huruf === '"') {
        if (teks[i + 1] === '"') {
          sel += '"';
          i++;
        } else {
          dalamKutip = false;
        }
      } else {
        sel += huruf;
      }
      continue;
    }

    if (huruf === '"') {
      dalamKutip = true;
    } else if (huruf === pemisah) {
      baris.push(sel);
      sel = "";
    } else if (huruf === "\n" || huruf === "\r") {
      if (huruf === "\r" && teks[i + 1] === "\n") i++;
      baris.push(sel);
      hasil.push(baris);
      baris = [];
      sel = "";
    } else {
      sel += huruf;
    }
  }

  if (sel !== "" || baris.length > 0) {
    baris.push(sel);
    hasil.push(baris);
  }
  return hasil;
}

function kunciJudul(sel: string) {
  return sel
    .replace(/^\uFEFF/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const JUDUL_TANGGAL = ["tanggal", "date", "tgl"];
const JUDUL_KETERANGAN = ["keterangan", "uraian", "catatan", "description", "note", "keterangannya"];
const JUDUL_KATEGORI = ["kategori", "category"];
const JUDUL_JUMLAH = ["jumlah", "nominal", "amount", "harga", "total", "pengeluaran"];

function cariKolom(judul: string[], daftar: string[]) {
  return judul.findIndex((j) => daftar.includes(j));
}

/** Terima 2026-12-08, 08/12/2026, 8-12-26, 2026/12/08, dan bentuk dengan jam di belakang. */
export function bacaTanggal(teks: string): string | null {
  const t = teks.trim();
  if (!t) return null;

  const iso = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) {
    const tahun = Number(iso[1]);
    const bulan = Number(iso[2]);
    const hari = Number(iso[3]);
    return bikinTanggal(tahun, bulan, hari);
  }

  const lokal = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (lokal) {
    const hari = Number(lokal[1]);
    const bulan = Number(lokal[2]);
    let tahun = Number(lokal[3]);
    if (tahun < 100) tahun += 2000;
    return bikinTanggal(tahun, bulan, hari);
  }

  return null;
}

function bikinTanggal(tahun: number, bulan: number, hari: number) {
  if (bulan < 1 || bulan > 12 || hari < 1 || hari > 31) return null;
  const d = new Date(tahun, bulan - 1, hari);
  if (d.getFullYear() !== tahun || d.getMonth() !== bulan - 1 || d.getDate() !== hari) return null;
  return `${String(tahun).padStart(4, "0")}-${String(bulan).padStart(2, "0")}-${String(hari).padStart(2, "0")}`;
}

/** Terima "Rp10.000", "10.000,50", "10,000", " 25000 ". */
export function bacaJumlah(teks: string): number | null {
  let t = teks
    .replace(/rp\.?/gi, "")
    .replace(/idr/gi, "")
    .replace(/[\s_]/g, "")
    .trim();
  if (!t) return null;

  if (t.includes(".") && t.includes(",")) {
    // 10.000,50 -> titik ribuan, koma desimal
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (t.includes(",")) {
    // 10.000,50 sudah ditangani; sisanya: 10,000 (ribuan) atau 10,5 (desimal)
    t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
  } else {
    const titik = (t.match(/\./g) ?? []).length;
    if (titik > 1 || /\.\d{3}$/.test(t)) t = t.replace(/\./g, "");
  }

  const angka = Number(t);
  if (!Number.isFinite(angka) || angka <= 0) return null;
  return Math.round(angka);
}

/**
 * Baca seluruh isi CSV. Kalau file tidak punya judul kolom yang dikenali,
 * fungsi ini melempar Error berisi pesan yang bisa dibaca pengguna.
 */
export function bacaCsvImpor(teks: string): HasilBacaImpor {
  const bersih = teks.replace(/^\uFEFF/, "");
  if (!bersih.trim()) {
    throw new Error("File CSV kosong. Pilih file yang ada isinya.");
  }

  const semua = bacaSel(bersih, pilihPemisah(bersih));
  const indeksJudul = semua.findIndex((b) => b.some((sel) => sel.trim() !== ""));
  if (indeksJudul === -1) {
    throw new Error("File CSV tidak berisi data.");
  }

  const judul = semua[indeksJudul].map(kunciJudul);
  const kolomTanggal = cariKolom(judul, JUDUL_TANGGAL);
  const kolomKeterangan = cariKolom(judul, JUDUL_KETERANGAN);
  const kolomKategori = cariKolom(judul, JUDUL_KATEGORI);
  const kolomJumlah = cariKolom(judul, JUDUL_JUMLAH);

  if (kolomTanggal === -1 || kolomKeterangan === -1 || kolomJumlah === -1) {
    throw new Error(
      "Judul kolom tidak lengkap. File harus punya kolom Tanggal, Keterangan, dan Jumlah. Kolom Kategori pilihan.",
    );
  }

  const baris: BarisImpor[] = [];
  const galat: GalatBaris[] = [];
  let jumlahData = 0;

  for (let i = indeksJudul + 1; i < semua.length; i++) {
    const sel = semua[i];
    if (sel.every((s) => s.trim() === "")) continue;

    jumlahData++;
    if (jumlahData > BATAS_BARIS) {
      throw new Error(`File terlalu besar. Maksimal ${BATAS_BARIS} baris sekali impor.`);
    }

    const nomor = i + 1;
    const tanggal = bacaTanggal(sel[kolomTanggal] ?? "");
    const keterangan = (sel[kolomKeterangan] ?? "").replace(/\s+/g, " ").trim();
    const jumlah = bacaJumlah(sel[kolomJumlah] ?? "");
    const kategoriMentah = kolomKategori === -1 ? "" : (sel[kolomKategori] ?? "");
    const kategori = kategoriMentah.replace(/\s+/g, " ").trim().slice(0, 40) || "Lainnya";

    if (!keterangan) {
      galat.push({ baris: nomor, alasan: "Keterangan kosong." });
      continue;
    }
    if (!tanggal) {
      galat.push({ baris: nomor, alasan: `Tanggal tidak dikenali: "${sel[kolomTanggal] ?? ""}".` });
      continue;
    }
    if (jumlah === null) {
      galat.push({ baris: nomor, alasan: `Jumlah tidak dikenali: "${sel[kolomJumlah] ?? ""}".` });
      continue;
    }

    baris.push({ tanggal, keterangan, kategori, jumlah });
  }

  return { baris, galat: galat.slice(0, MAKS_GALAT), jumlahData };
}

/** Kunci untuk mengenali catatan yang sama, supaya impor dua kali tidak menggandakan data. */
export function kunciCatatan(d: BarisImpor) {
  return [
    d.tanggal,
    d.keterangan.toLowerCase().replace(/\s+/g, " ").trim(),
    d.kategori.toLowerCase().trim(),
    d.jumlah,
  ].join("|");
}
