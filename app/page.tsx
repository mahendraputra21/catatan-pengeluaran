"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { parseKalimat } from "@/lib/parser";
import {
  KATEGORI_CADANGAN,
  KATEGORI_DEFAULT,
  type Pengeluaran,
} from "@/lib/penyimpanan/jenis";

type JawabanApi = {
  ok?: boolean;
  pesan?: string;
  data?: Pengeluaran[];
};

type JawabanSimpan = {
  ok?: boolean;
  pesan?: string;
  data?: Pengeluaran;
};

type JawabanKategori = {
  ok?: boolean;
  pesan?: string;
  data?: string[];
};

type JawabanImpor = {
  ok?: boolean;
  pesan?: string;
  data?: {
    ditambah: number;
    dobel: number;
    galat: { baris: number; alasan: string }[];
    galatLain: number;
    kategoriBaru: string[];
  };
};

type JawabanScan = {
  ok?: boolean;
  pesan?: string;
  data?: {
    tanggal: string;
    keterangan: string;
    kategori: string;
    jumlah: number;
    ringkasanItem?: string;
  };
};

type DrafStruk = {
  tanggal: string;
  keterangan: string;
  kategori: string;
  jumlah: string;
  ringkasanItem?: string;
};

/** Isian yang sedang disunting di dalam daftar Riwayat. */
type DrafSunting = {
  id: string;
  tanggal: string;
  keterangan: string;
  kategori: string;
  jumlah: string;
};

const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/** Jumlahkan jumlah uang per kunci (kategori atau tanggal) dalam satu kali lintas data. */
function jumlahkan(data: Pengeluaran[], kunci: (d: Pengeluaran) => string) {
  const hasil = new Map<string, number>();
  for (const d of data) hasil.set(kunci(d), (hasil.get(kunci(d)) ?? 0) + d.jumlah);
  return hasil;
}

/** Tinggi/lebar batang terhadap nilai terbesar; 0% kalau belum ada nilai sama sekali. */
function persen(nilai: number, terbesar: number) {
  return `${terbesar > 0 ? (nilai / terbesar) * 100 : 0}%`;
}

/** "2026-11" dari "2026-12"; Januari mundur ke Desember tahun sebelumnya. */
function bulanSebelumnya(awalan: string) {
  const [tahun, bulan] = awalan.split("-").map(Number);
  const d = new Date(tahun, bulan - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "Desember 2026" dari awalan tanggal "2026-12". */
function formatBulan(awalan: string) {
  const d = new Date(`${awalan}-01T00:00:00`);
  if (Number.isNaN(d.getTime())) return "bulan ini";
  return d.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
}

function tanggalHariIni() {
  const d = new Date();
  const bulan = String(d.getMonth() + 1).padStart(2, "0");
  const hari = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${bulan}-${hari}`;
}

function formatTanggal(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Perkecil foto struk di browser agar unggahan cepat dan hemat kuota. */
async function kompresGambar(file: File): Promise<{ base64: string; mimeType: string; pratinjau: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal memuat gambar"));
      el.src = url;
    });

    const maks = 1280;
    const skala = Math.min(1, maks / Math.max(img.width, img.height));
    const lebar = Math.max(1, Math.round(img.width * skala));
    const tinggi = Math.max(1, Math.round(img.height * skala));

    const canvas = document.createElement("canvas");
    canvas.width = lebar;
    canvas.height = tinggi;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas tidak tersedia");
    ctx.drawImage(img, 0, 0, lebar, tinggi);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const base64 = dataUrl.split(",")[1] ?? "";
    return { base64, mimeType: "image/jpeg", pratinjau: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function Home() {
  const [daftar, setDaftar] = useState<Pengeluaran[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [pesanSistem, setPesanSistem] = useState<string | null>(null);

  /** Sesi PIN. Halaman dan semua API terkunci sampai PIN benar. */
  const [sesi, setSesi] = useState<"memuat" | "terkunci" | "masuk">("memuat");
  const [pinIsi, setPinIsi] = useState("");
  const [pesanPin, setPesanPin] = useState<string | null>(null);
  /** Diisi server hanya di mode lokal saat APP_PIN kosong. */
  const [pinDev, setPinDev] = useState<string | null>(null);
  const [sibukPin, setSibukPin] = useState(false);

  const [tanggal, setTanggal] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [kategori, setKategori] = useState<string>(KATEGORI_DEFAULT[0]);
  const [jumlah, setJumlah] = useState("");
  const [pesanForm, setPesanForm] = useState<string | null>(null);
  const [mengirim, setMengirim] = useState(false);

  const [teksCepat, setTeksCepat] = useState("");
  const [memproses, setMemproses] = useState(false);
  const [pesanCepat, setPesanCepat] = useState<{ tipe: "ok" | "galat"; teks: string } | null>(
    null,
  );

  const [sunting, setSunting] = useState<DrafSunting | null>(null);
  const [menyimpanSunting, setMenyimpanSunting] = useState(false);
  const [galatSunting, setGalatSunting] = useState<string | null>(null);

  const [konfirmasiHapus, setKonfirmasiHapus] = useState<string | null>(null);
  const [menghapus, setMenghapus] = useState<string | null>(null);

  /** Bulan yang sedang dilihat, format "YYYY-MM". Kosong sampai tanggal di browser siap. */
  const [bulanDipilih, setBulanDipilih] = useState("");

  /** Angka bisa disembunyikan sebentar, misal saat layar dilihat orang lain. */
  const [tampilTotal, setTampilTotal] = useState(false);
  const [tampilKategori, setTampilKategori] = useState(false);

  const [kategoriDaftar, setKategoriDaftar] = useState<string[]>([...KATEGORI_DEFAULT]);
  const [namaKategoriBaru, setNamaKategoriBaru] = useState("");
  const [suntingKategori, setSuntingKategori] = useState<{ lama: string; baru: string } | null>(
    null,
  );
  const [konfirmasiHapusKategori, setKonfirmasiHapusKategori] = useState<string | null>(null);
  const [sibukKategori, setSibukKategori] = useState(false);

  /** Tab di panel cadangan/pulihkan data. */
  const [tabData, setTabData] = useState<"cadang" | "pulih">("cadang");

  /** Tab di panel tambah pengeluaran. */
  const [tabCatat, setTabCatat] = useState<"form" | "kalimat" | "struk">("form");

  /** Tab di panel kategori dan riwayat. */
  const [tabKategoriRiwayat, setTabKategoriRiwayat] = useState<"kategori" | "riwayat">("riwayat");
  const berkasStrukRef = useRef<HTMLInputElement>(null);
  const [gambarStruk, setGambarStruk] = useState<{
    base64: string;
    mimeType: string;
    pratinjau: string;
  } | null>(null);
  const [memindaiStruk, setMemindaiStruk] = useState(false);
  const [menyimpanStruk, setMenyimpanStruk] = useState(false);
  const [drafStruk, setDrafStruk] = useState<DrafStruk | null>(null);
  const [pesanStruk, setPesanStruk] = useState<{ tipe: "ok" | "galat"; teks: string } | null>(
    null,
  );

  const berkasImporRef = useRef<HTMLInputElement>(null);
  const [sibukImpor, setSibukImpor] = useState(false);
  const [pesanImpor, setPesanImpor] = useState<{ tipe: "ok" | "galat"; teks: string } | null>(
    null,
  );
  const [galatImpor, setGalatImpor] = useState<{ baris: number; alasan: string }[]>([]);
  const [pesanKategori, setPesanKategori] = useState<{
    tipe: "ok" | "galat";
    teks: string;
  } | null>(null);

  /** Lencana kanan atas: preview tulis "preview", lokal tulis "SQLite lokal", production disembunyikan. */
  const [lencana, setLencana] = useState<string | null>(null);

  useEffect(() => {
    const host = window.location.hostname;
    if (host.includes("preview")) {
      setLencana("preview");
    } else if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("pv-") ||
      host.includes(".agent")
    ) {
      setLencana("SQLite lokal");
    }
    // Selain itu (production): lencana tetap null, jadi tidak tampil.
  }, []);

  useEffect(() => {
    setTanggal(tanggalHariIni());
    setBulanDipilih(tanggalHariIni().slice(0, 7));
  }, []);

  /** Tanya server: sesi masih sah, atau perlu PIN lagi? */
  useEffect(() => {
    let batal = false;
    void (async () => {
      try {
        const jawaban = await fetch("/api/masuk", { cache: "no-store" });
        const isi = (await jawaban.json()) as {
          masuk?: boolean;
          terpasang?: boolean;
          pinDev?: string | null;
        };
        if (batal) return;

        setPinDev(isi.pinDev ?? null);
        if (isi.masuk) {
          setSesi("masuk");
          return;
        }
        setSesi("terkunci");
        if (!isi.terpasang) setPesanPin("PIN belum diatur di server. Isi APP_PIN dulu.");
      } catch {
        if (batal) return;
        setSesi("terkunci");
        setPesanPin("Tidak bisa menghubungi server. Coba muat ulang halaman ini.");
      }
    })();
    return () => {
      batal = true;
    };
  }, []);

  const muatData = useCallback(async () => {
    setMemuat(true);
    setPesanSistem(null);
    try {
      const jawaban = await fetch("/api/pengeluaran", { cache: "no-store" });
      if (jawaban.status === 401) {
        setSesi("terkunci");
        return;
      }
      const isi = (await jawaban.json()) as JawabanApi;
      if (isi.ok) {
        setDaftar(isi.data ?? []);
      } else {
        setPesanSistem(isi.pesan ?? "Data pengeluaran belum bisa dimuat.");
      }
    } catch {
      setPesanSistem("Server tidak menjawab. Pastikan aplikasinya masih berjalan.");
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    if (sesi !== "masuk") return;
    void muatData();
  }, [sesi, muatData]);

  const muatKategori = useCallback(async () => {
    try {
      const jawaban = await fetch("/api/kategori", { cache: "no-store" });
      const isi = (await jawaban.json()) as JawabanKategori;
      if (isi.ok && isi.data) setKategoriDaftar(isi.data);
    } catch {
      // Tetap pakai daftar bawaan kalau server belum bisa dihubungi.
    }
  }, []);

  useEffect(() => {
    if (sesi !== "masuk") return;
    void muatKategori();
  }, [sesi, muatKategori]);

  // Pilihan pengguna; sebelum efek pertama jalan, pakai bulan berjalan.
  const awalanBulan = bulanDipilih || tanggalHariIni().slice(0, 7);

  const bulanIni = useMemo(
    () => daftar.filter((d) => d.tanggal.startsWith(awalanBulan)),
    [daftar, awalanBulan],
  );

  /** Riwayat bulan yang sedang dilihat, terbaru di atas. */
  const urut = useMemo(
    () =>
      [...bulanIni].sort((a, b) =>
        a.tanggal === b.tanggal ? b.id.localeCompare(a.id) : b.tanggal.localeCompare(a.tanggal),
      ),
    [bulanIni],
  );

  /** Bulan yang bisa dipilih: bulan berjalan, bulan lalu, dan semua bulan yang punya catatan. */
  const pilihanBulan = useMemo(() => {
    const sekarang = tanggalHariIni().slice(0, 7);
    const bulan = new Set(daftar.map((d) => d.tanggal.slice(0, 7)));
    bulan.add(sekarang);
    bulan.add(bulanSebelumnya(sekarang));
    bulan.add(awalanBulan);
    return [...bulan]
      .filter((b) => /^\d{4}-\d{2}$/.test(b))
      .sort((a, b) => b.localeCompare(a));
  }, [daftar, awalanBulan]);

  const totalBulanIni = bulanIni.reduce((total, d) => total + d.jumlah, 0);
  const namaBulan = formatBulan(awalanBulan);

  /** Kategori yang dipakai form: kalau pilihan lama sudah dihapus, pakai yang pertama. */
  const kategoriAktif = kategoriDaftar.includes(kategori)
    ? kategori
    : (kategoriDaftar[0] ?? KATEGORI_CADANGAN);

  /** Total per kategori bulan ini, dari yang terbesar. */
  const perKategori = useMemo(() => {
    const jumlah = jumlahkan(bulanIni, (d) => d.kategori);
    return [...jumlah.entries()]
      .map(([kategori, nilai]) => ({ kategori, nilai }))
      .sort((a, b) => b.nilai - a.nilai);
  }, [bulanIni]);

  /** Total per tanggal 1..akhir bulan, termasuk hari yang belum ada catatannya. */
  const perHari = useMemo(() => {
    const jumlah = jumlahkan(bulanIni, (d) => d.tanggal);
    const [tahun, bulan] = awalanBulan.split("-").map(Number);
    const jumlahHari = new Date(tahun, bulan, 0).getDate();
    return Array.from({ length: jumlahHari }, (_, i) => {
      const tanggal = `${awalanBulan}-${String(i + 1).padStart(2, "0")}`;
      return { hari: i + 1, tanggal, nilai: jumlah.get(tanggal) ?? 0 };
    });
  }, [bulanIni, awalanBulan]);

  const terbesarKategori = perKategori[0]?.nilai ?? 0;
  const terbesarHari = perHari.reduce((maks, h) => Math.max(maks, h.nilai), 0);

  /** Pindahkan tampilan ke bulan catatan yang barusan disimpan, supaya tidak terlihat "hilang". */
  function tampilkanBulan(tanggalCatatan: string) {
    const bulan = tanggalCatatan.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(bulan) && bulan !== awalanBulan) setBulanDipilih(bulan);
  }

  async function masukDenganPin(e: FormEvent) {
    e.preventDefault();
    if (sibukPin) return;

    setSibukPin(true);
    setPesanPin(null);
    try {
      const jawaban = await fetch("/api/masuk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinIsi }),
      });
      const isi = (await jawaban.json()) as { ok?: boolean; pesan?: string };

      if (!jawaban.ok || !isi.ok) {
        setPesanPin(isi.pesan ?? "PIN salah. Coba lagi.");
        setPinIsi("");
        return;
      }

      setPinIsi("");
      setSesi("masuk");
    } catch {
      setPesanPin("Tidak bisa menghubungi server. Coba lagi.");
    } finally {
      setSibukPin(false);
    }
  }

  async function keluarAplikasi() {
    try {
      await fetch("/api/keluar", { method: "POST" });
    } catch {
      // Abaikan; halaman tetap dikunci di sisi ini.
    }
    setDaftar([]);
    setKategoriDaftar([...KATEGORI_DEFAULT]);
    setPinIsi("");
    setPesanPin(null);
    setSesi("terkunci");
  }

  async function tambah(e: FormEvent) {
    e.preventDefault();
    const angka = Number(jumlah);
    if (!keterangan.trim()) {
      setPesanForm("Keterangan belum diisi.");
      return;
    }
    if (!Number.isFinite(angka) || angka <= 0) {
      setPesanForm("Jumlah harus lebih dari 0.");
      return;
    }

    setMengirim(true);
    setPesanForm(null);
    try {
      const jawaban = await fetch("/api/pengeluaran", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal: tanggal || tanggalHariIni(),
          keterangan: keterangan.trim(),
          kategori,
          jumlah: Math.round(angka),
        }),
      });
      const isi = (await jawaban.json()) as JawabanSimpan;

      if (!jawaban.ok || !isi.ok) {
        setPesanForm(isi.pesan ?? "Catatan gagal disimpan. Coba lagi.");
        return;
      }

      const baru = isi.data;
      if (baru) {
        setDaftar((lama) => [...lama, baru]);
        tampilkanBulan(baru.tanggal);
      }
      setKeterangan("");
      setJumlah("");
    } catch {
      setPesanForm("Tidak bisa menghubungi server. Coba lagi sebentar.");
    } finally {
      setMengirim(false);
    }
  }

  async function catatCepat(e: FormEvent) {
    e.preventDefault();
    const hasil = parseKalimat(teksCepat);

    if (!hasil.keterangan) {
      setPesanCepat({
        tipe: "galat",
        teks: "Tulis dulu pengeluarannya, misal: beli kopi 10rb.",
      });
      return;
    }
    if (hasil.jumlah === null) {
      setPesanCepat({
        tipe: "galat",
        teks: "Saya belum menemukan nominalnya. Sebutkan jumlahnya, misal Rp10.000 atau 10rb.",
      });
      return;
    }

    setMemproses(true);
    setPesanCepat(null);
    try {
      const jawaban = await fetch("/api/pengeluaran", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hasil),
      });
      const isi = (await jawaban.json()) as JawabanSimpan;

      if (!jawaban.ok || !isi.ok) {
        setPesanCepat({ tipe: "galat", teks: isi.pesan ?? "Catatan gagal disimpan." });
        return;
      }

      const baru = isi.data;
      if (baru) {
        setDaftar((lama) => [...lama, baru]);
        tampilkanBulan(baru.tanggal);
      }
      setTeksCepat("");
      setPesanCepat({
        tipe: "ok",
        teks: `Tersimpan: ${hasil.keterangan} · ${hasil.kategori} · ${formatTanggal(
          hasil.tanggal,
        )} · ${rupiah.format(hasil.jumlah)}`,
      });
    } catch {
      setPesanCepat({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setMemproses(false);
    }
  }

  async function tambahKategori(e: FormEvent) {
    e.preventDefault();
    const nama = namaKategoriBaru.replace(/\s+/g, " ").trim();
    if (!nama) {
      setPesanKategori({ tipe: "galat", teks: "Nama kategori belum diisi." });
      return;
    }

    setSibukKategori(true);
    setPesanKategori(null);
    try {
      const jawaban = await fetch("/api/kategori", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nama }),
      });
      const isi = (await jawaban.json()) as JawabanKategori;

      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanKategori({ tipe: "galat", teks: isi.pesan ?? "Kategori gagal ditambahkan." });
        return;
      }

      setKategoriDaftar(isi.data);
      setKategori(nama);
      setNamaKategoriBaru("");
      setPesanKategori({ tipe: "ok", teks: `Kategori "${nama}" ditambahkan.` });
    } catch {
      setPesanKategori({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setSibukKategori(false);
    }
  }

  function mulaiSuntingKategori(nama: string) {
    setKonfirmasiHapusKategori(null);
    setPesanKategori(null);
    setSuntingKategori({ lama: nama, baru: nama });
  }

  async function simpanNamaKategori(e: FormEvent) {
    e.preventDefault();
    if (!suntingKategori) return;

    const lama = suntingKategori.lama;
    const baru = suntingKategori.baru.replace(/\s+/g, " ").trim();
    if (!baru) {
      setPesanKategori({ tipe: "galat", teks: "Nama baru belum diisi." });
      return;
    }
    if (baru === lama) {
      setSuntingKategori(null);
      return;
    }

    setSibukKategori(true);
    setPesanKategori(null);
    try {
      const jawaban = await fetch("/api/kategori", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lama, baru }),
      });
      const isi = (await jawaban.json()) as JawabanKategori;

      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanKategori({ tipe: "galat", teks: isi.pesan ?? "Nama kategori gagal diubah." });
        return;
      }

      setKategoriDaftar(isi.data);
      setKategori((dipilih) => (dipilih === lama ? baru : dipilih));
      setDaftar((lamaDaftar) =>
        lamaDaftar.map((d) => (d.kategori === lama ? { ...d, kategori: baru } : d)),
      );
      setSuntingKategori(null);
      setPesanKategori({ tipe: "ok", teks: `"${lama}" sekarang bernama "${baru}".` });
    } catch {
      setPesanKategori({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setSibukKategori(false);
    }
  }

  async function hapusKategori(nama: string) {
    if (sibukKategori) return;
    setSibukKategori(true);
    setPesanKategori(null);
    try {
      const jawaban = await fetch(`/api/kategori?nama=${encodeURIComponent(nama)}`, {
        method: "DELETE",
      });
      const isi = (await jawaban.json()) as JawabanKategori;

      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanKategori({ tipe: "galat", teks: isi.pesan ?? "Kategori gagal dihapus." });
        return;
      }

      setKategoriDaftar(isi.data);
      setDaftar((lamaDaftar) =>
        lamaDaftar.map((d) =>
          d.kategori === nama ? { ...d, kategori: KATEGORI_CADANGAN } : d,
        ),
      );
      setKonfirmasiHapusKategori(null);
      setPesanKategori({
        tipe: "ok",
        teks: `Kategori "${nama}" dihapus. Catatannya pindah ke ${KATEGORI_CADANGAN}.`,
      });
    } catch {
      setPesanKategori({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setSibukKategori(false);
    }
  }

  function mulaiSunting(d: Pengeluaran) {
    setKonfirmasiHapus(null);
    setGalatSunting(null);
    setSunting({
      id: d.id,
      tanggal: d.tanggal,
      keterangan: d.keterangan,
      kategori: d.kategori,
      jumlah: String(d.jumlah),
    });
  }

  function batalSunting() {
    setSunting(null);
    setGalatSunting(null);
  }

  async function simpanSunting(e: FormEvent) {
    e.preventDefault();
    if (!sunting) return;

    const angka = Number(sunting.jumlah);
    if (!sunting.keterangan.trim()) {
      setGalatSunting("Keterangan belum diisi.");
      return;
    }
    if (!Number.isFinite(angka) || angka <= 0) {
      setGalatSunting("Jumlah harus lebih dari 0.");
      return;
    }

    setMenyimpanSunting(true);
    setGalatSunting(null);
    try {
      const jawaban = await fetch("/api/pengeluaran", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: sunting.id,
          tanggal: sunting.tanggal || tanggalHariIni(),
          keterangan: sunting.keterangan.trim(),
          kategori: sunting.kategori,
          jumlah: Math.round(angka),
        }),
      });
      const isi = (await jawaban.json()) as JawabanSimpan;

      if (!jawaban.ok || !isi.ok || !isi.data) {
        setGalatSunting(isi.pesan ?? "Perubahan gagal disimpan. Coba lagi.");
        return;
      }

      const diperbarui = isi.data;
      setDaftar((lama) => lama.map((d) => (d.id === diperbarui.id ? diperbarui : d)));
      tampilkanBulan(diperbarui.tanggal);
      setSunting(null);
    } catch {
      setGalatSunting("Tidak bisa menghubungi server. Coba lagi sebentar.");
    } finally {
      setMenyimpanSunting(false);
    }
  }

  async function pilihBerkasStruk(file: File | undefined) {
    setPesanStruk(null);
    setDrafStruk(null);
    if (!file) {
      setGambarStruk(null);
      return;
    }
    if (!file.type.startsWith("image/")) {
      setPesanStruk({ tipe: "galat", teks: "Pilih file gambar struk (JPG, PNG, WebP)." });
      return;
    }
    try {
      const hasil = await kompresGambar(file);
      setGambarStruk(hasil);
    } catch {
      setPesanStruk({ tipe: "galat", teks: "Gambar tidak bisa dibaca. Coba foto ulang." });
    }
  }

  async function pindaiStruk() {
    if (!gambarStruk || memindaiStruk) return;
    setMemindaiStruk(true);
    setPesanStruk(null);
    try {
      const jawaban = await fetch("/api/scan-struk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gambarBase64: gambarStruk.base64,
          mimeType: gambarStruk.mimeType,
          kategoriDaftar,
          tanggalHariIni: tanggalHariIni(),
        }),
      });
      const isi = (await jawaban.json()) as JawabanScan;
      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanStruk({
          tipe: "galat",
          teks: isi.pesan ?? "Struk gagal dibaca. Coba foto yang lebih jelas.",
        });
        return;
      }

      setDrafStruk({
        tanggal: isi.data.tanggal,
        keterangan: isi.data.keterangan,
        kategori: isi.data.kategori,
        jumlah: String(isi.data.jumlah),
        ringkasanItem: isi.data.ringkasanItem,
      });
    } catch {
      setPesanStruk({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setMemindaiStruk(false);
    }
  }

  async function simpanStruk(e: FormEvent) {
    e.preventDefault();
    if (!drafStruk || menyimpanStruk) return;
    const angka = Number(drafStruk.jumlah);
    if (!drafStruk.keterangan.trim()) {
      setPesanStruk({ tipe: "galat", teks: "Keterangan belum diisi." });
      return;
    }
    if (!Number.isFinite(angka) || angka <= 0) {
      setPesanStruk({ tipe: "galat", teks: "Jumlah harus lebih dari 0." });
      return;
    }

    setMenyimpanStruk(true);
    setPesanStruk(null);
    try {
      const jawaban = await fetch("/api/pengeluaran", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal: drafStruk.tanggal || tanggalHariIni(),
          keterangan: drafStruk.keterangan.trim(),
          kategori: drafStruk.kategori || KATEGORI_CADANGAN,
          jumlah: Math.round(angka),
          sumber: "foto",
        }),
      });
      const isi = (await jawaban.json()) as JawabanSimpan;
      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanStruk({ tipe: "galat", teks: isi.pesan ?? "Catatan gagal disimpan." });
        return;
      }

      const baru = isi.data;
      setDaftar((lama) => [...lama, baru]);
      tampilkanBulan(baru.tanggal);
      setDrafStruk(null);
      setGambarStruk(null);
      if (berkasStrukRef.current) berkasStrukRef.current.value = "";
      setPesanStruk({
        tipe: "ok",
        teks: `Tersimpan dari struk: ${baru.keterangan} · ${baru.kategori} · ${rupiah.format(
          baru.jumlah,
        )}`,
      });
    } catch {
      setPesanStruk({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setMenyimpanStruk(false);
    }
  }

  async function imporCsv(e: FormEvent) {
    e.preventDefault();
    const berkas = berkasImporRef.current?.files?.[0];
    if (!berkas) {
      setPesanImpor({ tipe: "galat", teks: "Pilih file CSV dulu." });
      return;
    }
    if (berkas.size > 2 * 1024 * 1024) {
      setPesanImpor({ tipe: "galat", teks: "File terlalu besar. Maksimal 2 MB." });
      return;
    }

    setSibukImpor(true);
    setPesanImpor(null);
    setGalatImpor([]);
    try {
      const teks = await berkas.text();
      const jawaban = await fetch("/api/impor", {
        method: "POST",
        headers: { "Content-Type": "text/csv; charset=utf-8" },
        body: teks,
      });
      const isi = (await jawaban.json()) as JawabanImpor;

      if (!jawaban.ok || !isi.ok || !isi.data) {
        setPesanImpor({ tipe: "galat", teks: isi.pesan ?? "Impor gagal. Coba lagi." });
        return;
      }

      const hasil = isi.data;
      await Promise.all([muatData(), muatKategori()]);
      setGalatImpor(hasil.galat);

      const bagian = [`${hasil.ditambah} catatan masuk.`];
      if (hasil.dobel > 0) bagian.push(`${hasil.dobel} dilewati karena sudah ada.`);
      if (hasil.galat.length + hasil.galatLain > 0) {
        bagian.push(`${hasil.galat.length + hasil.galatLain} baris gagal dibaca.`);
      }
      if (hasil.kategoriBaru.length > 0) {
        bagian.push(`Kategori baru: ${hasil.kategoriBaru.join(", ")}.`);
      }
      setPesanImpor({ tipe: "ok", teks: bagian.join(" ") });
      if (berkasImporRef.current) berkasImporRef.current.value = "";
    } catch {
      setPesanImpor({ tipe: "galat", teks: "Tidak bisa menghubungi server. Coba lagi." });
    } finally {
      setSibukImpor(false);
    }
  }

  async function hapus(id: string) {
    if (menghapus) return;
    setMenghapus(id);
    setPesanSistem(null);
    try {
      const jawaban = await fetch(`/api/pengeluaran?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const isi = (await jawaban.json()) as JawabanApi;
      if (!jawaban.ok || !isi.ok) {
        setPesanSistem(isi.pesan ?? "Catatan gagal dihapus.");
        return;
      }
      setDaftar((lama) => lama.filter((d) => d.id !== id));
      setKonfirmasiHapus(null);
    } catch {
      setPesanSistem("Tidak bisa menghubungi server. Coba lagi sebentar.");
    } finally {
      setMenghapus(null);
    }
  }

  if (sesi !== "masuk") {
    return (
      <main className="halaman halaman-kunci">
        <header className="kepala">
          <div>
            <h1>Catatan Pengeluaran</h1>
            <p className="sub">Catat pengeluaran harian, lihat totalnya langsung.</p>
          </div>
        </header>

        <section className="panel panel-kunci">
          {sesi === "memuat" ? (
            <p className="kosong">Memeriksa sesi…</p>
          ) : (
            <>
              <h2>Masukkan PIN</h2>
              <p className="petunjuk">
                Data pengeluaran terkunci. Masukkan PIN untuk membuka aplikasi.
              </p>
              {pinDev && (
                <p className="catatan-dev">
                  Mode lokal: <code>APP_PIN</code> kosong, jadi PIN dev <code>{pinDev}</code> yang
                  berlaku.
                </p>
              )}
              <form onSubmit={masukDenganPin} className="form">
                <label className="kolom">
                  <span>PIN</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    pattern="[0-9]*"
                    maxLength={12}
                    placeholder="••••••"
                    className="isi-pin"
                    value={pinIsi}
                    onChange={(e) => setPinIsi(e.target.value)}
                    disabled={sibukPin}
                    autoFocus
                    required
                  />
                </label>
                {pesanPin && <p className="galat">{pesanPin}</p>}
                <button type="submit" className="tombol-utama" disabled={sibukPin}>
                  {sibukPin ? "Memeriksa…" : "Buka"}
                </button>
              </form>
            </>
          )}
        </section>
      </main>
    );
  }

  return (
    <main className="halaman">
      <header className="kepala">
        <div>
          <h1>Catatan Pengeluaran</h1>
          <p className="sub">Catat pengeluaran harian, lihat totalnya langsung.</p>
        </div>
        <div className="kepala-aksi">
          {lencana && <span className="lencana">{lencana}</span>}
          <button type="button" className="tombol-keluar" onClick={() => void keluarAplikasi()}>
            Keluar
          </button>
        </div>
      </header>

      {pesanSistem && (
        <div className="pesan-sistem">
          <span>{pesanSistem}</span>
          <button type="button" className="tautan-ulang" onClick={() => void muatData()}>
            Muat ulang
          </button>
        </div>
      )}

      <section className="ringkasan">
        <div className="kartu-total">
          <div className="kartu-total-kepala">
            <p className="label">Total {namaBulan}</p>
            <button
              type="button"
              className="tombol-toggle"
              onClick={() => setTampilTotal((tampil) => !tampil)}
              aria-pressed={!tampilTotal}
            >
              {tampilTotal ? "Sembunyikan" : "Tampilkan"}
            </button>
          </div>
          <p className="angka">
            {tampilTotal ? rupiah.format(totalBulanIni) : "••••••"}
          </p>
        </div>
        <div className="kartu-jumlah">
          <p className="label">Jumlah catatan</p>
          <p className="angka kecil">{memuat ? "…" : bulanIni.length}</p>
        </div>
      </section>

      <section className="panel">
        <div className="panel-kepala">
          <h2>Grafik per bulan</h2>
          <label className="pilih-bulan">
            <span>Bulan</span>
            <select
              value={awalanBulan}
              onChange={(e) => setBulanDipilih(e.target.value)}
              disabled={memuat}
            >
              {pilihanBulan.map((b) => (
                <option key={b} value={b}>
                  {formatBulan(b)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="petunjuk">Ringkasan {namaBulan} dari catatan di Riwayat.</p>
        {bulanIni.length === 0 ? (
          <p className="kosong">
            Belum ada pengeluaran di {namaBulan}, jadi belum ada yang bisa digambar.
          </p>
        ) : (
          <>
            <div className="grafik-blok">
              <div className="grafik-kepala">
                <h3 className="sub-judul">Total per kategori</h3>
                <button
                  type="button"
                  className="tombol-toggle"
                  onClick={() => setTampilKategori((tampil) => !tampil)}
                  aria-pressed={!tampilKategori}
                >
                  {tampilKategori ? "Sembunyikan" : "Tampilkan"}
                </button>
              </div>
              {tampilKategori ? (
                <ul className="grafik-kategori">
                  {perKategori.map((k) => (
                    <li key={k.kategori}>
                      <div className="gk-baris">
                        <span className="gk-nama">{k.kategori}</span>
                        <span className="gk-nilai">{rupiah.format(k.nilai)}</span>
                      </div>
                      <div className="gk-trek">
                        <div
                          className="gk-isi"
                          style={{ width: persen(k.nilai, terbesarKategori) }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="kosong">Total per kategori disembunyikan.</p>
              )}
            </div>

            <div className="grafik-blok">
              <h3 className="sub-judul">Total per hari</h3>
              <div className="grafik-harian">
                {perHari.map((h) => (
                  <div className="gh-kolom" key={h.tanggal}>
                    <div
                      className="gh-area"
                      title={`${formatTanggal(h.tanggal)}: ${rupiah.format(h.nilai)}`}
                    >
                      <div
                        className={h.nilai === 0 ? "gh-batang kosong" : "gh-batang"}
                        style={{ height: persen(h.nilai, terbesarHari) }}
                      />
                    </div>
                    <span className="gh-label">{h.hari === 1 || h.hari % 5 === 0 ? h.hari : ""}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Tambah pengeluaran</h2>
        <div className="tab-data" role="tablist" aria-label="Cara mencatat pengeluaran">
          <button
            type="button"
            role="tab"
            id="tab-form"
            aria-selected={tabCatat === "form"}
            aria-controls="panel-form"
            onClick={() => setTabCatat("form")}
          >
            Tambah Pengeluaran
          </button>
          <button
            type="button"
            role="tab"
            id="tab-kalimat"
            aria-selected={tabCatat === "kalimat"}
            aria-controls="panel-kalimat"
            onClick={() => setTabCatat("kalimat")}
          >
            Catat dengan Kalimat
          </button>
          <button
            type="button"
            role="tab"
            id="tab-struk"
            aria-selected={tabCatat === "struk"}
            aria-controls="panel-struk"
            onClick={() => setTabCatat("struk")}
          >
            Scan Struk
          </button>
        </div>

        <div
          role="tabpanel"
          id="panel-form"
          aria-labelledby="tab-form"
          hidden={tabCatat !== "form"}
        >
        <form onSubmit={tambah} className="form">
          <div className="baris">
            <label className="kolom">
              <span>Tanggal</span>
              <input
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                disabled={mengirim}
                required
              />
            </label>
            <label className="kolom">
              <span>Kategori</span>
              <select
                value={kategoriAktif}
                onChange={(e) => setKategori(e.target.value)}
                disabled={mengirim}
              >
                {kategoriDaftar.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="kolom">
            <span>Keterangan</span>
            <input
              type="text"
              placeholder="Contoh: makan siang nasi padang"
              value={keterangan}
              onChange={(e) => setKeterangan(e.target.value)}
              disabled={mengirim}
            />
          </label>

          <label className="kolom">
            <span>Jumlah (Rp)</span>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              placeholder="25000"
              value={jumlah}
              onChange={(e) => setJumlah(e.target.value)}
              disabled={mengirim}
            />
          </label>

          {pesanForm && <p className="galat">{pesanForm}</p>}

          <button type="submit" className="tombol-utama" disabled={mengirim}>
            {mengirim ? "Menyimpan…" : "Simpan pengeluaran"}
          </button>
        </form>
        </div>

        <div
          role="tabpanel"
          id="panel-kalimat"
          aria-labelledby="tab-kalimat"
          hidden={tabCatat !== "kalimat"}
        >
          <p className="petunjuk">
            Tulis seperti mengobrol, misal <em>hari ini belanja nescaffe kopi gold Rp10.000</em>.
            Tanggal, kategori, dan nominalnya diisi otomatis — hasilnya bisa diperiksa di Riwayat.
          </p>
          <form onSubmit={catatCepat} className="form">
            <textarea
              rows={2}
              className="teks-cepat"
              placeholder="Contoh: kemarin bensin pertalite 50rb"
              value={teksCepat}
              onChange={(e) => setTeksCepat(e.target.value)}
              disabled={memproses}
            />
            <button type="submit" className="tombol-utama" disabled={memproses}>
              {memproses ? "Menyimpan…" : "Catat otomatis"}
            </button>
          </form>
          {pesanCepat && (
            <p className={pesanCepat.tipe === "ok" ? "pesan-cepat ok" : "pesan-cepat galat"}>
              {pesanCepat.teks}
            </p>
          )}
        </div>

        <div
          role="tabpanel"
          id="panel-struk"
          aria-labelledby="tab-struk"
          hidden={tabCatat !== "struk"}
        >
          <p className="petunjuk">
            Foto atau unggah struk belanja. Total, tanggal, dan kategorinya dibaca otomatis lalu
            bisa kamu periksa sebelum disimpan.
          </p>

          <div className="form">
            <label className="kolom">
              <span>Foto / Gambar Struk</span>
              <input
                ref={berkasStrukRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="berkas-impor"
                onChange={(e) => void pilihBerkasStruk(e.target.files?.[0])}
                disabled={memindaiStruk || menyimpanStruk}
              />
            </label>

            {gambarStruk && (
              <div className="pratinjau-struk">
                <img src={gambarStruk.pratinjau} alt="Pratinjau struk belanja" />
              </div>
            )}

            {gambarStruk && !drafStruk && (
              <div className="tombol-baris">
                <button
                  type="button"
                  className="tombol-utama"
                  onClick={() => void pindaiStruk()}
                  disabled={memindaiStruk}
                >
                  {memindaiStruk ? "Membaca struk…" : "Baca Struk"}
                </button>
                <button
                  type="button"
                  className="tombol-sekunder"
                  onClick={() => {
                    setGambarStruk(null);
                    setPesanStruk(null);
                    if (berkasStrukRef.current) berkasStrukRef.current.value = "";
                  }}
                  disabled={memindaiStruk}
                >
                  Ganti foto
                </button>
              </div>
            )}
          </div>

          {drafStruk && (
            <form onSubmit={simpanStruk} className="form" style={{ marginTop: "12px" }}>
              {drafStruk.ringkasanItem && (
                <p className="petunjuk">Terbaca item: {drafStruk.ringkasanItem}</p>
              )}
              <div className="baris">
                <label className="kolom">
                  <span>Tanggal</span>
                  <input
                    type="date"
                    value={drafStruk.tanggal}
                    onChange={(e) =>
                      setDrafStruk((d) => (d ? { ...d, tanggal: e.target.value } : d))
                    }
                    disabled={menyimpanStruk}
                    required
                  />
                </label>
                <label className="kolom">
                  <span>Kategori</span>
                  <select
                    value={
                      kategoriDaftar.includes(drafStruk.kategori)
                        ? drafStruk.kategori
                        : (kategoriDaftar[0] ?? KATEGORI_CADANGAN)
                    }
                    onChange={(e) =>
                      setDrafStruk((d) => (d ? { ...d, kategori: e.target.value } : d))
                    }
                    disabled={menyimpanStruk}
                  >
                    {kategoriDaftar.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="kolom">
                <span>Keterangan</span>
                <input
                  type="text"
                  value={drafStruk.keterangan}
                  onChange={(e) =>
                    setDrafStruk((d) => (d ? { ...d, keterangan: e.target.value } : d))
                  }
                  disabled={menyimpanStruk}
                />
              </label>

              <label className="kolom">
                <span>Jumlah (Rp)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={drafStruk.jumlah}
                  onChange={(e) =>
                    setDrafStruk((d) => (d ? { ...d, jumlah: e.target.value } : d))
                  }
                  disabled={menyimpanStruk}
                />
              </label>

              <div className="tombol-baris">
                <button type="submit" className="tombol-utama" disabled={menyimpanStruk}>
                  {menyimpanStruk ? "Menyimpan…" : "Simpan pengeluaran"}
                </button>
                <button
                  type="button"
                  className="tombol-sekunder"
                  onClick={() => void pindaiStruk()}
                  disabled={memindaiStruk || menyimpanStruk}
                >
                  {memindaiStruk ? "Membaca…" : "Baca ulang"}
                </button>
              </div>
            </form>
          )}

          {pesanStruk && (
            <p className={pesanStruk.tipe === "ok" ? "pesan-cepat ok" : "pesan-cepat galat"}>
              {pesanStruk.teks}
            </p>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>Kategori &amp; Riwayat</h2>
        <div className="tab-data" role="tablist" aria-label="Kategori atau riwayat">
          <button
            type="button"
            role="tab"
            id="tab-riwayat"
            aria-selected={tabKategoriRiwayat === "riwayat"}
            aria-controls="panel-riwayat"
            onClick={() => setTabKategoriRiwayat("riwayat")}
          >
            Riwayat
          </button>
          <button
            type="button"
            role="tab"
            id="tab-kategori"
            aria-selected={tabKategoriRiwayat === "kategori"}
            aria-controls="panel-kategori"
            onClick={() => setTabKategoriRiwayat("kategori")}
          >
            Kategori
          </button>
        </div>

        <div
          role="tabpanel"
          id="panel-kategori"
          aria-labelledby="tab-kategori"
          hidden={tabKategoriRiwayat !== "kategori"}
        >
        <p className="petunjuk">
          Kategori dipakai di pilihan form dan di grafik. Ganti nama ikut mengubah catatan lama;
          menghapus memindahkan catatan lama ke {KATEGORI_CADANGAN}.
        </p>

        <ul className="daftar-kategori">
          {kategoriDaftar.map((k) =>
            suntingKategori?.lama === k ? (
              <li key={k} className="kategori-item">
                <form onSubmit={simpanNamaKategori} className="form-kategori">
                  <label className="kolom">
                    <span>Nama baru untuk {k}</span>
                    <input
                      type="text"
                      value={suntingKategori.baru}
                      onChange={(e) =>
                        setSuntingKategori({ ...suntingKategori, baru: e.target.value })
                      }
                      disabled={sibukKategori}
                      aria-label={`Nama baru untuk ${k}`}
                    />
                  </label>
                  <div className="aksi">
                    <button
                      type="submit"
                      className="tombol-utama tombol-kecil"
                      disabled={sibukKategori}
                    >
                      {sibukKategori ? "Menyimpan…" : "Simpan"}
                    </button>
                    <button
                      type="button"
                      className="tombol-batal"
                      onClick={() => setSuntingKategori(null)}
                      disabled={sibukKategori}
                    >
                      Batal
                    </button>
                  </div>
                </form>
              </li>
            ) : (
              <li key={k} className="kategori-item">
                <span className="kategori-nama">{k}</span>
                {konfirmasiHapusKategori === k ? (
                  <div className="konfirmasi">
                    <p className="konfirmasi-teks">
                      Hapus kategori ini? Catatan lama pindah ke {KATEGORI_CADANGAN}.
                    </p>
                    <div className="aksi">
                      <button
                        type="button"
                        className="tombol-hapus-tegas"
                        onClick={() => void hapusKategori(k)}
                        disabled={sibukKategori}
                      >
                        {sibukKategori ? "Menghapus…" : "Ya, hapus"}
                      </button>
                      <button
                        type="button"
                        className="tombol-batal"
                        onClick={() => setKonfirmasiHapusKategori(null)}
                        disabled={sibukKategori}
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="aksi">
                    <button
                      type="button"
                      className="tombol-mini"
                      onClick={() => mulaiSuntingKategori(k)}
                      disabled={sibukKategori}
                      aria-label={`Ganti nama ${k}`}
                    >
                      Ubah nama
                    </button>
                    <button
                      type="button"
                      className="tombol-hapus"
                      onClick={() => {
                        setSuntingKategori(null);
                        setKonfirmasiHapusKategori(k);
                      }}
                      disabled={sibukKategori}
                      aria-label={`Hapus kategori ${k}`}
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>

        <form onSubmit={tambahKategori} className="form-kategori form-kategori-baru">
          <label className="kolom">
            <span>Tambah kategori</span>
            <input
              type="text"
              placeholder="Contoh: Pendidikan"
              value={namaKategoriBaru}
              onChange={(e) => setNamaKategoriBaru(e.target.value)}
              disabled={sibukKategori}
            />
          </label>
          <button type="submit" className="tombol-utama tombol-kecil" disabled={sibukKategori}>
            {sibukKategori ? "Menyimpan…" : "Tambah"}
          </button>
        </form>

        {pesanKategori && (
          <p className={pesanKategori.tipe === "ok" ? "pesan-cepat ok" : "pesan-cepat galat"}>
            {pesanKategori.teks}
          </p>
        )}
        </div>

        <div
          role="tabpanel"
          id="panel-riwayat"
          aria-labelledby="tab-riwayat"
          hidden={tabKategoriRiwayat !== "riwayat"}
        >
        <h3 className="sub-judul">Riwayat {namaBulan}</h3>
        {memuat ? (
          <p className="kosong">Memuat data…</p>
        ) : urut.length === 0 ? (
          <p className="kosong">
            {pesanSistem
              ? "Riwayat belum bisa ditampilkan karena kendala di atas. Datamu tidak hilang."
              : daftar.length === 0
                ? "Belum ada catatan. Tambahkan pengeluaran pertama kamu di atas."
                : `Belum ada catatan di ${namaBulan}.`}
          </p>
        ) : (
          <ul className="daftar">
            {urut.map((d) =>
              sunting?.id === d.id ? (
                <li key={d.id} className="item item-sunting">
                  <form onSubmit={simpanSunting} className="form">
                    <div className="baris">
                      <label className="kolom">
                        <span>Tanggal</span>
                        <input
                          type="date"
                          value={sunting.tanggal}
                          onChange={(e) => setSunting({ ...sunting, tanggal: e.target.value })}
                          disabled={menyimpanSunting}
                          required
                        />
                      </label>
                      <label className="kolom">
                        <span>Kategori</span>
                        <select
                          value={sunting.kategori}
                          onChange={(e) => setSunting({ ...sunting, kategori: e.target.value })}
                          disabled={menyimpanSunting}
                        >
                          {[...new Set([...kategoriDaftar, d.kategori])].map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="kolom">
                      <span>Keterangan</span>
                      <input
                        type="text"
                        value={sunting.keterangan}
                        onChange={(e) => setSunting({ ...sunting, keterangan: e.target.value })}
                        disabled={menyimpanSunting}
                      />
                    </label>

                    <label className="kolom">
                      <span>Jumlah (Rp)</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        value={sunting.jumlah}
                        onChange={(e) => setSunting({ ...sunting, jumlah: e.target.value })}
                        disabled={menyimpanSunting}
                      />
                    </label>

                    {galatSunting && <p className="galat">{galatSunting}</p>}

                    <div className="aksi">
                      <button
                        type="submit"
                        className="tombol-utama tombol-kecil"
                        disabled={menyimpanSunting}
                      >
                        {menyimpanSunting ? "Menyimpan…" : "Simpan perubahan"}
                      </button>
                      <button
                        type="button"
                        className="tombol-batal"
                        onClick={batalSunting}
                        disabled={menyimpanSunting}
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                </li>
              ) : (
                <li key={d.id} className="item">
                  <div className="item-utama">
                    <p className="item-keterangan">{d.keterangan}</p>
                    <p className="item-meta">
                      <span className="chip">{d.kategori}</span>
                      {formatTanggal(d.tanggal)}
                    </p>
                  </div>
                  <div className="item-kanan">
                    <p className="item-jumlah">{rupiah.format(d.jumlah)}</p>
                    {konfirmasiHapus === d.id ? (
                      <div className="konfirmasi">
                        <p className="konfirmasi-teks">Hapus catatan ini?</p>
                        <div className="aksi">
                          <button
                            type="button"
                            className="tombol-hapus-tegas"
                            onClick={() => hapus(d.id)}
                            disabled={menghapus !== null}
                          >
                            {menghapus === d.id ? "Menghapus…" : "Ya, hapus"}
                          </button>
                          <button
                            type="button"
                            className="tombol-batal"
                            onClick={() => setKonfirmasiHapus(null)}
                            disabled={menghapus !== null}
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="aksi">
                        <button
                          type="button"
                          className="tombol-mini"
                          onClick={() => mulaiSunting(d)}
                          disabled={menghapus !== null}
                          aria-label={`Ubah ${d.keterangan}`}
                        >
                          Ubah
                        </button>
                        <button
                          type="button"
                          className="tombol-hapus"
                          onClick={() => {
                            setSunting(null);
                            setKonfirmasiHapus(d.id);
                          }}
                          disabled={menghapus !== null}
                          aria-label={`Hapus ${d.keterangan}`}
                        >
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
        </div>
      </section>

      <section className="panel">
        <h2>Cadangkan &amp; pulihkan data</h2>
        <div className="tab-data" role="tablist" aria-label="Cadangkan atau pulihkan data">
          <button
            type="button"
            role="tab"
            id="tab-cadang"
            aria-selected={tabData === "cadang"}
            aria-controls="panel-cadang"
            onClick={() => setTabData("cadang")}
          >
            Cadangkan
          </button>
          <button
            type="button"
            role="tab"
            id="tab-pulih"
            aria-selected={tabData === "pulih"}
            aria-controls="panel-pulih"
            onClick={() => setTabData("pulih")}
          >
            Pulihkan
          </button>
        </div>

        <div
          role="tabpanel"
          id="panel-cadang"
          aria-labelledby="tab-cadang"
          hidden={tabData !== "cadang"}
        >
          <p className="petunjuk">
            Unduh semua catatan dari semua bulan sebagai file CSV. Bisa dibuka di Excel atau Google
            Sheets, dan bisa disimpan sebagai cadangan atau dipindah ke aplikasi lain.
          </p>
          <a className="tombol-unduh" href="/api/ekspor" download>
            {memuat ? "Unduh CSV" : `Unduh CSV (${daftar.length} catatan)`}
          </a>
          <p className="petunjuk catatan-unduh">
            File memakai pemisah titik koma (;) supaya angka tidak tertukar saat dibuka di Excel
            Indonesia.
          </p>
        </div>

        <div
          role="tabpanel"
          id="panel-pulih"
          aria-labelledby="tab-pulih"
          hidden={tabData !== "pulih"}
        >
          <p className="petunjuk">
            Pilih file CSV hasil ekspor, atau file buatan Excel dengan kolom Tanggal, Keterangan,
            Kategori, dan Jumlah. Catatan yang isinya sudah ada dilewati, jadi file yang sama aman
            diimpor dua kali. Maksimal 2 MB dan 5.000 baris sekali impor.
          </p>
          <form onSubmit={imporCsv} className="form">
            <input
              ref={berkasImporRef}
              type="file"
              accept=".csv,text/csv"
              className="berkas-impor"
              aria-label="File CSV yang akan diimpor"
              disabled={sibukImpor}
            />
            <button type="submit" className="tombol-utama tombol-kecil" disabled={sibukImpor}>
              {sibukImpor ? "Mengimpor…" : "Impor CSV"}
            </button>
          </form>
          {pesanImpor && (
            <p className={pesanImpor.tipe === "ok" ? "pesan-cepat ok" : "pesan-cepat galat"}>
              {pesanImpor.teks}
            </p>
          )}
          {galatImpor.length > 0 && (
            <ul className="daftar-galat">
              {galatImpor.map((g) => (
                <li key={g.baris}>
                  Baris {g.baris}: {g.alasan}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

    </main>
  );
}
