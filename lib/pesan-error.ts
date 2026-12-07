/** Terjemahkan error teknis menjadi kalimat yang bisa dimengerti pemilik aplikasi. */
export function pesanRamah(error: unknown): string {
  const teks = error instanceof Error ? error.message : String(error);

  if (teks.includes("SQLITE_BUSY") || teks.includes("database is locked")) {
    return "Database sedang dipakai permintaan lain. Tunggu sebentar lalu coba lagi.";
  }
  if (teks.includes("SQLITE_FULL") || teks.includes("ENOSPC")) {
    return "Ruang penyimpanan server penuh. Kosongkan sebagian ruang lalu coba lagi.";
  }
  if (
    teks.includes("SQLITE_READONLY") ||
    teks.includes("SQLITE_PERM") ||
    teks.includes("SQLITE_CANTOPEN") ||
    teks.includes("EACCES")
  ) {
    return "File database tidak bisa ditulis. Periksa izin folder data/ di server.";
  }
  if (teks.includes("SQLITE_CORRUPT") || teks.includes("SQLITE_NOTADB")) {
    return "File database rusak. Cadangkan lalu pindahkan file data/pengeluaran.db agar dibuat ulang.";
  }

  return "Terjadi kendala saat menyimpan atau membaca data. Detail teknisnya tercatat di log server.";
}
