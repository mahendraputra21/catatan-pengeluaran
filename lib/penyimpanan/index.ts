import type { Penyimpanan } from "./jenis";

export type { InputPengeluaran, Pengeluaran } from "./jenis";

/**
 * Satu-satunya pintu ke penyimpanan.
 *
 * - Di komputer sendiri: berkas SQLite (better-sqlite3), seperti sebelumnya.
 * - Di Cloudflare (hasil publish): D1, karena berkas dan modul native tidak ada di sana.
 *
 * Modulnya diimpor saat dipakai, jadi better-sqlite3 tidak ikut dimuat di Cloudflare.
 */
function diCloudflare() {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

let dipilih: Promise<Penyimpanan> | null = null;

export function penyimpanan(): Promise<Penyimpanan> {
  dipilih ??= diCloudflare()
    ? import("./d1").then((modul) => modul.d1Penyimpanan)
    : import("./sqlite").then((modul) => modul.sqlitePenyimpanan);
  return dipilih;
}
