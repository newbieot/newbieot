# Deskripsi untuk Greasy Fork

Parlamentum Helper edisi umum NEL adalah panel berbahasa Indonesia untuk menghitung hasil kerja, laba, dan kebutuhan energi langsung di Parlamentum. Panel memakai data akun, kontrak, negara, dan pasar yang tersedia di game. Tampilan menyesuaikan layar HP.

## Fitur

- **Kerja di pabrik orang lain.** Lihat jatah barang seperti 90% atau gaji bersih dalam mata uang pabrik. Helper membaca kontrak kerja aktif, menghitung bonus Ekonomi, pajak penghasilan, energi efektif saat lembur, dan membulatkan sesuai satuan game. Lihat hasil dengan energi sekarang atau satu bar penuh di tab **Produksi** dan **Laba**.
- **Bandingkan penghasilan kerja.** Nilai bagi hasil memakai harga barang di Pasar Global setelah pajak ekspor. Gaji punya estimasi setara emas dari penawaran jual emas di pasar valas. Bila data cukup, bandingkan laba per 100 energi dengan pabrik milikmu yang dipilih di wilayah yang sama. Perbandingan memakai biaya energi setara minuman dan biaya bahan untuk pabrik sendiri.
- **Produksi dan energi.** Lihat hasil per giliran, sisa energi normal, efek lembur, ruang gudang, bahan yang tersedia, dan biaya naik level. Rencana energi memperhitungkan stok minuman, jatah roti, pemulihan dan kas. Mode Tanpa Ampun punya estimasi jam berhenti dan pengingat kalender .ics. Cadangan Senjata T1 untuk misi mingguan bersifat opsional.
- **Harga, pajak, dan kontrak.** Bandingkan laba jual bahan mentah dan barang jadi dengan mempertimbangkan waktu antrean. Tarif impor mengikuti negara pemain. Kalkulator kontrak punya target margin yang bisa disesuaikan serta menghitung notaris dan tiket ketika data penawaran tersedia.
- **Konvoi dan kas.** Pilih jenis serta level konvoi, lihat kebutuhan emas dan bahan, dan cek kas setelah cadangan. Panel **Belanja konvoi** di Pasar Global menampilkan bahan yang masih kurang beserta harga pasar dan target beli. Panel bisa disembunyikan.
- **Laporan pekerja milik perusahaan.** Cek estimasi untung atau rugi per pekerja selama tujuh hari serta batas upah uang atau bagi hasil untuk pabrik yang dimiliki.
- **Latihan dan serangan.** Hitung waktu latihan dengan bonus, susun pengingat .ics, dan lihat estimasi energi serta kerusakan dengan pilihan senjata, kapal, atau drone.
- **Terjemahan.** Terjemahkan chat, pesan pribadi, dan artikel. Tekan **Alt + T** untuk menerjemahkan ketikan sebelum dikirim.
- **Editor Pers.** Sisipkan gambar dari tautan ImgBB, atau tempel gambar dari clipboard, cek pratinjau, lalu unggah dengan API key ImgBB milikmu. Kamu tetap memeriksa dan menerbitkan artikel di game.

## Cara pakai

1. Pasang di Tampermonkey atau pengelola userscript yang kompatibel. Aktifkan satu edisi Parlamentum Helper.
2. Buka Parlamentum dan tekan **Helper**. Tekan **Perbarui** setelah pindah pekerjaan, wilayah, atau selesai bertransaksi.
3. Untuk mengecek gaji atau bagi hasil, buka **Produksi → Kerja di pabrik orang lain**. Buka **Estimasi bar penuh** untuk melihat rincian pajak, kurs, serta perbandingan. Nilai emas mengikuti harga pasar. Penukaran valas di game memakai lot emas utuh.

Helper membaca data game untuk memberi estimasi. Kerja, penukaran, pembelian, dan publikasi tetap dilakukan oleh pemain. Jika harga, kurs, atau pajak belum tersedia, angka terkait tampil sebagai belum tersedia.

---

## Changelog Greasy Fork 2.9.0

- Tambah kalkulator kontrak kerja aktif untuk upah mata uang dan bagi hasil, termasuk pabrik bahan mentah dan barang jadi.
- Hitung gaji dasar, bonus Ekonomi, pajak di lokasi pabrik, energi efektif saat lembur, dan batas bahan atau kapasitas yang terbaca. Tampilkan peringatan bila saldo pemberi kerja tidak cukup.
- Tampilkan nilai setara emas dan perbandingan upah, bagi hasil, dan produksi di pabrik sendiri.
- Ringkasan sejak versi 2.7.0 juga mencakup alat gambar ImgBB di editor Pers, termasuk tempel gambar dan pratinjau sebelum unggah.
