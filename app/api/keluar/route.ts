import { NextResponse } from "next/server";
import { NAMA_COOKIE } from "@/lib/sesi";

export const runtime = "nodejs";

/** Hapus cookie sesi, jadi halaman terkunci lagi. */
export async function POST() {
  const jawaban = NextResponse.json({ ok: true });
  jawaban.cookies.set(NAMA_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: process.env.NODE_ENV === "production",
  });
  return jawaban;
}
