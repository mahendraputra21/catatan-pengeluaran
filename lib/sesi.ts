import { NextResponse } from "next/server";

/**
 * Pemeriksaan PIN di server. Hanya dipakai di route API, jangan di komponen client.
 *
 * PIN disimpan di environment server (APP_PIN), bukan di kode. Cookie sesi berisi
 * tanda tangan HMAC dari PIN itu, jadi kalau PIN diganti, semua sesi lama batal.
 */

export const NAMA_COOKIE = "cp_sesi";
export const UMUR_COOKIE = 60 * 60 * 24 * 30; // 30 hari, dalam detik

/**
 * PIN cadangan untuk mode lokal saja: dipakai kalau APP_PIN kosong dan
 * NODE_ENV bukan "production". Di production PIN ini tidak pernah aktif.
 */
export const PIN_DEV = "123456";

const MODE_LOKAL = process.env.NODE_ENV !== "production";

/** Batas percobaan PIN salah: 5 kali per 10 menit untuk satu alamat IP. */
const MAKS_SALAH = 5;
const JEDA_MS = 10 * 60 * 1000;

const encoder = new TextEncoder();

/** Ambil nilai environment: process.env dulu, lalu binding Cloudflare. */
async function envServer(nama: string): Promise<string> {
  const lokal = process.env[nama]?.trim();
  if (lokal) return lokal;

  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    const nilai = (env as Record<string, unknown>)[nama];
    return typeof nilai === "string" ? nilai.trim() : "";
  } catch {
    return "";
  }
}

/** PIN yang dipakai sekarang. String kosong berarti belum diatur. */
export async function pinServer(): Promise<string> {
  const pin = await envServer("APP_PIN");
  if (pin) return pin;
  return MODE_LOKAL ? PIN_DEV : "";
}

/** true kalau APP_PIN kosong dan aplikasi sedang jalan di mode lokal. */
export async function pinDevAktif(): Promise<boolean> {
  if (!MODE_LOKAL) return false;
  return !(await envServer("APP_PIN"));
}

function base64url(data: ArrayBuffer) {
  let teks = "";
  for (const b of new Uint8Array(data)) teks += String.fromCharCode(b);
  return btoa(teks).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Tanda tangan cookie: HMAC-SHA256 dari teks tetap, dengan PIN sebagai kunci. */
export async function buatToken(pin: string) {
  const kunci = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return base64url(await crypto.subtle.sign("HMAC", kunci, encoder.encode("sesi-v1")));
}

/** Bandingkan dua teks tanpa berhenti di huruf pertama yang berbeda. */
function samaAman(a: string, b: string) {
  if (a.length !== b.length) return false;
  let beda = 0;
  for (let i = 0; i < a.length; i += 1) beda |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return beda === 0;
}

/** PIN yang dikirim dari form cocok dengan PIN di server? */
export function pinCocok(pinAsli: string, dikirim: string) {
  return samaAman(pinAsli, dikirim);
}

function nilaiCookie(request: Request, nama: string) {
  for (const bagian of (request.headers.get("cookie") ?? "").split(";")) {
    const pisah = bagian.indexOf("=");
    if (pisah < 0) continue;
    if (bagian.slice(0, pisah).trim() !== nama) continue;
    return decodeURIComponent(bagian.slice(pisah + 1).trim());
  }
  return "";
}

/** true kalau permintaan ini membawa cookie sesi yang cocok dengan PIN sekarang. */
export async function sudahMasuk(request: Request) {
  const pin = await pinServer();
  if (!pin) return false;

  const token = nilaiCookie(request, NAMA_COOKIE);
  if (!token) return false;

  return samaAman(token, await buatToken(pin));
}

/** Balasan standar untuk permintaan tanpa sesi. */
export function jawabanTerkunci() {
  return NextResponse.json(
    { ok: false, pesan: "Sesi sudah berakhir. Masukkan PIN dulu." },
    { status: 401 },
  );
}

/** Pakai di awal setiap route API: hasilnya null kalau sesi sah. */
export async function cekSesi(request: Request): Promise<Response | null> {
  return (await sudahMasuk(request)) ? null : jawabanTerkunci();
}

/* ---------- Batas percobaan salah (disimpan di memori instance) ---------- */

const gagal = new Map<string, number[]>();

/** Alamat pemanggil, sedapat mungkin dari header Cloudflare. */
export function alamatIp(request: Request) {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;

  const diteruskan = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return diteruskan || "lokal";
}

/** Percobaan gagal yang masih dihitung (yang lebih tua dari 10 menit dibuang). */
function percobaanAktif(ip: string) {
  const batas = Date.now() - JEDA_MS;
  const baru = (gagal.get(ip) ?? []).filter((waktu) => waktu > batas);
  if (baru.length > 0) gagal.set(ip, baru);
  else gagal.delete(ip);
  return baru;
}

/** Sisa percobaan yang boleh. 0 berarti sedang diblokir. */
export function sisaPercobaan(ip: string) {
  return Math.max(0, MAKS_SALAH - percobaanAktif(ip).length);
}

/** Catat satu PIN salah. Hasilnya sisa percobaan setelah ini. */
export function catatSalah(ip: string) {
  const baru = [...percobaanAktif(ip), Date.now()];
  gagal.set(ip, baru);
  return Math.max(0, MAKS_SALAH - baru.length);
}

export function lupakanSalah(ip: string) {
  gagal.delete(ip);
}

/** Lama blokir yang tersisa, dalam menit, dibulatkan ke atas. */
export function menitTersisa(ip: string) {
  const daftar = percobaanAktif(ip);
  if (daftar.length === 0) return 0;

  const palingAwal = Math.min(...daftar);
  return Math.max(1, Math.ceil((palingAwal + JEDA_MS - Date.now()) / 60000));
}
