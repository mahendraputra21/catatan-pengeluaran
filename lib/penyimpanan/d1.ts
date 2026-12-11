import {
  KATEGORI_CADANGAN,
  KATEGORI_DEFAULT,
  type InputPengeluaran,
  type Pengeluaran,
  type Penyimpanan,
} from "./jenis";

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

/**
 * Daftar kategori yang tersedia. Nama kategori yang hanya muncul di catatan lama
 * ikut dimasukkan supaya tidak hilang dari pilihan.
 */
async function daftarKategori(db: Basis) {
  await db
    .prepare("INSERT OR IGNORE INTO kategori (nama) SELECT DISTINCT kategori FROM pengeluaran")
    .run();
  const { results } = await db
    .prepare("SELECT nama FROM kategori ORDER BY rowid")
    .all<{ nama: string }>();
  return results.map((b) => b.nama);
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
      db.prepare(
        "CREATE INDEX IF NOT EXISTS idx_pengeluaran_kategori ON pengeluaran (kategori)",
      ),
      db.prepare("CREATE TABLE IF NOT EXISTS kategori (nama TEXT PRIMARY KEY)"),
    ]);

    // Kategori bawaan hanya diisi kalau tabelnya masih kosong.
    const jumlah = await db
      .prepare("SELECT COUNT(*) AS n FROM kategori")
      .first<{ n: number }>();
    if (!jumlah || jumlah.n === 0) {
      await db.batch(
        KATEGORI_DEFAULT.map((nama) =>
          db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)").bind(nama),
        ),
      );
    }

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
      sumber: input.sumber === "foto" ? "foto" : "teks",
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

  async tambahBanyak(input: InputPengeluaran[]) {
    if (input.length === 0) return [];

    const db = await siapkan();
    const dasar = Date.now();
    const dibuat = new Date().toISOString();
    const data: Pengeluaran[] = input.map((isi, i) => ({
      id: `${dasar}-${i.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      ...isi,
      sumber: "impor",
      dibuat,
    }));

    // D1 membatasi jumlah perintah per batch; 50 aman dan tetap cepat.
    for (let mulai = 0; mulai < data.length; mulai += 50) {
      await db.batch(
        data.slice(mulai, mulai + 50).map((d) =>
          db
            .prepare(
              `INSERT INTO pengeluaran (${KOLOM})
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(d.id, d.tanggal, d.keterangan, d.kategori, d.jumlah, d.sumber, d.dibuat),
        ),
      );
    }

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

  async ambilKategori() {
    return daftarKategori(await siapkan());
  },

  async tambahKategori(nama: string) {
    const db = await siapkan();
    await db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)").bind(nama).run();
    return daftarKategori(db);
  },

  async gantiNamaKategori(lama: string, baru: string) {
    const db = await siapkan();
    await db.batch([
      db.prepare("UPDATE kategori SET nama = ? WHERE nama = ?").bind(baru, lama),
      db.prepare("UPDATE pengeluaran SET kategori = ? WHERE kategori = ?").bind(baru, lama),
    ]);
    return daftarKategori(db);
  },

  async hapusKategori(nama: string) {
    const db = await siapkan();
    await db.batch([
      db
        .prepare("UPDATE pengeluaran SET kategori = ? WHERE kategori = ?")
        .bind(KATEGORI_CADANGAN, nama),
      db.prepare("DELETE FROM kategori WHERE nama = ?").bind(nama),
      db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)").bind(KATEGORI_CADANGAN),
    ]);
    return daftarKategori(db);
  },
};

export { catatan as d1Penyimpanan };
