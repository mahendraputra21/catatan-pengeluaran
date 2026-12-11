/** Bentuk data dan kontrak penyimpanan. Tidak ada ketergantungan ke server di sini. */

export type Pengeluaran = {
  id: string;
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
  kategori: string;
  jumlah: number;
  sumber: string; // "teks" sekarang; nanti "foto" untuk struk
  dibuat: string; // ISO
};

export type InputPengeluaran = {
  tanggal: string;
  keterangan: string;
  kategori: string;
  jumlah: number;
  sumber?: "teks" | "foto" | string;
};

/** Kategori bawaan saat aplikasi pertama kali dipakai. */
export const KATEGORI_DEFAULT = [
  "Makan & Minum",
  "Transportasi",
  "Belanja",
  "Tagihan",
  "Kesehatan",
  "Hiburan",
  "Lainnya",
];

/** Kategori tempat catatan dipindahkan kalau kategorinya dihapus. */
export const KATEGORI_CADANGAN = "Lainnya";

export interface Penyimpanan {
  ambilSemua(): Promise<Pengeluaran[]>;
  tambah(input: InputPengeluaran): Promise<Pengeluaran>;
  /** Simpan banyak catatan sekaligus, dipakai fitur impor CSV. */
  tambahBanyak(input: InputPengeluaran[]): Promise<Pengeluaran[]>;
  /** null kalau catatan dengan id itu tidak ada */
  ubah(id: string, input: InputPengeluaran): Promise<Pengeluaran | null>;
  /** true kalau benar-benar ada satu baris yang terhapus */
  hapus(id: string): Promise<boolean>;

  /** Nama kategori yang tersedia, urut sesuai urutan dibuat. */
  ambilKategori(): Promise<string[]>;
  tambahKategori(nama: string): Promise<string[]>;
  /** Ikut mengganti kategori pada catatan lama. */
  gantiNamaKategori(lama: string, baru: string): Promise<string[]>;
  /** Catatan dengan kategori ini dipindahkan ke "Lainnya". */
  hapusKategori(nama: string): Promise<string[]>;
}
