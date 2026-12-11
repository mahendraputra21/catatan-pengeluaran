import { NextResponse } from "next/server";
import { penyimpanan } from "@/lib/penyimpanan";
import { pesanRamah } from "@/lib/pesan-error";
import { cekSesi } from "@/lib/sesi";
import {
  BATAS_BYTE,
  MAKS_GALAT,
  bacaCsvImpor,
  kunciCatatan,
  type BarisImpor,
} from "@/lib/csv-impor";

export const runtime = "nodejs";

type Ringkasan = {
  ditambah: number;
  dobel: number;
  galat: { baris: number; alasan: string }[];
  galatLain: number;
  kategoriBaru: string[];
};

/** Isi file bisa dikirim sebagai teks biasa atau sebagai JSON { csv: "..." }. */
async function bacaTeks(request: Request): Promise<string> {
  const tipe = request.headers.get("content-type") ?? "";
  if (tipe.includes("application/json")) {
    try {
      const isi = (await request.json()) as { csv?: unknown };
      return typeof isi.csv === "string" ? isi.csv : "";
    } catch {
      return "";
    }
  }
  return request.text();
}

export async function POST(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  const teks = await bacaTeks(request);

  if (!teks.trim()) {
    return NextResponse.json(
      { ok: false, pesan: "File CSV kosong atau tidak bisa dibaca." },
      { status: 400 },
    );
  }
  if (new TextEncoder().encode(teks).length > BATAS_BYTE) {
    return NextResponse.json(
      { ok: false, pesan: "File terlalu besar. Maksimal 2 MB sekali impor." },
      { status: 413 },
    );
  }

  let hasil;
  try {
    hasil = bacaCsvImpor(teks);
  } catch (error) {
    const pesan = error instanceof Error ? error.message : "File CSV tidak bisa dibaca.";
    return NextResponse.json({ ok: false, pesan }, { status: 400 });
  }

  try {
    const simpan = await penyimpanan();
    const [ada, kategoriAda] = await Promise.all([simpan.ambilSemua(), simpan.ambilKategori()]);
    const dikenal = new Set(ada.map((d) => kunciCatatan(d)));

    const baru: BarisImpor[] = [];
    let dobel = 0;
    for (const d of hasil.baris) {
      const kunci = kunciCatatan(d);
      if (dikenal.has(kunci)) {
        dobel++;
        continue;
      }
      dikenal.add(kunci);
      baru.push(d);
    }

    // Nama kategori yang belum ada ikut dibuat, supaya tidak jatuh ke "Lainnya".
    const tersedia = new Set(kategoriAda);
    const kategoriBaru: string[] = [];
    for (const d of baru) {
      const nama = d.kategori.trim().slice(0, 40) || "Lainnya";
      if (tersedia.has(nama)) continue;
      await simpan.tambahKategori(nama);
      tersedia.add(nama);
      kategoriBaru.push(nama);
    }

    if (baru.length > 0) {
      await simpan.tambahBanyak(baru);
    }

    // Baris yang tidak masuk catatan terdiri dari yang gagal diperiksa dan sisanya.
    const jumlahGagal = hasil.jumlahData - hasil.baris.length;
    const ringkasan: Ringkasan = {
      ditambah: baru.length,
      dobel,
      galat: hasil.galat.slice(0, MAKS_GALAT),
      galatLain: Math.max(0, jumlahGagal - hasil.galat.length),
      kategoriBaru,
    };

    return NextResponse.json({ ok: true, data: ringkasan });
  } catch (error) {
    console.error("[impor] gagal menyimpan hasil impor:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}
