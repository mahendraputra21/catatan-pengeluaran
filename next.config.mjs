/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["better-sqlite3"],

  // Halaman dibuka lewat domain preview (bukan localhost), sedangkan server dev
  // menganggap permintaan dari domain lain sebagai cross-origin dan menolaknya
  // dengan 403. Akibatnya JavaScript tidak pernah dimuat: halaman terlihat normal
  // tapi tombol dan form tidak berfungsi. Daftar ini yang mengizinkannya.
  allowedDevOrigins: [
    process.env.PREVIEW_HOST ?? "pv-fae87acfb27b-a37l-186ffa34-397c-4d52-ba6f-d43ad9bcbeb6.freebuff.site",
  ],
};

export default nextConfig;
