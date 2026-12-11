import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  KATEGORI_CADANGAN,
  KATEGORI_DEFAULT,
  type InputPengeluaran,
  type Pengeluaran,
  type Penyimpanan,
} from "./jenis";

const KOLOM = "id, tanggal, keterangan, kategori, jumlah, sumber, dibuat";

let basis: Database.Database | null = null;

/**
 * Daftar kategori yang tersedia. Nama kategori yang hanya muncul di catatan lama
 * (misalnya dari hasil catat otomatis) ikut dimasukkan supaya tidak hilang dari pilihan.
 */
function daftarKategori(db: Database.Database) {
  db.prepare(
    "INSERT OR IGNORE INTO kategori (nama) SELECT DISTINCT kategori FROM pengeluaran",
  ).run();
  const baris = db.prepare("SELECT nama FROM kategori ORDER BY rowid").all() as {
    nama: string;
  }[];
  return baris.map((b) => b.nama);
}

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
    CREATE INDEX IF NOT EXISTS idx_pengeluaran_kategori ON pengeluaran (kategori);
    CREATE TABLE IF NOT EXISTS kategori (
      nama TEXT PRIMARY KEY
    );
  `);

  // Kategori bawaan hanya diisi kalau tabelnya masih kosong.
  const jumlah = db.prepare("SELECT COUNT(*) AS n FROM kategori").get() as { n: number };
  if (jumlah.n === 0) {
    const isi = db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)");
    db.transaction(() => {
      for (const nama of KATEGORI_DEFAULT) isi.run(nama);
    })();
  }
  daftarKategori(db);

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
      sumber: input.sumber === "foto" ? "foto" : "teks",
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

  async tambahBanyak(input: InputPengeluaran[]) {
    if (input.length === 0) return [];

    const db = buka();
    const dasar = Date.now();
    const data: Pengeluaran[] = input.map((isi, i) => ({
      id: `${dasar}-${i.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      ...isi,
      sumber: "impor",
      dibuat: new Date().toISOString(),
    }));

    const masukkan = db.prepare(
      `INSERT INTO pengeluaran (${KOLOM})
       VALUES (@id, @tanggal, @keterangan, @kategori, @jumlah, @sumber, @dibuat)`,
    );
    db.transaction(() => {
      for (const d of data) masukkan.run(d);
    })();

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

  async ambilKategori() {
    return daftarKategori(buka());
  },

  async tambahKategori(nama: string) {
    const db = buka();
    db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)").run(nama);
    return daftarKategori(db);
  },

  async gantiNamaKategori(lama: string, baru: string) {
    const db = buka();
    db.transaction(() => {
      db.prepare("UPDATE kategori SET nama = ? WHERE nama = ?").run(baru, lama);
      db.prepare("UPDATE pengeluaran SET kategori = ? WHERE kategori = ?").run(baru, lama);
    })();
    return daftarKategori(db);
  },

  async hapusKategori(nama: string) {
    const db = buka();
    db.transaction(() => {
      db.prepare("UPDATE pengeluaran SET kategori = ? WHERE kategori = ?").run(
        KATEGORI_CADANGAN,
        nama,
      );
      db.prepare("DELETE FROM kategori WHERE nama = ?").run(nama);
      db.prepare("INSERT OR IGNORE INTO kategori (nama) VALUES (?)").run(KATEGORI_CADANGAN);
    })();
    return daftarKategori(db);
  },
};
