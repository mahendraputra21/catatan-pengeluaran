import { NextResponse } from "next/server";
import {
  NAMA_COOKIE,
  PIN_DEV,
  UMUR_COOKIE,
  alamatIp,
  buatToken,
  catatSalah,
  lupakanSalah,
  menitTersisa,
  pinCocok,
  pinDevAktif,
  pinServer,
  sisaPercobaan,
  sudahMasuk,
} from "@/lib/sesi";

export const runtime = "nodejs";

/** Menjawab apakah PIN sudah diatur dan apakah cookie sesi masih sah. */
export async function GET(request: Request) {
  const pin = await pinServer();
  const devAktif = pin ? await pinDevAktif() : false;
  return NextResponse.json(
    {
      ok: true,
      terpasang: Boolean(pin),
      masuk: pin ? await sudahMasuk(request) : false,
      // Hanya terisi di mode lokal: halaman menampilkan catatan kecil.
      pinDev: devAktif ? PIN_DEV : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const pin = await pinServer();
  if (!pin) {
    return NextResponse.json(
      { ok: false, pesan: "PIN belum diatur di server. Isi APP_PIN dulu." },
      { status: 500 },
    );
  }

  const ip = alamatIp(request);
  if (sisaPercobaan(ip) === 0) {
    return NextResponse.json(
      {
        ok: false,
        pesan: `Terlalu banyak percobaan salah. Coba lagi dalam ${menitTersisa(ip)} menit.`,
      },
      { status: 429 },
    );
  }

  let isi: unknown;
  try {
    isi = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, pesan: "Data yang dikirim tidak bisa dibaca." },
      { status: 400 },
    );
  }

  const dikirim =
    typeof isi === "object" && isi !== null
      ? String((isi as { pin?: unknown }).pin ?? "").trim()
      : "";

  if (!dikirim) {
    return NextResponse.json({ ok: false, pesan: "PIN belum diisi." }, { status: 400 });
  }

  if (!pinCocok(pin, dikirim)) {
    const sisa = catatSalah(ip);
    return NextResponse.json(
      {
        ok: false,
        pesan:
          sisa > 0
            ? `PIN salah. Sisa percobaan ${sisa} kali.`
            : `PIN salah. Terlalu banyak percobaan, coba lagi dalam ${menitTersisa(ip)} menit.`,
      },
      { status: 401 },
    );
  }

  lupakanSalah(ip);

  const jawaban = NextResponse.json({ ok: true });
  jawaban.cookies.set(NAMA_COOKIE, await buatToken(pin), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: UMUR_COOKIE,
    secure: process.env.NODE_ENV === "production",
  });
  return jawaban;
}
