import { NextResponse } from "next/server";
import { penyimpanan } from "@/lib/penyimpanan";
import { KATEGORI_CADANGAN } from "@/lib/penyimpanan/jenis";
import { pesanRamah } from "@/lib/pesan-error";
import { cekSesi } from "@/lib/sesi";

export const runtime = "nodejs";

const BATAS_PANJANG = 40;

function rapikan(nilai: unknown) {
  return String(nilai ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

async function bacaJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const isi = (await request.json()) as unknown;
    if (typeof isi !== "object" || isi === null || Array.isArray(isi)) return null;
    return isi as Record<string, unknown>;
  } catch {
    return null;
  }
}

function galat(pesan: string, status = 400) {
  return NextResponse.json({ ok: false, pesan }, { status });
}

/** Nama harus terisi, tidak kepanjangan, dan belum dipakai kategori lain. */
function periksaNama(nama: string, daftar: string[], kecuali?: string): string | null {
  if (!nama) return "Nama kategori belum diisi.";
  if (nama.length > BATAS_PANJANG) {
    return `Nama kategori maksimal ${BATAS_PANJANG} huruf.`;
  }
  const kecil = nama.toLowerCase();
  const bentrok = daftar.some((k) => k !== kecuali && k.toLowerCase() === kecil);
  if (bentrok) return `Kategori "${nama}" sudah ada.`;
  return null;
}

export async function GET(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  try {
    const simpan = await penyimpanan();
    const data = await simpan.ambilKategori();
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[kategori] gagal membaca daftar:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error), data: [] }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const isi = await bacaJson(request);
  if (!isi) return galat("Data yang dikirim tidak bisa dibaca.");

  try {
    const simpan = await penyimpanan();
    const daftar = await simpan.ambilKategori();
    const nama = rapikan(isi.nama);

    const salah = periksaNama(nama, daftar);
    if (salah) return galat(salah);

    const data = await simpan.tambahKategori(nama);
    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (error) {
    console.error("[kategori] gagal menambah:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const isi = await bacaJson(request);
  if (!isi) return galat("Data yang dikirim tidak bisa dibaca.");

  const lama = rapikan(isi.lama);
  const baru = rapikan(isi.baru);
  if (!lama) return galat("Kategori yang mau diganti namanya tidak disebutkan.");

  try {
    const simpan = await penyimpanan();
    const daftar = await simpan.ambilKategori();

    if (!daftar.includes(lama)) return galat("Kategori itu sudah tidak ada.", 404);

    const salah = periksaNama(baru, daftar, lama);
    if (salah) return galat(salah);

    const data = await simpan.gantiNamaKategori(lama, baru);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[kategori] gagal mengganti nama:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const nama = rapikan(new URL(request.url).searchParams.get("nama"));
  if (!nama) return galat("Kategori yang mau dihapus tidak disebutkan.");
  if (nama === KATEGORI_CADANGAN) {
    return galat(
      `Kategori "${KATEGORI_CADANGAN}" dipakai sebagai tempat cadangan, jadi tidak bisa dihapus. Ganti namanya saja kalau perlu.`,
    );
  }

  try {
    const simpan = await penyimpanan();
    const data = await simpan.hapusKategori(nama);
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[kategori] gagal menghapus:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}
