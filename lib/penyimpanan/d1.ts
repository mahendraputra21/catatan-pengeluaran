import type { InputPengeluaran, Pengeluaran, Penyimpanan } from "./jenis";

const KOLOM = "id, tanggal, keterangan, kategori, jumlah, sumber, dibuat";

/**
 * Tipe seminimal mungkin untuk D1, supaya proyek tidak perlu memasang
 * @cloudflare/workers-types hanya demi beberapa fungsi ini.
 */
type Pernyataan = {
  bind(...nilai: unknown[]): Pernyataan;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
type Basis = {
  prepare(sql: string): Pernyataan;
  batch(daftar: Pernyataan[]): Promise<unknown>;
};

async function basis(): Promise<Basis> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const { env } = await getCloudflareContext({ async: true });
  const db = (env as { DB?: Basis }).DB;
  if (!db) throw new Error("Basis data D1 (DB) belum terpasang di situs ini.");
  return db;
}

/** Tabel dibuat sekali per instance Worker, bukan setiap permintaan. */
let siap: Promise<Basis> | null = null;

function siapkan() {
  siap ??= (async () => {
    const db = await basis();
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS pengeluaran (
        id         TEXT    PRIMARY KEY,
        tanggal    TEXT    NOT NULL,
        keterangan TEXT    NOT NULL,
        kategori   TEXT    NOT NULL,
        jumlah     INTEGER NOT NULL CHECK (jumlah > 0),
        sumber     TEXT    NOT NULL DEFAULT 'teks',
        dibuat     TEXT    NOT NULL
      )`),
      db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_pengeluaran_tanggal ON pengeluaran (tanggal DESC)",
      ),
    ]);
    return db;
  })();
  return siap;
}

const catatan: Penyimpanan = {
  async ambilSemua() {
    const db = await siapkan();
    const { results } = await db
      .prepare(`SELECT ${KOLOM} FROM pengeluaran ORDER BY tanggal DESC, dibuat DESC`)
      .all<Pengeluaran>();
    return results;
  },

  async tambah(input: InputPengeluaran) {
    const db = await siapkan();
    const data: Pengeluaran = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...input,
      sumber: "teks",
      dibuat: new Date().toISOString(),
    };

    await db
      .prepare(
        `INSERT INTO pengeluaran (${KOLOM})
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        data.id,
        data.tanggal,
        data.keterangan,
        data.kategori,
        data.jumlah,
        data.sumber,
        data.dibuat,
      )
      .run();

    return data;
  },

  async ubah(id: string, input: InputPengeluaran) {
    const db = await siapkan();
    const hasil = await db
      .prepare(
        `UPDATE pengeluaran
            SET tanggal = ?, keterangan = ?, kategori = ?, jumlah = ?
          WHERE id = ?`,
      )
      .bind(input.tanggal, input.keterangan, input.kategori, input.jumlah, id)
      .run();

    if (!hasil.meta?.changes) return null;

    return db
      .prepare(`SELECT ${KOLOM} FROM pengeluaran WHERE id = ?`)
      .bind(id)
      .first<Pengeluaran>();
  },

  async hapus(id: string) {
    const db = await siapkan();
    const hasil = await db.prepare("DELETE FROM pengeluaran WHERE id = ?").bind(id).run();
    return (hasil.meta?.changes ?? 0) > 0;
  },
};

export { catatan as d1Penyimpanan };
