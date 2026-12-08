import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { InputPengeluaran, Pengeluaran, Penyimpanan } from "./jenis";

const KOLOM = "id, tanggal, keterangan, kategori, jumlah, sumber, dibuat";

let basis: Database.Database | null = null;

function buka() {
  if (basis) return basis;

  const dipilih = process.env.SQLITE_PATH?.trim();
  const berkas = dipilih
    ? path.resolve(dipilih)
    : path.join(process.cwd(), "data", "pengeluaran.db");
  mkdirSync(path.dirname(berkas), { recursive: true });

  const db = new Database(berkas);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS pengeluaran (
      id         TEXT    PRIMARY KEY,
      tanggal    TEXT    NOT NULL,
      keterangan TEXT    NOT NULL,
      kategori   TEXT    NOT NULL,
      jumlah     INTEGER NOT NULL CHECK (jumlah > 0),
      sumber     TEXT    NOT NULL DEFAULT 'teks',
      dibuat     TEXT    NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pengeluaran_tanggal ON pengeluaran (tanggal DESC);
  `);

  basis = db;
  return db;
}

export const sqlitePenyimpanan: Penyimpanan = {
  async ambilSemua() {
    return buka()
      .prepare(`SELECT ${KOLOM} FROM pengeluaran ORDER BY tanggal DESC, dibuat DESC`)
      .all() as Pengeluaran[];
  },

  async tambah(input: InputPengeluaran) {
    const data: Pengeluaran = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ...input,
      sumber: "teks",
      dibuat: new Date().toISOString(),
    };

    buka()
      .prepare(
        `INSERT INTO pengeluaran (${KOLOM})
         VALUES (@id, @tanggal, @keterangan, @kategori, @jumlah, @sumber, @dibuat)`,
      )
      .run(data);

    return data;
  },

  async ubah(id: string, input: InputPengeluaran) {
    const db = buka();
    const hasil = db
      .prepare(
        `UPDATE pengeluaran
            SET tanggal = @tanggal,
                keterangan = @keterangan,
                kategori = @kategori,
                jumlah = @jumlah
          WHERE id = @id`,
      )
      .run({ id, ...input });

    if (hasil.changes === 0) return null;

    return db
      .prepare(`SELECT ${KOLOM} FROM pengeluaran WHERE id = ?`)
      .get(id) as Pengeluaran;
  },

  async hapus(id: string) {
    return buka().prepare("DELETE FROM pengeluaran WHERE id = ?").run(id).changes > 0;
  },
};
