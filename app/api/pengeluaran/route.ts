import { NextResponse } from "next/server";
import { penyimpanan } from "@/lib/penyimpanan";
import { pesanRamah } from "@/lib/pesan-error";
import { cekSesi } from "@/lib/sesi";

export const runtime = "nodejs";

type HasilValidasi =
  | { ok: true; id: string; isi: { tanggal: string; keterangan: string; kategori: string; jumlah: number; sumber?: "teks" | "foto" } }
  | { ok: false; jawaban: NextResponse };

/** Aturan isian sama untuk catatan baru maupun yang disunting. */
function periksaIsian(mentah: unknown): HasilValidasi {
  // Tanpa pemeriksaan ini, body "null" akan melempar TypeError dan menjadi 500.
  if (typeof mentah !== "object" || mentah === null || Array.isArray(mentah)) {
    return {
      ok: false,
      jawaban: NextResponse.json(
        { ok: false, pesan: "Data yang dikirim harus berupa objek pengeluaran." },
        { status: 400 },
      ),
    };
  }

  const isi = mentah as Record<string, unknown>;
  const id = String(isi.id ?? "").trim();
  const keterangan = String(isi.keterangan ?? "").trim();
  const kategori = String(isi.kategori ?? "Lainnya").trim() || "Lainnya";
  const tanggal = String(isi.tanggal ?? "").trim();
  const jumlah = Number(isi.jumlah);

  if (!keterangan) {
    return {
      ok: false,
      jawaban: NextResponse.json({ ok: false, pesan: "Keterangan belum diisi." }, { status: 400 }),
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
    return {
      ok: false,
      jawaban: NextResponse.json(
        { ok: false, pesan: "Format tanggal tidak dikenali." },
        { status: 400 },
      ),
    };
  }
  if (!Number.isFinite(jumlah) || jumlah <= 0) {
    return {
      ok: false,
      jawaban: NextResponse.json(
        { ok: false, pesan: "Jumlah harus lebih dari 0." },
        { status: 400 },
      ),
    };
  }

  const sumber = isi.sumber === "foto" ? "foto" : "teks";

  return {
    ok: true,
    id,
    isi: { tanggal, keterangan, kategori, jumlah: Math.round(jumlah), sumber },
  };
}

async function bacaJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function GET(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  try {
    const simpan = await penyimpanan();
    const data = await simpan.ambilSemua();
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
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const mentah = await bacaJson(request);
  if (mentah === undefined) {
    return NextResponse.json(
      { ok: false, pesan: "Data yang dikirim tidak bisa dibaca." },
      { status: 400 },
    );
  }

  const periksa = periksaIsian(mentah);
  if (!periksa.ok) return periksa.jawaban;

  try {
    const simpan = await penyimpanan();
    const data = await simpan.tambah(periksa.isi);
    return NextResponse.json({ ok: true, data }, { status: 201 });
  } catch (error) {
    console.error("[pengeluaran] gagal menyimpan:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const mentah = await bacaJson(request);
  if (mentah === undefined) {
    return NextResponse.json(
      { ok: false, pesan: "Data yang dikirim tidak bisa dibaca." },
      { status: 400 },
    );
  }

  const periksa = periksaIsian(mentah);
  if (!periksa.ok) return periksa.jawaban;

  if (!periksa.id) {
    return NextResponse.json(
      { ok: false, pesan: "ID catatan tidak ada." },
      { status: 400 },
    );
  }

  try {
    const simpan = await penyimpanan();
    const data = await simpan.ubah(periksa.id, periksa.isi);
    if (!data) {
      return NextResponse.json(
        { ok: false, pesan: "Catatan itu sudah tidak ada." },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    console.error("[pengeluaran] gagal menyunting:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}

export async function DELETE(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json({ ok: false, pesan: "ID catatan tidak ada." }, { status: 400 });
  }

  try {
    const simpan = await penyimpanan();
    const terhapus = await simpan.hapus(id);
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
