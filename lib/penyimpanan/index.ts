import { sqlitePenyimpanan } from "./sqlite";
import type { Penyimpanan } from "./jenis";

export type { InputPengeluaran, Pengeluaran } from "./jenis";

/**
 * Satu-satunya pintu ke penyimpanan. Untuk pindah ke D1/Turso nanti,
 * cukup ganti baris ini dengan implementasi baru — API dan tampilan tidak berubah.
 */
export const penyimpanan: Penyimpanan = sqlitePenyimpanan;
