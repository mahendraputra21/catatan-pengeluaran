import { NextResponse } from "next/server";
import { penyimpanan } from "@/lib/penyimpanan";
import { pesanRamah } from "@/lib/pesan-error";

export const runtime = "nodejs";

export async function GET() {
  try {
    const data = await penyimpanan.ambilSemua();
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[pengeluaran] gagal membaca data:", error);
    return NextResponse.json(
      { ok: false, pesan: pesanRamah(error), data: [] },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  let mentah: unknown;
  try {
    mentah = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, pesan: "Data yang dikirim tidak bisa dibaca." },
      { status: 400 },
    );
  }

  // Tanpa pemeriksaan ini, body "null" akan melempar TypeError dan menjadi 500.
  if (typeof mentah !== "object" || mentah === null || Array.isArray(mentah)) {
    return NextResponse.json(
      { ok: false, pesan: "Data yang dikirim harus berupa objek pengeluaran." },
      { status: 400 },
    );
  }

  const isi = mentah as Record<string, unknown>;

  const keterangan = String(isi.keterangan ?? "").trim();
  const kategori = String(isi.kategori ?? "Lainnya").trim() || "Lainnya";
  const tanggal = String(isi.tanggal ?? "").trim();
  const jumlah = Number(isi.jumlah);

  if (!keterangan) {
    return NextResponse.json({ ok: false, pesan: "Keterangan belum diisi." }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
    return NextResponse.json({ ok: false, pesan: "Format tanggal tidak dikenali." }, { status: 400 });
  }
  if (!Number.isFinite(jumlah) || jumlah <= 0) {
    return NextResponse.json({ ok: false, pesan: "Jumlah harus lebih dari 0." }, { status: 400 });
  }

  try {
    const data = await penyimpanan.tambah({
      tanggal,
      keterangan,
      kategori,
      jumlah: Math.round(jumlah),
    });
    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (error) {
    console.error("[pengeluaran] gagal menyimpan:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json({ ok: false, pesan: "ID catatan tidak ada." }, { status: 400 });
  }

  try {
    const terhapus = await penyimpanan.hapus(id);
    if (!terhapus) {
      return NextResponse.json(
        { ok: false, pesan: "Catatan itu sudah tidak ada." },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[pengeluaran] gagal menghapus:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}
