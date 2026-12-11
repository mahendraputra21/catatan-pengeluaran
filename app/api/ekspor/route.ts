import { NextResponse } from "next/server";
import { penyimpanan } from "@/lib/penyimpanan";
import { pesanRamah } from "@/lib/pesan-error";
import { cekSesi } from "@/lib/sesi";

export const runtime = "nodejs";

const KOLOM = ["Tanggal", "Keterangan", "Kategori", "Jumlah"] as const;

/**
 * Satu sel CSV. Tanda kutip dipakai kalau isinya mengandung pemisah, kutip,
 * atau baris baru; kutip di dalam teks digandakan sesuai aturan CSV.
 */
function sel(nilai: string | number) {
  const teks = String(nilai);
  return /[";\r\n]/.test(teks) ? `"${teks.replace(/"/g, '""')}"` : teks;
}

/** "2026-12-08" menurut jam Indonesia, untuk nama file. */
function tanggalHariIni() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
}

export async function GET(request: Request) {
  const terkunci = await cekSesi(request);
  if (terkunci) return terkunci;

  try {
    const simpan = await penyimpanan();
    const data = await simpan.ambilSemua();

    // Urut dari yang paling lama supaya enak dibaca sebagai riwayat di spreadsheet.
    const urut = [...data].sort((a, b) =>
      a.tanggal === b.tanggal ? a.id.localeCompare(b.id) : a.tanggal.localeCompare(b.tanggal),
    );

    const baris = [KOLOM.join(";")];
    for (const d of urut) {
      baris.push([sel(d.tanggal), sel(d.keterangan), sel(d.kategori), sel(d.jumlah)].join(";"));
    }

    // BOM di depan supaya Excel membaca huruf beraksen dengan benar.
    const isi = `\uFEFF${baris.join("\r\n")}\r\n`;

    return new NextResponse(isi, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pengeluaran-${tanggalHariIni()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[ekspor] gagal membuat CSV:", error);
    return NextResponse.json({ ok: false, pesan: pesanRamah(error) }, { status: 502 });
  }
}
