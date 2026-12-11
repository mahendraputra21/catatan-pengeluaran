import { NextResponse } from "next/server";
import { KATEGORI_CADANGAN, KATEGORI_DEFAULT } from "@/lib/penyimpanan/jenis";

export const runtime = "nodejs";

const BATAS_BASE64 = 6 * 1024 * 1024; // ~4.5 MB gambar
const TIPE_DIIZINKAN = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

type HasilScan = {
  tanggal: string;
  keterangan: string;
  kategori: string;
  jumlah: number;
  ringkasanItem?: string;
};

async function ambilApiKey(): Promise<string> {
  const dariEnv = process.env.GEMINI_API_KEY?.trim();
  if (dariEnv) return dariEnv;

  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    const kunciCf = (env as { GEMINI_API_KEY?: string }).GEMINI_API_KEY?.trim();
    if (kunciCf) return kunciCf;
  } catch {
    // Abaikan kalau sedang berjalan di Node lokal tanpa konteks Cloudflare.
  }

  return "";
}

function tanggalSekarang(): string {
  return new Date().toISOString().slice(0, 10);
}

function bersihkanJson(teks: string): string {
  const trimmed = teks.trim();
  if (trimmed.startsWith("```")) {
    return trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  return trimmed;
}

export async function POST(request: Request) {
  const apiKey = await ambilApiKey();
  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        pesan: "GEMINI_API_KEY belum diatur di server/environment.",
      },
      { status: 500 },
    );
  }

  let body: Record<string, unknown>;
  try {
    const mentah = (await request.json()) as unknown;
    if (typeof mentah !== "object" || mentah === null || Array.isArray(mentah)) {
      return NextResponse.json(
        { ok: false, pesan: "Data permintaan tidak valid." },
        { status: 400 },
      );
    }
    body = mentah as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, pesan: "Data permintaan tidak bisa dibaca." },
      { status: 400 },
    );
  }

  const gambarBase64 = String(body.gambarBase64 ?? "").trim();
  const mimeType = String(body.mimeType ?? "image/jpeg").trim().toLowerCase();
  const tanggalDefault = /^\d{4}-\d{2}-\d{2}$/.test(String(body.tanggalHariIni ?? ""))
    ? String(body.tanggalHariIni)
    : tanggalSekarang();

  const kategoriDaftar = Array.isArray(body.kategoriDaftar)
    ? body.kategoriDaftar.map((k) => String(k).trim()).filter(Boolean)
    : [...KATEGORI_DEFAULT];
  if (kategoriDaftar.length === 0) kategoriDaftar.push(KATEGORI_CADANGAN);

  if (!gambarBase64) {
    return NextResponse.json({ ok: false, pesan: "Gambar struk belum dipilih." }, { status: 400 });
  }
  if (!TIPE_DIIZINKAN.has(mimeType)) {
    return NextResponse.json(
      { ok: false, pesan: "Format gambar harus JPG, PNG, WebP, atau HEIC." },
      { status: 400 },
    );
  }
  if (gambarBase64.length > BATAS_BASE64) {
    return NextResponse.json(
      { ok: false, pesan: "Ukuran gambar terlalu besar. Maksimal sekitar 4 MB." },
      { status: 400 },
    );
  }

  const instruksi = [
    "Kamu adalah asisten pencatat pengeluaran.",
    "Ekstrak informasi transaksi dari foto struk belanja/pembayaran ini.",
    `Pilih satu kategori yang paling sesuai HANYA dari daftar berikut: ${kategoriDaftar.join(", ")}. Jika ragu, pilih "${KATEGORI_CADANGAN}".`,
    `Jika tanggal tidak terlihat jelas pada struk, gunakan "${tanggalDefault}".`,
    "Balas HANYA dalam JSON valid dengan struktur:",
    "{",
    '  "tanggal": "YYYY-MM-DD",',
    '  "keterangan": "Nama toko/merchant dan ringkasan singkat belanja (maks 60 karakter)",',
    '  "kategori": "Salah satu dari daftar kategori",',
    '  "jumlah": 0,',
    '  "ringkasanItem": "Daftar singkat item yang dibeli (opsional)"',
    "}",
    "Aturan jumlah: angka bulat positif total pembayaran akhir dalam Rupiah (tanpa Rp, titik, atau koma). Jika bukan struk atau total tidak terbaca sama sekali, isi jumlah dengan 0.",
  ].join("\n");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: instruksi },
                { inline_data: { mime_type: mimeType, data: gambarBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      },
    );

    if (!res.ok) {
      const detail = await res.text();
      console.error("[scan-struk] Gemini API error:", res.status, detail);
      return NextResponse.json(
        { ok: false, pesan: "Gagal membaca struk lewat Gemini API. Cek API key atau coba lagi." },
        { status: 502 },
      );
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const teks = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!teks) {
      return NextResponse.json(
        { ok: false, pesan: "Gemini tidak mengembalikan hasil pembacaan struk." },
        { status: 502 },
      );
    }

    const hasil = JSON.parse(bersihkanJson(teks)) as Partial<HasilScan>;
    const jumlah = Math.round(Number(hasil.jumlah ?? 0));
    if (!Number.isFinite(jumlah) || jumlah <= 0) {
      return NextResponse.json(
        { ok: false, pesan: "Total pembayaran tidak terbaca di gambar ini. Coba foto lebih jelas." },
        { status: 422 },
      );
    }

    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(String(hasil.tanggal ?? ""))
      ? String(hasil.tanggal)
      : tanggalDefault;

    const keterangan = String(hasil.keterangan ?? "").trim() || "Belanja (scan struk)";

    const kategoriCocok =
      kategoriDaftar.find((k) => k.toLowerCase() === String(hasil.kategori ?? "").trim().toLowerCase()) ??
      (kategoriDaftar.includes(KATEGORI_CADANGAN) ? KATEGORI_CADANGAN : kategoriDaftar[0]);

    const ringkasanItem = String(hasil.ringkasanItem ?? "").trim();

    return NextResponse.json({
      ok: true,
      data: {
        tanggal,
        keterangan,
        kategori: kategoriCocok,
        jumlah,
        ...(ringkasanItem ? { ringkasanItem } : {}),
      } satisfies HasilScan,
    });
  } catch (error) {
    console.error("[scan-struk] gagal memproses:", error);
    return NextResponse.json(
      { ok: false, pesan: "Terjadi kesalahan saat membaca struk." },
      { status: 500 },
    );
  }
}
