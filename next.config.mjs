/**
 * Halaman dibuka lewat domain preview (bukan localhost), sedangkan server dev
 * menganggap permintaan dari domain lain sebagai cross-origin dan menolaknya
 * dengan 403. Kalau itu terjadi, JavaScript tidak termuat: halaman terlihat
 * normal tapi tombol dan form tidak bereaksi sama sekali.
 *
 * Alamat preview memakai subdomain acak yang berganti setiap kali workspace
 * dibuat ulang (misal 9w4xa0xm10-3000.agent37.app), jadi menulis satu alamat
 * tertentu cepat atau lambat akan mati. Pola wildcard menyelesaikannya:
 * "**" mewakili satu atau lebih label di depan domain, sehingga semua
 * subdomain preview otomatis diizinkan tanpa menyebut alamatnya.
 */
const DOMAIN_PREVIEW = ["freebuff.site", "agent37.app"];

const polaDomain = DOMAIN_PREVIEW.map((domain) => `**.${domain}`);

/**
 * Kalau suatu saat preview dipindah ke domain lain, cukup isi
 * ALLOWED_DEV_ORIGINS (atau PREVIEW_HOST) di .env.local, misal:
 *   ALLOWED_DEV_ORIGINS=abc.contoh.dev,*.contoh.dev
 * Tulis nama host saja — tanpa http:// dan tanpa :port.
 */
const dariEnv = (process.env.ALLOWED_DEV_ORIGINS ?? process.env.PREVIEW_HOST ?? "")
  .split(",")
  .map((alamat) => alamat.trim().replace(/^https?:\/\//, "").replace(/[:/].*$/, ""))
  .filter(Boolean);

/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  allowedDevOrigins: [...new Set([...polaDomain, ...dariEnv])],
};

export default nextConfig;
