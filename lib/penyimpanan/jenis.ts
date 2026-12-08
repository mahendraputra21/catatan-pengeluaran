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
};

export interface Penyimpanan {
  ambilSemua(): Promise<Pengeluaran[]>;
  tambah(input: InputPengeluaran): Promise<Pengeluaran>;
  /** null kalau catatan dengan id itu tidak ada */
  ubah(id: string, input: InputPengeluaran): Promise<Pengeluaran | null>;
  /** true kalau benar-benar ada satu baris yang terhapus */
  hapus(id: string): Promise<boolean>;
}
