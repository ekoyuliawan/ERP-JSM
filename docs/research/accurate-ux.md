# Riset UX Accurate Online sebagai bahan grill Slice berikutnya

_Dijelajahi 18 Desember 2026 di database demo "JSM Tes" (paket trial, Tgl Mulai Data 1 Desember 2026), dengan data fiktif bulan Desember 2026. Bahan untuk `/grill-with-docs` Slice Kas & Bank, Customer Payment, Nota Kredit, lalu `inventory` dan `procurement` (Problem Statement spec #93)._

Accurate adalah **standar minimum, bukan cetakan**. Setiap temuan diberi satu putusan:

- **Adopsi**: ambil apa adanya.
- **Adaptasi**: ambil dengan perubahan.
- **Tolak**: menyesatkan, atau melanggar SAK EP, aturan pajak, atau ADR kita.
- **Lampaui**: peluang nilai lebih bagi ERP-JSM.

Yang ditiru hanya pola dan alur. Nama layar dan field Accurate ditulis sebagai teks biasa. Laporan ini tidak menyalin teks, merek, atau aset Accurate.

## Peta menu Accurate (ringkas)

- **Pengaturan**: Preferensi, Akses Grup, Pengguna, Penomoran, Desain Cetakan, Mata Uang (muncul setelah Multi Mata Uang aktif), Pajak, Syarat Pembayaran, Pengiriman, FOB, Transaksi Berulang, Proses Akhir Bulan, Transaksi Favorit, Log Aktifitas.
- **Buku Besar**: Akun Perkiraan, Jurnal Umum, Pencatatan Beban, Histori Akun, Log Aktifitas Jurnal, Anggaran.
- **Kas & Bank**: Pembayaran, Penerimaan, Transfer Bank, Rekening Koran, Histori Bank, Rekonsiliasi Bank, integrasi e-Banking.
- **Penjualan**: Penawaran, Pesanan, Pengiriman Pesanan, Uang Muka Penjualan, Faktur Penjualan, Penerimaan Penjualan, Retur Penjualan, Pelanggan, Kategori Pelanggan, Penyesuaian Harga/Diskon, Komisi Penjual.
- **Pembelian**: Permintaan Barang, Pesanan Pembelian, Penerimaan Barang, Uang Muka Pembelian, Faktur Pembelian, Pembayaran Pembelian, Retur Pembelian, Pemasok, Harga Pemasok, Perintah Pembayaran.
- **Persediaan**: Barang & Jasa, Gudang, Satuan, Kategori, Pemindahan Barang, Penyesuaian Persediaan, Pekerjaan Pesanan (produksi sederhana), Stok Opname, Barang per Gudang.
- **Aset Tetap**, **e-Faktur** (CTAS, email Faktur Pajak), **Laporan** (Daftar Laporan, SPT PPN), **Analisa AI**.

Pengamatan umum:

- Tiap menu membuka tab kerja di dalam aplikasi. Setiap master dan dokumen punya dua mode: form "Data Baru" dan daftar (ikon daftar di kiri atas). Membuka baris daftar membuka tab form baru, sehingga beberapa dokumen bisa terbuka sekaligus.
- Lookup memakai pola "ketik lalu Enter", lalu pilih dari daftar hasil. Hasil lookup akun menampilkan kode, nama, dan Tipe Akun.
- Notifikasi sukses dan error muncul sebagai toast di kanan atas. Error validasi muncul sebagai daftar semua pelanggaran sekaligus, dengan tombol "Edit" untuk kembali ke form.

---

## Area 1: Setup

### Alur Accurate

1. Saat database baru dibuka, halaman "Persiapan Data Perusahaan" menuntun empat langkah: Kas & Bank (rekening dan saldo saat ini), Barang & Jasa, Pelanggan (beserta piutang awal), Pemasok (beserta utang awal). Tiap langkah punya tombol "Buat Data" dan sebagian "Impor Data".
2. Preferensi (satu layar, 11 tab vertikal): Perusahaan, Fitur, Pajak, Penjualan, Pembelian, Pembatasan, Persetujuan, Lampiran, Atribut Tambahan, Akun Perkiraan, Lain-lain.
3. Fitur dinyalakan per sakelar: Multi Mata Uang, Pajak, Persetujuan, Aset, Anggaran, Metode Biaya Persediaan (Rata-rata atau FIFO), Departemen, Proyek, Multi Gudang, Multi Satuan, Nomor Seri, dan banyak lagi. Menu baru (misal Mata Uang) baru muncul setelah sakelarnya aktif.
4. Mata Uang: pilih negara/mata uang dari katalog (kode dan simbol terisi). Saat disimpan, Accurate **otomatis membuat tujuh akun per mata uang**: Piutang Usaha USD, Utang Usaha USD, Uang Muka Penjualan USD, Uang Muka Pembelian USD, Diskon Penjualan USD, Laba/Rugi Terealisasi USD, dan Laba/Rugi Belum Terealisasi USD, lalu menautkannya di tab "Default Akun" mata uang itu.
5. Pajak (master): Tipe Pajak (PPN, PPnBM, PPh 4(2), 15, 21, 22, 23), Keterangan, Persentase, Akun Pajak Penjualan, Akun Pajak Pembelian. Untuk PPh 23 ada pilihan objek pajak (Dividen, Bunga, Royalti, Sewa, Jasa Teknik, Jasa Manajemen, Jasa Penyedia Tenaga Kerja, dan seterusnya) yang otomatis mengisi tarif (Dividen 15%, jasa 2%). Akun default bawaan: PPN Keluaran (liabilitas), PPN Masukan (aset lancar), PPh 23 Penjualan (aset lancar, prepaid), PPh 23 Pembelian (liabilitas).
6. DPP Nilai Lain bukan bagian master Pajak. Preferensi Pajak punya satu sakelar global "Default DPP 11/12": bila aktif, pajak tarif 12% dengan DPP 100% otomatis dipakai dengan DPP 11/12 di penjualan dan pembelian.
7. Info pajak perusahaan (Preferensi Pajak): Tgl Pengukuhan PKP, No Pengukuhan PKP, NPWP (16 digit, bertopeng), KLU, NITKU, alamat pajak; opsi referensi e-Faktur (sertakan nomor faktur, nomor PO, nama pelanggan).
8. Akun Perkiraan: 16 Tipe Akun (Kas & Bank, Piutang Usaha, Persediaan, Aset Lancar Lainnya, Aset Tetap, Akumulasi Penyusutan, Aset Lainnya, Utang Usaha, Liabilitas Jangka Pendek, Liabilitas Jangka Panjang, Modal, Pendapatan, Beban Pokok Penjualan, Beban, Beban Lainnya, Pendapatan Lainnya). Form akun: Tipe Akun, Sub Akun (centang lalu pilih induk), Kode (otomatis dari prefix induk bila sakelar aktif), Nama, Mata Uang, Catatan, dan khusus Kas & Bank: Nama Bank (katalog bank), No Rekening, Atas Nama Rekening. Tab Saldo: Saldo Awal (nilai, kurs bila valas, per tanggal) langsung di form akun. Tab Daftar Pengguna: pembatasan pengguna per akun.
9. Default COA bawaan (88 akun) sudah memuat akun kontrol per mata uang (Piutang Usaha IDR, Utang Usaha IDR), Persediaan Terkirim, Hutang Pembelian Belum Ditagih (padanan GRIR), Equitas Saldo Awal, Laba Ditahan.
10. Preferensi Akun Perkiraan memetakan akun default: Persediaan, Penjualan, Retur Penjualan, Diskon Penjualan, Barang Terkirim, Beban Pokok Penjualan, Retur Pembelian, Beban, Pembelian Belum Tertagih, Ekuitas Saldo Awal, Laba Ditahan, Pajak Penghasilan, Akun Diskon penerimaan/pembayaran, Akun Pembulatan faktur pembelian, Akun Penyesuaian Persediaan.
11. Preferensi Pembatasan: "Pembatasan Tanggal Transaksi" (tidak dibatasi, rentang waktu, tanggal tertentu, atau N hari setelah akhir periode tanggal transaksi), opsi memproses transaksi yang sedang Draf/Pengajuan, opsi meretur faktur yang sudah lunas, opsi Proses Akhir Bulan ditolak bila ada stok minus, opsi hanya memakai uang muka yang sudah lunas.
12. Preferensi Persetujuan: centang per jenis transaksi (penawaran, pesanan, pengiriman, faktur, penerimaan, retur, pembayaran, transfer bank, jurnal umum, dan lain-lain) mana yang wajib disetujui.
13. Preferensi Lampiran: centang per jenis transaksi mana yang **wajib** melampirkan berkas saat disimpan.
14. Preferensi Atribut Tambahan: hingga 15 kolom teks, 10 angka, 2 tanggal di rincian transaksi; 10/10/2 di master Barang, Pelanggan, Pemasok.

### Field penting dan validasi

- Rekening bank: bila No Rekening diisi, Nama Bank (dari katalog) dan Atas Nama Rekening wajib. No Rekening hanya menerima angka (tanda hubung dibuang).
- Saldo Awal akun valas: setelah nominal diketik, field Kurs muncul dan **terisi otomatis** (contoh 18.263 per USD pada 1 Des 2026), tetap bisa diubah.
- Kode akun otomatis mengikuti prefix induk (1101 → 110103, 110104).
- Induk akun bisa akun detail yang belum bertransaksi (lookup induk menawarkan Kas Kecil, sebuah akun detail). Accurate tidak membedakan akun header dan detail sejak awal.
- Departemen dan Proyek terkunci (checkbox disabled) di paket trial ini. Pusat biaya dan proyek di Accurate adalah fitur paket, bukan bawaan.
- Satu kali simpan akun gagal **tanpa pesan apa pun** (form kosong kembali, akun tidak tersimpan). Simpan ulang berhasil.

### Jurnal dan efek

- Saldo Awal rekening dibukukan otomatis: Debit akun bank, Kredit Equitas Saldo Awal, bertanggal "per Tgl" (1 Des 2026). Hasil di daftar akun: Bank Fiktif IDR 500.000.000; Bank Fiktif USD 160.000.000 (USD 10.000 × 16.000). Daftar akun hanya menampilkan saldo dalam IDR, tanpa kolom saldo valas. (Jurnal rincinya diperiksa di Area 8.)

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Halaman Persiapan Data (4 langkah: Kas & Bank, Barang, Pelanggan + piutang awal, Pemasok + utang awal) | Adaptasi | Go-Live butuh pemandu. Bedanya, saldo awal kita lewat dokumen (Jurnal Umum, Saldo Awal Piutang per faktur lama, Inventory Adjustment), bukan angka di master (ADR 0003, ADR 0013). |
| Saldo awal diketik di form akun/pelanggan, langsung berjurnal ke Equitas Saldo Awal | Tolak | Tidak ada dokumen sumber, nomor, siklus Ajukan/Posting, atau Void. Saldo awal piutang sebagai angka di master melanggar ADR 0013 (piutang per faktur lama). |
| Tujuh akun per mata uang dibuat otomatis (AR/AP/Uang Muka/Diskon/Laba-Rugi Kurs per USD) | Adaptasi | Kita satu Akun `AR_TRADE` dengan `currency_code` per baris jurnal (ADR 0003). Ambil idenya sebagai pemetaan per mata uang yang **opsional**: Account Mapping `FX_GAIN_REALIZED`/`FX_LOSS_REALIZED` wajib ada sebelum dokumen valas pertama; akun kontrol per mata uang hanya bila klien memintanya. |
| Kurs terisi otomatis dari sumber eksternal | Adaptasi | Hemat ketik. Sumbernya harus jelas (kurs pajak KMK mingguan untuk PPN, kurs BI/transaksi untuk pembukuan); kurs tetap tersimpan di dokumen dan tidak berubah setelah Posting. |
| Master Pajak dengan objek PPh 23 yang mengisi tarif otomatis | Adopsi | Mengurangi salah tarif. Cocok dengan **Tax Code** kita (tarif konfigurabel, ADR 0004). Tambahkan kode objek pajak (untuk Bukti Potong Coretax) di Tax Code PPh 23. |
| Persentase pajak bisa diubah dan master Pajak bisa dihapus setelah dipakai | Tolak | Mengubah tarif diam-diam mengubah arti dokumen lama. Tax Code kita tidak berubah setelah dibuat (GLOSSARY). |
| DPP 11/12 sebagai satu sakelar global, bukan bagian Kode Pajak | Tolak | Sakelar global tidak bisa memuat dua aturan sekaligus (misal DPP 11/12 untuk barang umum dan DPP 100% untuk penyerahan tertentu) dan mengubah perilaku semua transaksi berikutnya. Rasio DPP per Tax Code sebagai pecahan (ADR 0011) lebih tepat. |
| 16 Tipe Akun (Kas & Bank, Piutang Usaha, Persediaan, dan seterusnya) yang menentukan perilaku | Adaptasi | Kita punya 5 `account_type` plus **Report Line** (SAK EP). Perilaku khusus (akun kas/bank yang boleh dipilih di dokumen Kas & Bank, akun kontrol) sebaiknya atribut terpisah, misal tanda "Akun Kas/Bank", bukan tipe akun. |
| Info rekening bank (nama bank, nomor, atas nama) menempel di akun COA | Adaptasi | Rekening bank butuh atribut sendiri (nomor, mata uang, akun GL) untuk rekonsiliasi dan, kelak, impor mutasi. Simpan sebagai master Rekening Kas/Bank yang menunjuk satu Akun Detail, bukan kolom di Akun. |
| Kode akun otomatis dari prefix induk | Adopsi | Murah dan mengurangi salah ketik; tetap boleh diubah (COA kita berkode bebas). |
| Induk akun boleh akun detail yang belum bertransaksi | Tolak | Membuat akun yang tadinya detail menjadi header diam-diam. GLOSSARY: akun header boleh punya anak, akun leaf tidak. |
| Pembatasan Tanggal Transaksi (rentang, tanggal tertentu, N hari setelah akhir periode) | Adaptasi | Fiscal Period `OPEN`/`CLOSED` kita lebih tegas. Ambil opsi "N hari setelah akhir periode" sebagai **soft close** per jenis dokumen (Lampaui, lihat bawah). |
| Persetujuan per jenis transaksi (sakelar) | Adaptasi | Kita sudah punya maker-checker via Permission (ADR 0007) di setiap Source Document. Sakelar "lewati persetujuan" per jenis dokumen layak dipertimbangkan untuk instance kecil (satu orang). |
| Lampiran wajib per jenis transaksi | Lampaui | Belum ada di ERP-JSM. Lampiran (bukti transfer, Bukti Potong PDF) sangat relevan untuk Customer Payment dan Withholding Certificate. |
| Atribut Tambahan (kolom bebas) | Tolak (untuk sekarang) | Kolom bebas tanpa nama domain bertentangan dengan GLOSSARY (satu konsep, satu nama). Tunda sampai ada kebutuhan nyata. |
| Simpan akun gagal tanpa pesan | Lampaui | Kita selalu mengembalikan error yang terbaca. Jadikan prinsip: tidak ada aksi tulis yang gagal diam-diam. |

### Status di ERP-JSM

- Sudah ada: Pengaturan Perusahaan (nama, NPWP, NITKU, mata uang dasar, bulan awal Tahun Fiskal), Bagan Akun hirarkis, Kode Pajak dengan DPP pecahan, Pemetaan Akun, Pusat Biaya, Tahun/Periode Fiskal dengan tutup/buka kembali.
- Belum ada: master mata uang dan kurs, master Rekening Kas/Bank, pemandu Go-Live, lampiran dokumen, kode objek PPh 23 di Kode Pajak, Account Mapping selisih kurs.
- Berbeda: saldo awal lewat dokumen (Jurnal Umum, kelak Saldo Awal Piutang), bukan angka di master; satu `AR_TRADE` untuk semua mata uang.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Preferensi | Company Settings (Pengaturan Perusahaan) + Account Mapping |
| Akun Perkiraan | Account / COA (Bagan Akun) |
| Tipe Akun | `account_type` + Report Line |
| Sub Akun / akun induk | Akun Induk (Akun Header) |
| Pajak (master) | Tax Code (Kode Pajak) |
| Default DPP 11/12 | DPP Nilai Lain (rasio di Tax Code) |
| PPh 23 Penjualan (akun) | `PPH23_PREPAID` |
| PPh 23 Pembelian (akun) | `PPH23_PAYABLE` |
| PPN Keluaran / Masukan | `PPN_OUT` / `PPN_IN` |
| Equitas Saldo Awal | akun Opening Balance Equity (ADR 0003), belum ada di Account Mapping |
| Hutang Pembelian Belum Ditagih | `GRIR_CLEARING` |
| Departemen / Proyek | Cost Center (Pusat Biaya) / Project |
| Periode Akuntansi | bulan awal Fiscal Year |
| Pembatasan Tanggal Transaksi | Fiscal Period `CLOSED` |

## Area 2: Master

Data fiktif: tiga pelanggan (PT Fiktif Satu Outsourcing, CV Contoh Dua Niaga, Fictional Three Pte Ltd dalam USD), tiga pemasok (PT Pemasok Fiktif Barang, CV Jasa Fiktif Servis, Toko Fiktif Perorangan), dua gudang tambahan (Gudang Fiktif Jakarta, Gudang Fiktif Surabaya) di samping gudang bawaan "Utama", lima barang/jasa (Laptop Fiktif A dan Toner Fiktif B sebagai Persediaan, Jasa Outsourcing Fiktif dan Jasa Konsultasi Fiktif sebagai Jasa, ATK Fiktif sebagai Non Persediaan), satu syarat pembayaran "2/10 n/30".

### Alur Accurate

1. Syarat Pembayaran: master tersendiri (Jika membayar antara N hari, diskon %, Masa Jatuh Tempo, Keterangan, Default, Non Aktif). Diskon pelunasan cepat adalah bagian syarat, bukan dokumen terpisah.
2. Pelanggan: satu form bertab (Umum, Kontak, Pengiriman, Penjualan, Pajak, Saldo Piutang, Lain-lain, Piutang). Tab Penjualan memuat Kategori Harga, Kategori Diskon, Syarat Pembayaran, Default Penjual, Default Diskon, Konsinyasi, dan **kustomisasi akun per pelanggan** (Piutang, Uang Muka, Penjualan, Diskon Barang, HPP, Retur, Diskon Penjualan). Tab Piutang memuat Pembatasan Piutang (tolak bila ada faktur berumur lebih dari N hari, atau total piutang + pesanan melebihi batas) dan Pelanggan Induk.
3. Tab Pajak pelanggan: Default Total Faktur sudah termasuk Pajak, Tipe ID Pajak (NIK, NPWP, Paspor, Lainnya), Nomor dan Nama Wajib Pajak, NITKU (otomatis NPWP + 000000), NPPKP, Kode Negara, Tipe Transaksi (Faktur Pajak, Dokumen Tertentu, Ekspor, Digunggung), Detail Transaksi (kode 01 sampai 10, termasuk 04 DPP Nilai Lain dan 07/08 fasilitas), alamat pajak.
4. Tab Saldo Piutang: daftar Piutang Awal per faktur lama (Mata Uang, Tanggal, Nomor, Syarat, Penjual, Jumlah, Keterangan). Nomor bawaannya diambil dari urutan Faktur Penjualan; sakelar otomatis bisa dimatikan untuk mengetik nomor lama (LAMA-001).
5. Pemasok: pola sama (Umum, Kontak, Pembelian, Pajak, Saldo Utang, Lain-lain). Tipe Pemasok Perorangan, Perusahaan, Pemerintah. Tab Pembelian memuat Syarat, Diskon, Akun Pembelian/Utang/Uang Muka per pemasok, dan Rekening Bank pemasok. Tipe Transaksi pajak masukan: Faktur Pajak, Impor, Perolehan Dalam Negeri, Tidak Dikreditkan, Digunggung. Opsi "Pemasok memberikan nomor faktur pada tagihan".
6. Gudang: Nama, Deskripsi, Penanggung Jawab, tanda Gudang Barang Rusak, alamat, akses pengguna per gudang.
7. Barang & Jasa: Jenis Barang Persediaan, Non Persediaan, Jasa, Grup (bundel). Tab Umum (Kategori, Kode otomatis, Satuan, Merek, No Seri/Produksi), Penjualan/Pembelian (Satuan Jual, Harga Jual, Diskon, Minimum Jual, harga grosir, Pemasok Utama, Satuan dan Harga Beli, default PPN dan PPh per barang, Dasar Pengenaan PPN 100/40/30/20/10%), Stok (Stok Awal per gudang, tanggal, kuantitas, biaya satuan; batas minimum stok; substitusi), Akun (akun per barang, daftarnya bergantung jenis), Gambar, Lain-lain.
8. Lookup di form (Satuan, Kategori, Merek) menawarkan "Simpan '...' sebagai data baru" saat teks tidak ditemukan, jadi master kecil dibuat tanpa meninggalkan form.

### Field penting dan validasi

- Tipe Transaksi pajak pelanggan menuntut data Wajib Pajak (Tipe ID dan Nomor). Nama Wajib Pajak boleh kosong.
- Pelanggan USD: Mata Uang Utama dipilih di form dan menentukan mata uang dokumennya. Tidak ada tanda "pelanggan memotong PPh 23" di master pelanggan; pemotongan diputuskan per barang (default PPh di barang) dan per transaksi.
- Piutang Awal boleh bertanggal sebelum Tgl Mulai Data (15/11/2026 diterima).
- Satuan baru bisa dibuat dari lookup barang. Jasa memakai satuan juga (Bulan).
- Dasar Pengenaan PPN di barang adalah persen pilihan tetap (100, 40, 30, 20, 10), bukan pecahan; tidak ada 11/12, karena 11/12 diatur sakelar global (Area 1).
- Barang Non Persediaan tersimpan walau akun Beban dan Retur Pembelian kosong; akibatnya baru terlihat saat dipakai di pembelian.
- Barang Persediaan wajib akun Persediaan, Penjualan, Retur Penjualan, Diskon, Barang Terkirim, HPP, Retur Pembelian, Pembelian Belum Tertagih (terisi dari Preferensi).
- Saat error validasi, menekan Edit membuka tab form baru (duplikat) alih-alih kembali ke form yang sama; teks yang diketik bisa jatuh ke field yang salah.

### Jurnal dan efek

- Piutang Awal LAMA-001 (11.100.000) dan Stok Awal Laptop Fiktif A (10 unit × 7.000.000 di Gudang Fiktif Jakarta, 1 Des 2026) masing-masing membentuk jurnal ke Equitas Saldo Awal. Jurnal rincinya diperiksa di Area 8.
- Menyimpan pelanggan, pemasok, gudang, atau barang tanpa saldo awal tidak membentuk jurnal.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Syarat Pembayaran sebagai master dengan diskon pelunasan cepat (2/10 n/30) | Adopsi | Pola standar dan murah. Diskon pelunasan cepat dihitung di Customer Payment, tanggal jatuh tempo di Sales Invoice. |
| Piutang Awal per faktur lama di master pelanggan, langsung berjurnal | Adaptasi | Isinya tepat (per faktur lama, nomor lama, tanggal lama) dan sejalan dengan ADR 0013, tetapi kita mencatatnya sebagai dokumen "Saldo Awal Piutang" yang lewat siklus Source Document, bukan baris di master. |
| Nomor piutang awal bawaannya memakai urutan Faktur Penjualan | Tolak | Menghabiskan nomor faktur baru untuk faktur lama dan merusak urutan; ADR 0013 melarangnya. |
| Stok Awal diketik di master barang, langsung berjurnal | Tolak | Stok awal kita lewat Inventory Adjustment (dokumen berjurnal dan berkartu stok, ADR 0005). |
| Tipe Transaksi dan Detail Transaksi Faktur Pajak (kode 01–10) di master pelanggan | Adopsi | Kode transaksi e-Faktur memang atribut pembeli dan dibutuhkan saat ekspor Coretax. Default dari pelanggan, boleh ditimpa per dokumen. |
| NITKU otomatis NPWP + 000000 | Adopsi | Aturan Coretax untuk pusat; tetap bisa diubah untuk cabang. |
| Tidak ada tanda "pelanggan memotong PPh 23" | Lampaui | Kita taruh tanda pemotong PPh 23 di Customer (bersama Tax Code PPh 23 default) supaya Customer Payment langsung menyiapkan baris potongan dan Withholding Certificate `PENDING`. Accurate memaksa pengguna ingat per transaksi. |
| Default PPh per barang | Adaptasi | PPh 23 bergantung pada objek jasa (barang) **dan** status pemotong (pelanggan). Simpan objek PPh di barang jasa, status pemotong di pelanggan; potongan baru terbentuk saat Customer Payment (ADR 0004). |
| Kustomisasi akun per pelanggan dan per pemasok | Tolak | Menyebarkan pemetaan akun ke master membuat akun kontrol `AR_TRADE` tidak tunggal dan rekonsiliasi subledger sulit. Account Mapping kita terpusat. |
| Akun per barang (Persediaan, Penjualan, HPP, dan lain-lain) | Adaptasi | Berguna untuk kategori barang (penjualan barang vs jasa ke Report Line berbeda). Ambil di level Kategori Barang, bukan per barang, supaya pemetaan tetap sedikit. |
| Pembatasan Piutang (umur faktur, batas kredit) | Adopsi | Kebutuhan B2B nyata. Tolak Posting Sales Invoice bila melewati batas, dengan pengecualian lewat Permission. |
| Pelanggan Induk | Tolak (untuk sekarang) | Konsolidasi piutang grup belum diminta. |
| Tipe Pemasok Perorangan / Perusahaan / Pemerintah | Adopsi | Menentukan aturan PPh (PPh 21 untuk perorangan, tarif PPh 23 tanpa NPWP 2×) dan bendahara pemerintah (pemungut PPN). |
| Gudang dengan tanda Gudang Barang Rusak dan akses pengguna | Adopsi | Sederhana; akses per gudang lewat Permission. |
| Lookup yang bisa membuat master kecil di tempat | Adopsi | Hemat langkah untuk Satuan, Kategori, Merek. Jangan untuk master berakibat akuntansi (Pelanggan, Akun, Kode Pajak). |
| Dasar Pengenaan PPN sebagai pilihan 100/40/30/20/10% | Tolak | Tidak memuat 11/12; DPP pecahan di Tax Code (ADR 0011) lebih benar. |
| Barang Non Persediaan tersimpan tanpa akun Beban | Lampaui | Validasi akun wajib saat master disimpan, bukan saat dokumen dibuat. |
| Edit setelah error membuka form duplikat | Lampaui | Form kita tetap di tempat dan menyorot field yang salah. |

### Status di ERP-JSM

- Sudah ada: master Customer (halaman Pelanggan) dan Item (halaman Barang), Tax Code.
- Belum ada: Vendor (Pemasok), Warehouse (Gudang), Payment Term, Satuan dan konversi satuan, Kategori Barang beserta pemetaan akunnya, batas kredit pelanggan, tanda pemotong PPh 23 di Customer, Tipe Transaksi e-Faktur di Customer, dokumen Saldo Awal Piutang.
- Berbeda: saldo awal piutang dan stok tidak diketik di master.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Pelanggan | Customer |
| Pemasok | Vendor |
| Barang & Jasa | Item |
| Jenis Barang Persediaan / Non Persediaan / Jasa | Item bertipe stok / non-stok / jasa |
| Gudang | Warehouse |
| Syarat Pembayaran | Payment Term (belum ada di GLOSSARY) |
| Piutang Awal | Saldo Awal Piutang (ADR 0013) |
| Stok Awal | Inventory Adjustment pembuka (ADR 0005) |
| Tipe Transaksi / Detail Transaksi (pajak) | kode transaksi Faktur Pajak (belum ada di GLOSSARY) |
| Pembatasan Piutang | batas kredit (belum ada di GLOSSARY) |

## Area 3: Penjualan

Data fiktif: SI.2026.12.00001 (PT Fiktif Satu, Jasa Outsourcing 10.000.000 + PPN, PPh 23 2%), SI.2026.12.00002 (CV Contoh Dua, 2 Laptop Fiktif A @10.000.000 dari Gudang Fiktif Jakarta), SI.2026.12.00003 (Fictional Three, USD 1.000 jasa konsultasi, kurs 16.500), SI.2026.12.00004 (uang muka CV Contoh Dua 5.000.000 + PPN), penerimaan 110104.2026.12.00001 (LAMA-001 sebagian 5.000.000 + SI-00001 lunas dengan PPh 23), penerimaan 110104.2026.12.00002 (SI-00002 dibayar 23.000.000, lebih bayar 800.000).

### Alur Accurate

1. Faktur Penjualan: Pelanggan, Tanggal, nomor otomatis (pola SI.tahun.bulan.urut), mata uang dari pelanggan (bisa diganti per dokumen), lalu baris barang lewat pencarian. Tiap baris membuka panel rincian: kuantitas, satuan, harga, diskon, pajak (centang PPN dan PPh dari default barang), gudang (otomatis gudang yang punya stok, dengan info "Bisa dijual" dan "Stok"), penjual, dan tab Penangguhan (amortisasi pendapatan) untuk jasa.
2. Faktur bisa dibuat langsung tanpa Pesanan atau Pengiriman; untuk barang persediaan, faktur sendiri yang mengurangi stok. Tombol Ambil menarik Penawaran, Pesanan, atau Pengiriman.
3. Panel Info lainnya: Syarat Pembayaran (dari pelanggan), No. PO, alamat, keterangan, kontak, dan Info Pajak: Kena Pajak, Total termasuk Pajak, Tgl Faktur Pajak, Tipe Transaksi, Detail Transaksi, Data Wajib Pajak (otomatis dari pelanggan), NITKU, No. Faktur Pajak (diisi kemudian).
4. Ringkasan bawah: Sub Total, Diskon faktur, PPN 12% [DPP 11/12], Total, dan PPh 23 sebagai angka informasi (tidak mengurangi Total).
5. Faktur valas: dua kurs di header, Kurs (pembukuan, terisi kurs terakhir dipakai) dan Pjk (kurs pajak, berubah otomatis mengikuti tanggal dokumen; 18.397 lalu 18.299 saat tanggal diganti).
6. Simpan bersifat **latar belakang**: form langsung kosong, dokumen diproses di antrean, hasilnya muncul sebagai notifikasi. Bila gagal, kesalahan masuk antrean dengan tombol Batal dan Edit (Edit membuka ulang isian). Satu item gagal yang tidak ditangani menahan antrean berikutnya (faktur kedua tertahan sampai item gagal lama dibuang).
7. Dokumen tersimpan langsung berstatus Belum Lunas dan berjurnal. Tidak ada Draf atau Posting terpisah (persetujuan hanya bila diaktifkan di Preferensi). Dokumen tetap bisa diubah dan dihapus dari form yang sama.
8. Penerimaan Penjualan: Terima dari, Bank, Nilai Pembayaran, Tgl Bayar, nomor otomatis per rekening (110104.2026.12.00001). Tombol Ambil menampilkan "Faktur Belum Lunas" (filter tanggal faktur atau jatuh tempo), semua tercentang. Per faktur: Bayar, Diskon (tab Informasi Diskon untuk diskon pelunasan cepat), dan untuk faktur ber-PPh: centang Dipotong PPh, objek PPh, nilai potongan (otomatis 200.000), dan No. Bukti Potong (teks bebas, opsional).
9. Nilai Pembayaran yang melebihi faktur dibayar menghasilkan Lebih Bayar; saat simpan muncul konfirmasi "Pembayaran melebihi total tagihan faktur" dengan Batal, Edit, Lanjutkan. Daftar penerimaan punya kolom "Pakai Kredit".
10. Uang Muka Penjualan: form sendiri (Pelanggan, No. SO, Uang Muka, No. PO, Kena Pajak, PPN, PPh, Info Pajak) tetapi memakai urutan nomor Faktur Penjualan (SI.2026.12.00004) dan tampil sebagai faktur Belum Lunas yang harus diterima pembayarannya.
11. Retur Penjualan: Retur dari Faktur, Pengiriman, Tanpa Faktur, atau Uang Muka. Faktur yang sudah lunas tidak muncul di pilihan (bawaan Preferensi menolak retur faktur lunas). Retur Tanpa Faktur untuk barang ber-PPN DPP 11/12 **gagal disimpan** karena Detail Transaksi 01, padahal form retur tanpa faktur tidak menyediakan field Detail Transaksi; jalan keluarnya hanya mengubah default pelanggan.

### Field penting dan validasi

- DPP 11/12 hanya boleh dengan Detail Transaksi 04 (DPP Nilai Lain). Accurate mengisi 01 dari default pelanggan, lalu menolak saat simpan. Pesannya jelas, tetapi baru muncul di antrean setelah form sudah kosong.
- Jatuh tempo dihitung dari Syarat Pembayaran pelanggan (2/10 n/30 → 31/12/2026). Pelanggan tanpa syarat memakai C.O.D.
- Faktur menyimpan dppAmount (9.166.667), PPN 1.100.000, dan PPh 23 200.000 sebagai informasi; piutang tetap 11.100.000.
- Faktur valas menyimpan rate (16.500) dan fiscalRate (18.299) terpisah.
- Uang muka: "Total termasuk Pajak" tercentang bawaan; bila dilepas, 5.000.000 menjadi DPP dan PPN 550.000 (DPP 11/12).

### Jurnal dan efek

| Dokumen | Debit | Kredit |
| --- | --- | --- |
| SI.2026.12.00001 (jasa, PPN DPP 11/12) | Piutang Usaha IDR 11.100.000 | PPN Keluaran 1.100.000; Penjualan 10.000.000 |
| Penerimaan 110104.2026.12.00001 | Bank Fiktif IDR 15.900.000; PPh 23 Penjualan 200.000 | Piutang Usaha IDR 16.100.000 |
| Penerimaan 110104.2026.12.00002 (lebih bayar) | Bank Fiktif IDR 23.000.000 | Piutang Usaha IDR 22.200.000; Piutang Usaha IDR 800.000 (baris "kelebihan bayar") |
| SI.2026.12.00004 (uang muka) | Piutang Usaha IDR 5.550.000 | PPN Keluaran 550.000; Uang Muka Penjualan IDR 5.000.000 |

- PPh 23 tidak dijurnal di faktur; baru di penerimaan (sejalan ADR 0004).
- Lebih bayar tidak dipindah ke akun uang muka atau titipan; ia menjadi saldo kredit di Piutang Usaha pelanggan yang sama, dipakai lewat "Pakai Kredit".
- Nomor jurnal satu urutan untuk semua sumber (JV.2026.12.00004 untuk faktur pertama, karena 00001–00003 dipakai saldo awal).
- Jurnal SI-00002 (persediaan) dan SI-00003 (valas) diperiksa di Area 8.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Validasi DPP 11/12 wajib kode 04 | Adopsi | Aturan Coretax. Kita lampaui: kode transaksi diturunkan dari Tax Code (rasio DPP 11/12 → 04) sehingga pengguna tidak bisa salah pilih. |
| Detail Transaksi default dari pelanggan lalu ditolak saat simpan | Lampaui | Isi otomatis yang konsisten dengan Tax Code; validasi di form sebelum kirim. |
| Simpan latar belakang dengan antrean dan Edit untuk memulihkan isian | Tolak | Pengguna mengira dokumen tersimpan padahal gagal; satu item gagal menahan antrean. Simpan kita sinkron: berhasil dengan nomor, atau gagal dengan isian tetap di layar. |
| Dokumen langsung berjurnal saat simpan, tetap bisa diubah dan dihapus | Tolak | Bertentangan dengan ADR 0007 dan 0015 (Draf → Ajukan → Posting; Jurnal tidak berubah; koreksi lewat Void dengan Jurnal Pembalik). |
| Faktur langsung mengurangi stok tanpa Pengiriman | Adaptasi | Praktis untuk usaha kecil, tetapi ADR 0005 memisahkan Delivery Order (stok, HPP) dari Sales Invoice (piutang). Pertimbangkan Sales Invoice yang membuat Delivery Order otomatis dalam satu transaksi. |
| PPh 23 default dari barang, dipotong otomatis di penerimaan | Adopsi | Sesuai ADR 0004. Ditambah tanda pemotong di Customer (Area 2). |
| No. Bukti Potong sebagai teks bebas opsional di baris penerimaan | Lampaui | Kita punya Withholding Certificate `PENDING`/`RECEIVED` dengan tanggal, nomor, lampiran, dan laporan bukti potong yang belum diterima. Accurate tidak bisa menagih bukti potong yang tertunggak. |
| Dua kurs per dokumen (pembukuan dan pajak) | Adopsi | Kurs pajak (KMK) wajib untuk PPN valas; kurs pembukuan untuk Jurnal. ADR 0003 baru menyebut satu `exchange_rate`; perlu kolom kurs pajak. |
| Penerimaan bernomor per rekening bank | Adopsi | Memudahkan rekonsiliasi per rekening. |
| Satu penerimaan melunasi banyak faktur, bayar sebagian per faktur | Adopsi | Pola wajib Customer Payment. |
| Lebih bayar menjadi saldo kredit di Piutang Usaha | Adaptasi | Mudah dipakai ulang, tetapi saldo kredit tersembunyi di akun kontrol membuat umur piutang menyesatkan. Kita catat sebagai Customer Credit terpisah (dokumen dengan sisa yang bisa dialokasikan ke faktur berikutnya atau dikembalikan), tetap di `AR_TRADE`. |
| Uang muka sebagai faktur ber-PPN yang memakai urutan nomor Faktur Penjualan | Adaptasi | PPN atas uang muka benar secara pajak. Tetapi nomor faktur bercampur; beri jenis dokumen sendiri dan pemotongan uang muka di faktur pelunasan. |
| Retur faktur lunas ditolak bawaan | Adaptasi | Retur setelah lunas sah secara bisnis; hasilnya Nota Kredit yang menjadi kredit pelanggan atau refund. |
| Retur tanpa faktur tidak bisa disimpan untuk PPN DPP 11/12 | Lampaui | Nota Kredit kita selalu merujuk faktur asal (dan Faktur Pajak asal untuk Nota Retur Coretax); retur tanpa faktur tidak kita izinkan. |
| Penangguhan (amortisasi pendapatan) di baris jasa | Tolak (untuk sekarang) | Pengakuan pendapatan bertahap belum diminta; catat sebagai kandidat setelah Kas & Bank. |
| Penerimaan menyimpan Diskon pelunasan cepat per faktur | Adopsi | Dibutuhkan untuk syarat 2/10 n/30 (akun Diskon Penjualan). |

### Status di ERP-JSM

- Sudah ada: Sales Invoice (Draf → Ajukan → Posting → Void) dengan Tax Code DPP pecahan, cetak faktur, daftar dokumen.
- Belum ada: Customer Payment, Withholding Certificate di UI, uang muka penjualan, Nota Kredit/retur, kredit pelanggan, diskon pelunasan cepat, kurs pajak per dokumen, kode transaksi Faktur Pajak di dokumen.
- Berbeda: siklus Draf/Posting dan Void (bukan ubah/hapus), simpan sinkron.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Faktur Penjualan | Sales Invoice |
| Penerimaan Penjualan | Customer Payment |
| Dipotong PPh / No. Bukti Potong | Withholding Certificate |
| PPh 23 Penjualan (akun) | `PPH23_PREPAID` |
| Uang Muka Penjualan | belum ada (usul: Customer Deposit) |
| Lebih Bayar / Pakai Kredit | belum ada (usul: Customer Credit) |
| Retur Penjualan | Nota Kredit (belum ada di GLOSSARY) |
| Kurs / Kurs Pajak (Pjk) | `exchange_rate` / kurs pajak (belum ada) |
| Detail Transaksi 04 DPP Nilai Lain | kode transaksi Faktur Pajak (belum ada) |
| Syarat Pembayaran | Payment Term (belum ada) |

### Tambahan: uang muka, kredit, diskon pelunasan, penerimaan USD

Data fiktif: penerimaan 110103.2026.12.00001 (SI.2026.12.00003 USD 1.000, kurs 16.800), SI.2026.12.00005 (CV Contoh Dua, Ambil Pengiriman DO.2026.12.00001 untuk 1 Toner @10.000.000, Ambil Uang Muka SI.2026.12.00004), penerimaan 110104.2026.12.00007 (SI.2026.12.00005 dengan Pakai Kredit 800.000 dan diskon pelunasan 111.000). Retur atas faktur tidak bisa diuji: tidak ada lagi faktur barang yang belum lunas, dan faktur lunas tidak muncul di pilihan retur.

1. Penerimaan valas: memilih pelanggan USD mengisi mata uang dan kurs terakhir (16.600); kurs bisa diubah. Selisih kurs dibukukan otomatis ke akun per mata uang (Laba/Rugi Terealisasi USD), tanpa pilihan akun.
2. Faktur pelunasan: Ambil → Pengiriman menyalin barang dari DO; Ambil → Uang Muka menampilkan faktur uang muka pelanggan, **termasuk yang belum dibayar**. Ringkasan menampilkan kolom Uang Muka; PPN di faktur tetap atas DPP penuh (1.100.000), tetapi jurnal hanya membukukan sisa PPN 550.000 karena PPN uang muka sudah dibukukan. Simpan pertama gagal karena Detail Transaksi 01 dengan DPP 11/12 (sama dengan Area 3 dan 5).
3. Penerimaan dengan saldo kredit: setelah pelanggan dan bank dipilih, muncul centang **Pakai Kredit** (dan Retur Kredit) serta Sisa Kredit 800.000 di ringkasan. Kredit dipakai penuh otomatis.
4. Diskon pelunasan: tab Informasi Diskon per faktur, pilih akun (Diskon Penjualan IDR) dan nilai, bisa beberapa baris. Tidak dihitung dari Syarat Pembayaran 2/10 n/30; nilai diketik manual. Field "Bayar" berarti nilai yang melunasi faktur **termasuk diskon**; mengurangi Bayar sebesar diskon membuat faktur tetap bersisa 111.000. Nilai Pembayaran tunai = Bayar − Diskon − Kredit = 4.639.000.

| Dokumen | Debit | Kredit |
| --- | --- | --- |
| 110103.2026.12.00001 (JV.2026.12.00023) | Bank Fiktif USD 16.800.000 (USD 1.000 @16.800) | Piutang Usaha USD 16.500.000 (USD 1.000 @16.500); Laba/Rugi Terealisasi USD 300.000 |
| SI.2026.12.00005 (JV.2026.12.00024) | Piutang Usaha IDR 5.550.000; Uang Muka Penjualan IDR 5.000.000; Beban Pokok Penjualan 536.000 | Penjualan 10.000.000; PPN Keluaran 550.000; Persediaan Terkirim 536.000 |
| 110104.2026.12.00007 (JV.2026.12.00025) | Bank Fiktif IDR 4.639.000; Piutang Usaha IDR 800.000 (kredit dipakai); Diskon Penjualan IDR 111.000 | Piutang Usaha IDR 5.550.000 |

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Selisih kurs terealisasi otomatis di penerimaan | Adopsi | Sesuai ADR 0003; akun lewat Account Mapping laba/rugi kurs terealisasi (Area 1), bukan pilihan pengguna. |
| Uang muka yang belum dibayar bisa dipotong di faktur pelunasan | Adaptasi | Praktik SAP: hanya uang muka yang sudah diterima yang bisa dikliring. Uang muka belum dibayar tetap tagihan sendiri; memotongnya membuat pelanggan seolah sudah membayar. |
| PPN faktur pelunasan dikurangi PPN uang muka di jurnal | Adopsi | Benar secara pajak (PPN uang muka sudah terutang saat uang muka); Faktur Pajak pelunasan perlu menampilkan pengurang uang muka. |
| HPP dari Persediaan Terkirim saat faktur | Adaptasi (perlu grill) | Menguatkan temuan Area 6. |
| Pakai Kredit di penerimaan | Adaptasi | Pola bagus; ERP-JSM mencatat Customer Credit sebagai sisa yang dialokasikan, bukan saldo di akun kontrol. |
| Diskon pelunasan diketik manual | Lampaui | Hitung otomatis dari Payment Term (2% bila dibayar ≤10 hari dari tanggal faktur), boleh diubah dengan alasan. |
| "Bayar" termasuk diskon | Tolak | Membingungkan; tampilkan per faktur: Dilunasi = Tunai + Diskon + Kredit + PPh dipotong. |
| Diskon pelunasan tanpa koreksi PPN | Adopsi | Diskon tunai setelah faktur tidak mengubah DPP Faktur Pajak; cukup akun Diskon Penjualan. |

## Area 4: Kas & Bank

Data fiktif: penerimaan lain 110104.2026.12.00003 (jasa giro 250.000 dikurangi pajak jasa giro 50.000), pembayaran lain 110104.2026.12.00004 (beban sewa gedung 1.000.000), pembayaran lain 110104.2026.12.00005 (PPh 23 Pembelian 600.000.000, sengaja melebihi saldo bank), transfer BT.2026.12.00001 (Bank Fiktif IDR 16.600.000 ke Bank Fiktif USD USD 1.000 @16.600, biaya admin 6.500).

### Alur Accurate

1. Penerimaan dan Pembayaran (lain-lain) memakai satu form yang sama: Kas/Bank, Tanggal, No Bukti, lalu baris akun lewat pencarian. Tiap baris membuka panel: Akun, keterangan baris ("Atas Penerimaan"/"Untuk Pembayaran"), Nilai, tab Info lainnya (Catatan), dan tab Penangguhan (tangguhkan beban/pendapatan ke akun penangguhan, diakui per akhir bulan selama N bulan, atau "jurnal manual"). Header Info lainnya: No Cek, Pemberi/Penerima (teks bebas, bukan Pelanggan/Pemasok), Catatan.
2. Nomor bukti mengikuti rekening yang dipilih (seri "Bank Fiktif IDR" terpilih otomatis). Penerimaan Penjualan, penerimaan lain, dan pembayaran lain **berbagi satu urutan per rekening**: 110104.2026.12.00001–00002 penerimaan penjualan (Area 3), 00003 penerimaan lain, 00004–00005 pembayaran lain.
3. Tombol simpan punya opsi "Sebagai Draf" (draf tanpa jurnal) di samping Simpan. Ambil hanya menawarkan Transaksi Favorit (templat).
4. Lookup rekening di Pembayaran menampilkan saldo rekening saat ini (IDR 539.100.000); di Penerimaan tidak.
5. Transfer Bank: form sendiri (Dari Kas/Bank, Nilai Transfer, Ke Kas/Bank, dan bila beda mata uang: Kurs dan Hasil Transfer), terbilang di bawah nilai, tab Biaya Transfer (akun beban, nilai, "Dibebankan ke" Bank Pengirim atau Penerima). Bila Nilai Transfer tidak sama dengan Hasil × Kurs, muncul "Ada selisih sebesar Rp ... Masukkan selisihnya ke Akun ini" dengan lookup akun bebas (Laba Ditahan pun bisa dipilih). Nomor urutan sendiri BT.2026.12.00001. Simpannya sinkron, tidak lewat antrean latar seperti dokumen lain.
6. Rekonsiliasi Bank: pilih rekening dan rentang tanggal, lalu dua kolom: "Jurnal Accurate" (mutasi buku dengan saldo dan hitungan "N data belum cocok") dan "Rekening Bank". Tiap mutasi punya tombol "Ada di Rekening Koran" (konfirmasi "Apakah histori ini ada tercetak dalam rekening koran?"); setelah Ya, baris hilang dari daftar. Ada tombol "Cocokkan dengan AI". Tidak ada isian saldo akhir rekening koran, selisih, atau dokumen/laporan rekonsiliasi per periode.
7. Rekening Koran hanya berisi mutasi dari rekening yang tersambung e-Banking (rekening biasa tidak bisa dipilih). Histori Bank menampilkan mutasi per rekening dalam mata uang rekening (USD untuk rekening USD), termasuk saldo awal yang tercatat sebagai "Jurnal Umum" JV.2026.12.00001.

### Field penting dan validasi

- Baris boleh bernilai negatif (pajak jasa giro -50.000); total dokumen dihitung neto (200.000).
- Lookup akun di baris Penerimaan/Pembayaran **menyembunyikan** akun bertipe Piutang Usaha dan Utang Usaha ("piutang" tidak menemukan apa pun), tetapi akun kliring Hutang Pembelian Belum Ditagih (GRIR) dan PPh 23 tetap bisa dipilih.
- Pembayaran **boleh membuat saldo bank minus** tanpa peringatan: 600.000.000 dari saldo ±538 juta tersimpan, Rekonsiliasi lalu menunjukkan saldo Rp -78.506.500.
- Tidak ada kolom pajak (PPN, PPh) di Penerimaan/Pembayaran lain. Payload dokumen menyimpan field setoran pajak (`sspNtpn`, `sspKapNumber`, `sspKjsNumber`), tetapi tidak tampil di form untuk akun PPh 23 Pembelian. <!-- doc-identifiers: historis -->
- Pesan selisih Transfer Bank bisa basi: setelah Kurs diubah dari 16.500 ke 16.600 sehingga 16.600.000 = 1.000 × 16.600, pesan selisih Rp 100.000 tetap tampil dan akun selisih tetap wajib, padahal jurnalnya tidak memuat baris selisih.
- Nilai di API berupa bilangan pecahan biner (`"amount":6.0E8`), bukan desimal. <!-- doc-identifiers: historis -->

### Jurnal dan efek

| Dokumen | Debit | Kredit |
| --- | --- | --- |
| Penerimaan 110104.2026.12.00003 (JV.2026.12.00010) | Bank Fiktif IDR 200.000; Pajak Jasa Giro 50.000 | Pendapatan Jasa Giro 250.000 |
| Pembayaran 110104.2026.12.00004 | Beban Sewa Gedung 1.000.000 | Bank Fiktif IDR 1.000.000 |
| Pembayaran 110104.2026.12.00005 | PPh 23 Pembelian 600.000.000 | Bank Fiktif IDR 600.000.000 |
| Transfer BT.2026.12.00001 (JV.2026.12.00013) | Bank Fiktif USD 16.600.000 (USD 1.000); Beban Adm. Bank 6.500 | Bank Fiktif IDR 16.606.500 |

- Baris negatif dibalik sisinya (pajak jasa giro menjadi debit).
- Jurnal bernomor sendiri dari satu urutan JV untuk semua sumber, berbeda dari nomor dokumen; jurnal dibuka lewat menu Lain-lain → Rincian Jurnal di form dokumen.
- Biaya transfer "Dibebankan ke Bank Pengirim" menambah kredit rekening pengirim.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Penerimaan dan Pembayaran lain sebagai satu pola form (rekening + baris akun) | Adopsi | Pola standar Kas Masuk/Kas Keluar. Kita jadikan dua Source Document (Draf → Ajukan → Posting → Void) dengan bentuk yang sama, berjurnal lewat Posting Engine. |
| Lookup baris menyembunyikan akun Piutang/Utang Usaha | Adopsi | Sejalan dengan ADR 0013. Kita tegakkan di Posting Engine (Akun kontrol per jenis dokumen), bukan hanya di lookup, dan perluas ke `AP_TRADE`. |
| Akun kliring GRIR dan PPh 23 tetap bisa dipilih di Kas & Bank | Adaptasi | `PPH23_PAYABLE` memang disetor lewat pembayaran (tetapi sebaiknya lewat dokumen setoran yang menutup bukti potong). `GRIR_CLEARING` harus Akun kontrol tertutup bagi Kas & Bank dan Jurnal Umum, kalau tidak saldonya tidak lagi nol per Goods Receipt (ADR 0005). |
| Saldo bank boleh minus tanpa peringatan | Lampaui | Tolak Posting pembayaran yang membuat saldo rekening (non-overdraft) negatif pada tanggal dokumen, dengan tanda "boleh cerukan" per Rekening Kas/Bank. Accurate membiarkan kesalahan ketik 600 juta lolos. |
| Baris bernilai negatif | Tolak | Membingungkan dan tidak terbaca di jurnal. Pakai baris debit/kredit eksplisit, atau Tax Code pemotongan (PPh 4(2) jasa giro) yang membentuk baris pajak sendiri. |
| Tidak ada pajak di Penerimaan/Pembayaran lain | Lampaui | Pembayaran jasa langsung (tanpa AP Bill) sering kena PPh 23/4(2). Izinkan Tax Code pemotongan di baris pembayaran lain, yang membuat `PPH23_PAYABLE` dan Withholding Certificate, atau arahkan ke Direct AP Bill. |
| Penerimaan, pembayaran, dan penerimaan penjualan berbagi urutan nomor per rekening | Adaptasi | Nomor per rekening memudahkan rekonsiliasi (Area 3), tetapi satu urutan untuk Kas Masuk dan Kas Keluar mencampur dua jenis dokumen. Document Sequence per jenis dokumen per rekening (misal BKM-BCA-2026-12-0001 dan BKK-BCA-...), praktik voucher kas Indonesia. |
| "Sebagai Draf" sebagai opsi simpan | Adopsi | Sudah sama dengan siklus kita (Draf tanpa jurnal). |
| Penangguhan beban/pendapatan per baris | Tolak (untuk sekarang) | Butuh proses akhir bulan otomatis; untuk sekarang Jurnal Umum. Kandidat bersama amortisasi pendapatan (Area 3). |
| Transfer Bank sebagai dokumen sendiri, termasuk beda mata uang dan biaya transfer | Adopsi | Jenis dokumen yang memang perlu: dua rekening, satu jurnal. Biaya dengan pilihan pihak yang menanggung juga tepat. |
| Akun selisih transfer bebas dipilih | Tolak | Selisih kurs transfer valas harus ke Account Mapping `FX_GAIN_REALIZED`/`FX_LOSS_REALIZED` (Area 1), bukan akun pilihan pengguna. |
| Pesan selisih basi setelah kurs diubah | Lampaui | Hitung ulang dari nilai di layar setiap perubahan; tampilkan baris jurnal pratinjau sebelum simpan. |
| Rekonsiliasi Bank sebagai centang "ada di rekening koran" tanpa saldo akhir | Adaptasi | Mudah dipakai, tetapi tanpa saldo akhir rekening koran, selisih, dan dokumen rekonsiliasi per periode, auditor tidak punya bukti. Kita simpan **Bank Reconciliation** per rekening per tanggal: saldo rekening koran, mutasi yang dicentang, mutasi dalam perjalanan, selisih harus 0 sebelum Selesai, dan laporan yang bisa dicetak. |
| Rekening Koran hanya dari e-Banking | Lampaui | Impor CSV/Excel mutasi bank (format BCA/Mandiri/BRI) untuk semua rekening, lalu pencocokan otomatis berdasar nilai dan tanggal. Integrasi e-Banking menyusul. |
| "Cocokkan dengan AI" | Tolak (untuk sekarang) | Pencocokan berbasis aturan (nilai sama, tanggal ±N hari, nomor referensi) sudah cukup dan bisa diaudit. |
| Histori Bank dalam mata uang rekening | Adopsi | General Ledger per Rekening Kas/Bank perlu kolom `amount_tx` untuk rekening valas. |
| Simpan Transfer Bank sinkron, dokumen lain latar | Tolak (pola latar) | Membuktikan bahwa simpan sinkron cukup cepat; kita sinkron di semua dokumen (Area 3). |

### Status di ERP-JSM

- Sudah ada: Manual Journal (bisa dipakai sementara untuk mutasi kas), Posting Engine dengan Akun kontrol per jenis dokumen (`AR_TRADE`), General Ledger per akun.
- Belum ada: master Rekening Kas/Bank, Kas Masuk/Kas Keluar, Transfer Bank, Bank Reconciliation, impor mutasi bank, pemeriksaan saldo minus, Document Sequence per rekening, Account Mapping selisih kurs.
- Berbeda: siklus Draf/Posting/Void, Akun kontrol ditegakkan di Posting Engine (bukan hanya lookup).

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Penerimaan (lain-lain) | belum ada (usul: Cash Receipt, Label UI "Kas Masuk") |
| Pembayaran (lain-lain) | belum ada (usul: Cash Disbursement, Label UI "Kas Keluar") |
| Transfer Bank | belum ada (usul: Bank Transfer) |
| Rekonsiliasi Bank | belum ada (usul: Bank Reconciliation) |
| Rekening Koran | belum ada (usul: Bank Statement) |
| Histori Bank | General Ledger per Rekening Kas/Bank |
| Pemberi / Penerima | teks bebas; usul tetap teks (bukan Customer/Vendor) |
| Akun Penangguhan | belum ada |

## Area 5: Pembelian

Data fiktif: PO.2026.12.00001 (PT Pemasok Fiktif Barang, 10 Toner Fiktif B @500.000, PPN 12% DPP 11/12), Penerimaan Barang RI.2026.12.00001 (surat jalan pemasok SJ-FIKTIF-001), Faktur Pembelian PI.2026.12.00001 (No Faktur pemasok INV-FIKTIF-001, harga dinaikkan ke 520.000), Faktur Pembelian jasa PI.2026.12.00002 (CV Jasa Fiktif Servis, Jasa Konsultasi Fiktif 10.000.000, PPh 23 2%), Pembayaran Pembelian 110104.2026.12.00006 (melunasi PI.2026.12.00001), Retur Pembelian PRT.2026.12.00001 (1 Toner, tanpa faktur).

### Alur Accurate

1. Pesanan Pembelian: Pemasok, Tanggal, baris barang (kuantitas, harga, gudang), Info lainnya (Syarat Pembayaran, Rekening Bank, **Alamat Kirim wajib**, Keterangan, Info Pajak Kena Pajak/Total termasuk Pajak, Tgl Pengiriman, Pengiriman, FOB). Menu Proses: Penerimaan, Faktur, Uang Muka.
2. Penerimaan Barang: Terima dari, Tanggal, **No Terima wajib** (nomor surat jalan pemasok), No Form. Baris hanya kuantitas, satuan, gudang (tanpa harga). Ambil dari Pesanan (bisa beberapa PO sekaligus) atau Favorit. Terima 12 dari PO 10 hanya memunculkan peringatan "melebihi yang dipesan" dengan pilihan Lanjutkan.
3. Faktur Pembelian: Ambil dari Pesanan, Penerimaan, Biaya Pembelian, Barang per Pemasok, atau Favorit. Dialog "Salin dari Penerimaan Barang" mencari penerimaan lewat nomor surat jalan pemasok, menampilkan nomor RI dan PO, dan punya tab Rincian Barang, Biaya Lainnya, Uang Muka. Harga baris terisi dari PO dan bisa diubah; gudang terkunci dari penerimaan; tab Info lainnya baris menyimpan No. Pesanan dan No. Penerimaan.
4. Header Faktur Pembelian: **No Faktur # (nomor tagihan pemasok) wajib**, Syarat Pembayaran, Rekening Bank, Alamat, Info Pajak (Kena Pajak, Tgl Faktur Pajak, Tipe Transaksi: Faktur Pajak/Impor/Perolehan Dalam Negeri/Tidak dikreditkan/Digunggung, Detail Transaksi 01–10, No. Faktur Pajak).
5. Tab ketiga Faktur Pembelian adalah **Biaya Lainnya**: baris akun bebas dengan nilai (boleh negatif). Tidak ada kolom PPh di faktur maupun Preferensi; PPh 23 jasa dicatat dengan baris Biaya Lainnya akun PPh 23 Pembelian bernilai -200.000 (dihitung manual).
6. Baris barang jasa punya tab Penangguhan (labelnya tetap "Tangguhkan Pendapatan" walau di pembelian); tidak ada pilihan pajak di baris karena pemasok jasa tidak kena PPN.
7. Pembayaran Pembelian: Pembayaran ke, Bank (lookup menampilkan saldo, yang sudah minus), Nilai Pembayaran dengan tombol "Hitung Nilai Pembayaran", No Bukti mengikuti urutan rekening (110104.2026.12.00006, lanjut dari Area 4), Tgl Bayar. Ambil membuka "Faktur Belum Lunas" (filter tanggal, total terpilih). Baris faktur punya tab Informasi Diskon (beberapa baris akun diskon bebas).
8. Retur Pembelian: Retur dari Faktur, Penerimaan, Tanpa Faktur, atau Uang Muka. Faktur yang sudah lunas **tidak muncul** di lookup retur dari faktur, dan penerimaan yang sudah difakturkan tidak muncul di retur dari penerimaan, jadi barang dari faktur lunas hanya bisa diretur "Tanpa Faktur" (harga diketik ulang, tanpa rujukan ke faktur asal). Form retur tidak punya No. Faktur Pajak asal maupun Detail Transaksi.
9. Preferensi Fitur Pembelian: Pesanan Pembelian, Klaim Pemasok, Daftar Harga Pemasok, Tagihan Dimuka (faktur mendahului terima barang), Biaya Pembelian oleh Pemasok lain.

### Field penting dan validasi

- Simpan Faktur Pembelian dengan PPN DPP 11/12 dan Detail Transaksi bawaan 01 ditolak: "Tidak dapat menggunakan DPP 11/12 untuk Faktur Pajak dengan Detail Transaksi 01"; harus 04 DPP Nilai Lain. Validasi ini benar secara aturan, tetapi baru muncul di antrean latar setelah form ditutup.
- Retur Pembelian kena validasi yang sama, padahal **form retur tidak menampilkan Detail Transaksi**, sehingga satu-satunya jalan adalah mengganti tarif (DPP 100% dan tarif 11%, PPN tetap 57.200). Dialog Tarif PPN menawarkan DPP 100%, 11/12, 11/12 10%, 40%, 30%, 20%, 10% dan tarif 0/10/11/12%.
- DPP disimpan sebagai persen desimal (`percentTaxable` 91.666667), bukan pecahan. <!-- doc-identifiers: historis -->
- Nilai Pembayaran header harus menutup total baris ("Nilai Pembayaran tidak mencukupi"), tidak terisi otomatis.
- Terima melebihi PO hanya peringatan; harga faktur berbeda dari PO tanpa peringatan apa pun.

### Jurnal dan efek

| Dokumen | Debit | Kredit |
| --- | --- | --- |
| Penerimaan RI.2026.12.00001 (JV.2026.12.00014), saat disimpan | Persediaan 5.000.000 | Hutang Pembelian Belum Ditagih 5.000.000 |
| Penerimaan yang sama setelah faktur 520.000 disimpan | Persediaan 5.200.000 | Hutang Pembelian Belum Ditagih 5.200.000 |
| Faktur PI.2026.12.00001 (JV.2026.12.00015) | Hutang Pembelian Belum Ditagih 5.200.000; PPN Masukan 572.000 | Utang Usaha IDR 5.772.000 |
| Faktur jasa PI.2026.12.00002 (JV.2026.12.00016) | Beban Operasional Lainnya 10.000.000 | PPh 23 Pembelian 200.000; Utang Usaha IDR 9.800.000 |
| Pembayaran 110104.2026.12.00006 (JV.2026.12.00017) | Utang Usaha IDR 5.772.000 | Bank Fiktif IDR 5.772.000 |
| Retur PRT.2026.12.00001 (JV.2026.12.00019) | Utang Usaha IDR 577.200; Beban Pokok Penjualan 0 | PPN Masukan 57.200; Persediaan 520.000 |

- **Jurnal penerimaan yang sudah tersimpan ditulis ulang** saat faktur memakai harga lain: nomor JV.2026.12.00014 sama, nilainya berubah 5.000.000 → 5.200.000, tanpa jurnal penyesuaian dan tanpa jejak. Saldo GRIR tetap nol karena kedua sisi diubah.
- Semua baris diberi tanda subledger Pemasok, termasuk baris Persediaan dan PPN.
- Akun beban jasa datang dari master barang jasa, bukan dari faktur.
- Retur atas faktur lunas membuat Utang Usaha bersaldo debit 577.200 (pemasok berutang); baris Beban Pokok Penjualan 0 adalah selisih harga retur dengan harga rata-rata (di sini sama).
- Muncul jurnal kosong JV.2026.12.00018 "Faktur Pembelian dari PT Pemasok Fiktif Barang" berisi Ekuitas Saldo Awal 0 dan Utang Usaha 0, terbentuk di sekitar retur tanpa faktur; nomor jurnal terpakai tanpa dokumen yang terlihat.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Alur PO → Penerimaan Barang → Faktur → Pembayaran dengan Ambil dari dokumen sebelumnya | Adopsi | Sama dengan P2P ADR 0005; Ambil dari beberapa PO dan pencarian lewat surat jalan pemasok mempercepat kerja gudang. |
| Penerimaan menjurnal Persediaan / GRIR pada harga PO | Adopsi | Sesuai ADR 0005 (`GRIR_CLEARING`). |
| Jurnal penerimaan ditulis ulang saat harga faktur berbeda | Tolak | Melanggar Journal Entry yang final (ADR 0007). Kita: Goods Receipt tetap 5.000.000; AP Bill posting menutup GRIR 5.000.000 dan membukukan selisih 200.000 ke Persediaan bila stok masih ada (WMA dihitung ulang lewat Stock Ledger) atau ke HPP bila sudah keluar, dalam satu Journal Entry milik AP Bill. Risiko bila ditiru: laporan periode lalu berubah diam-diam. |
| Selisih harga faktur vs PO tanpa peringatan | Lampaui | Tampilkan selisih harga dan kuantitas terhadap PO/penerimaan (three-way match) saat Ajukan, dengan batas toleransi per Vendor; di atas toleransi butuh persetujuan. |
| No Faktur pemasok wajib | Adopsi | Nomor tagihan Vendor wajib dan unik per Vendor untuk mencegah tagihan dicatat dua kali. Accurate tidak memeriksa duplikat; kita periksa. |
| Detail Transaksi 04 wajib untuk DPP 11/12 | Adopsi | Aturan pajak yang benar; kita turunkan otomatis dari Tax Code (DPP Nilai Lain → 04) sehingga pengguna tidak perlu memilih. |
| Validasi pajak muncul setelah form ditutup | Tolak | Validasi sinkron saat Ajukan (Area 3). |
| Retur kena validasi yang field-nya tidak ada di form | Lampaui | Kode transaksi dan Tax Code retur diwarisi dari dokumen asal; retur selalu merujuk faktur dan Faktur Pajak asal (syarat Nota Retur). |
| PPh 23 pembelian lewat baris biaya negatif yang dihitung manual | Lampaui | ADR 0004 sudah lebih baik: Tax Code baris dengan tarif PPh 23 menghitung `PPH23_PAYABLE` saat AP Bill posting dan membuat Withholding Certificate (bukti potong keluar). Accurate tidak menyimpan DPP PPh, tarif, maupun bukti potong. |
| Faktur lunas tidak bisa diretur dari faktur; harus "Tanpa Faktur" | Lampaui | Retur selalu dari AP Bill (lunas atau belum) dengan kuantitas maksimal yang pernah ditagih; bila lunas, hasilnya Vendor Credit yang bisa dipakai di Vendor Payment berikutnya atau dikembalikan lewat Kas Masuk. |
| Retur tanpa faktur menetapkan harga baru dan baris HPP 0 | Adaptasi | Retur barang stok dinilai pada `unit_cost_wma` saat retur, selisih terhadap harga tagihan ke akun selisih harga, bukan HPP. |
| Biaya Lainnya (baris akun bebas di faktur) | Adaptasi | Berguna untuk ongkos kirim dan materai; batasi ke akun beban/aset non-kontrol, dan landed cost ke Persediaan lewat fitur terpisah. |
| Jurnal kosong bernomor tanpa dokumen | Tolak | Posting Engine menolak Journal Entry tanpa baris bernilai; nomor jurnal = nomor dokumen (GLOSSARY), jadi tidak ada nomor yang terbuang. |
| Penangguhan di baris jasa pembelian (label "Pendapatan") | Tolak (untuk sekarang) | Sama dengan Area 4; prepaid expense lewat Jurnal Umum dulu. |
| DPP disimpan sebagai persen desimal | Tolak | ADR 0011: pecahan bilangan bulat. |
| Tagihan Dimuka sebagai preferensi | Adaptasi | AP Bill sebelum Goods Receipt kita dukung hanya sebagai Direct AP Bill jasa; untuk barang stok tetap PO → GR → Bill agar GRIR bersih. |

### Status di ERP-JSM

- Sudah ada: Tax Code dengan DPP Nilai Lain dan tarif PPh 23 (rancangan ADR 0004/0011), Account Mapping `GRIR_CLEARING`, `AP_TRADE`, `PPN_IN`, `PPH23_PAYABLE`, Posting Engine, siklus Source Document.
- Belum ada: modul `procurement` (Vendor, Purchase Order, Goods Receipt, AP Bill, Vendor Payment, retur pembelian), modul `inventory`, Withholding Certificate sisi AP, three-way match.
- Berbeda: Journal Entry final (tidak ditulis ulang), selisih harga dibukukan oleh AP Bill, PPh 23 dihitung dari Tax Code.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Pesanan Pembelian | Purchase Order |
| Penerimaan Barang | Goods Receipt |
| Faktur Pembelian | AP Bill |
| No Faktur # (pemasok) | nomor tagihan Vendor (belum ada nama field) |
| Pembayaran Pembelian | Vendor Payment |
| Retur Pembelian | belum ada (usul: Purchase Return, dokumen Nota Retur) |
| Hutang Pembelian Belum Ditagih | `GRIR_CLEARING` |
| PPh 23 Pembelian | `PPH23_PAYABLE` |
| Biaya Lainnya | belum ada (baris akun di AP Bill) |
| Tagihan Dimuka | Direct AP Bill (sebagian) |

## Area 6: Persediaan

Data fiktif: Penyesuaian IA.2026.12.00002 (Toner Fiktif B -1, akun bawaan), Pemindahan Barang IT.2026.12.00001 (kirim 3 Laptop Fiktif A dari Gudang Fiktif Jakarta ke Gudang Fiktif Surabaya) dan IT.2026.12.00002 (terima 2 di Surabaya), Penyesuaian IA.2026.12.00003 (Toner +2 @600.000), Pengiriman Pesanan DO.2026.12.00001 (1 Toner ke CV Contoh Dua Niaga tanpa pesanan).

### Alur Accurate

1. Penyesuaian Persediaan: Tanggal, No Penyesuaian, baris barang dengan Tipe Penyesuaian **Penambahan** (kuantitas dan Biaya Satuan, terisi harga rata-rata dan bisa diubah), **Pengurangan** (kuantitas saja, dinilai rata-rata), atau **Atur Stok** (isi kuantitas akhir hasil hitung). Panel baris menampilkan stok gudang saat ini. Header Info lainnya: **Akun Penyesuaian satu untuk seluruh dokumen, bawaannya Ekuitas Saldo Awal**, dan Keterangan.
2. Tidak ada dokumen pemakaian internal tersendiri; pemakaian dicatat sebagai Penyesuaian Pengurangan dengan Akun Penyesuaian diganti ke akun beban. Menu Persediaan juga punya Pekerjaan Pesanan dan Stock Opname (perintah dan hasil).
3. Pemindahan Barang dua langkah: Proses **Kirim Barang** (Gudang, Gudang Tujuan, baris kuantitas) lalu **Terima Barang** di gudang tujuan lewat Ambil → Pemindahan Barang (field gudang terkunci dari dokumen kirim). Terima kurang dari yang dikirim memunculkan konfirmasi "selisih dapat diterima di penerimaan selanjutnya" (Lanjutkan). Lookup Gudang Tujuan ikut menawarkan gudang asal.
4. Selama dalam perjalanan, barang tercatat di gudang sistem **"Transit (AOL System)"**; Barang per Gudang menampilkan Jakarta 5, Surabaya 2, Transit 1, dan Transit ikut dihitung sebagai "Stok dapat dijual".
5. Pengiriman Pesanan: Kirim ke (Pelanggan), Tanggal, Pengiriman (ekspedisi), No Pengiriman; Ambil dari pesanan atau tombol Faktur, tetapi **bisa tanpa pesanan** (barang dipilih langsung, gudang dan stok gudang tampil di panel baris).
6. Metode biaya diatur di Preferensi Fitur (Rata-rata), satu nilai rata-rata per barang: 8 Toner @520.000 + 2 @600.000 menghasilkan HPP pengiriman 536.000.

### Field penting dan validasi

- Pengurangan melebihi stok (20 dari 9) memunculkan konfirmasi "Stok barang ... tidak mencukupi" dengan tombol **Lanjutkan**, jadi stok minus bisa dipaksakan pengguna.
- Simpan Penyesuaian dan Pemindahan sinkron (tanpa antrean latar); Pengiriman Pesanan lewat antrean.
- Gudang tujuan sama dengan gudang asal tidak dicegah di lookup.
- Tidak ada alasan penyesuaian terstruktur (rusak, hilang, selisih opname); hanya Keterangan bebas.

### Jurnal dan efek

| Dokumen | Debit | Kredit |
| --- | --- | --- |
| Penyesuaian IA.2026.12.00002 (JV.2026.12.00020), Toner -1 | Ekuitas Saldo Awal 520.000 | Persediaan 520.000 |
| Pemindahan IT.2026.12.00001 dan IT.2026.12.00002 | tidak ada jurnal | |
| Penyesuaian IA.2026.12.00003 (JV.2026.12.00021), Toner +2 @600.000 | Persediaan 1.200.000 | Ekuitas Saldo Awal 1.200.000 |
| Pengiriman DO.2026.12.00001 (JV.2026.12.00022) | Persediaan Terkirim 536.000 | Persediaan 536.000 |

- Akun bawaan Ekuitas Saldo Awal membuat selisih stok setelah go-live masuk ke ekuitas, bukan beban/pendapatan: laba rugi tidak pernah melihat kehilangan barang.
- Pengiriman tidak membukukan HPP; nilai dipindah ke **Persediaan Terkirim** (aset) sampai difakturkan, sehingga HPP diakui bersamaan dengan pendapatan.
- Pemindahan antargudang tidak menjurnal karena satu akun Persediaan dan satu rata-rata per barang; barang dalam perjalanan tidak terlihat di buku besar.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Penyesuaian dengan tipe Penambahan, Pengurangan, Atur Stok | Adopsi | Atur Stok (isi hasil hitung, sistem menghitung selisih) cocok untuk opname; jadikan tiga mode baris Inventory Adjustment. |
| Akun Penyesuaian bawaan Ekuitas Saldo Awal | Tolak | Risiko: kehilangan barang tidak tampil di laba rugi dan auditor menemukan ekuitas bergerak tanpa transaksi modal. Kita: akun ekuitas saldo awal hanya untuk Inventory Adjustment bertanda saldo awal saat go-live; setelahnya wajib Account Mapping selisih persediaan (usul `INVENTORY_ADJUSTMENT`) atau akun beban per alasan. |
| Satu akun penyesuaian per dokumen, tanpa alasan terstruktur | Lampaui | Alasan per baris (rusak, hilang, selisih opname, sampel) yang memetakan akun, plus dimensi Cost Center/Project. |
| Pemakaian internal lewat Penyesuaian | Lampaui | ERP-JSM sudah punya Internal Goods Issue dengan dimensi `cost_center_id`/`project_id` (GLOSSARY); pertahankan sebagai dokumen sendiri. |
| Stok minus bisa dipaksa lewat Lanjutkan | Tolak | GLOSSARY: `qty_on_hand >= 0`. Risiko bila ditiru: rata-rata tertimbang menjadi tidak terdefinisi dan HPP salah. Tolak Posting, tanpa jalan pintas. |
| Pemindahan dua langkah dengan gudang Transit | Adopsi | Kirim dan terima terpisah sesuai praktik gudang antarkota; selisih terima tetap terbuka. |
| Transit ikut dihitung "Stok dapat dijual" | Tolak | Barang di jalan tidak bisa dikirim ke pelanggan; stok tersedia hanya dari Warehouse fisik. |
| Pemindahan tanpa jurnal dan satu rata-rata per barang | Adaptasi | ERP-JSM menyimpan `unit_cost_wma` per barang per Warehouse, jadi pemindahan harus membawa nilai (Stock Ledger keluar di asal pada rata-rata asal, masuk di tujuan pada nilai yang sama). Jurnal tetap tidak perlu selama satu akun Persediaan; bila kelak akun per gudang atau akun barang dalam perjalanan, jurnal Persediaan Transit. |
| Gudang tujuan boleh sama dengan asal | Tolak | Validasi sederhana. |
| Pengiriman tanpa pesanan | Adaptasi | GLOSSARY: Delivery Order berasal dari Sales Order. Izinkan DO langsung hanya bila Preferensi mengizinkan; tetap lebih aman lewat SO. |
| HPP ditunda ke Persediaan Terkirim sampai faktur | Adaptasi (perlu grill) | GLOSSARY saat ini: DO menjurnal Debit COGS / Credit Inventory (praktik SAP). Accurate menunda HPP sampai faktur sehingga HPP dan pendapatan jatuh di periode yang sama. Perlu keputusan: bila faktur sering terbit lewat akhir bulan, akun Persediaan Terkirim mencegah HPP tanpa pendapatan. |
| Rata-rata bergerak dihitung tiap mutasi | Adopsi | Sama dengan ADR 0005 (WMA perpetual). |

### Status di ERP-JSM

- Sudah ada (rancangan GLOSSARY/ADR 0005): Warehouse, Warehouse Stock dengan `unit_cost_wma` per barang per gudang, Stock Ledger append-only, Internal Goods Issue, Inventory Adjustment, Delivery Order.
- Belum ada: modul `inventory` di kode, Pemindahan Barang (belum ada di GLOSSARY), Stock Opname, mode Atur Stok, Account Mapping selisih persediaan.
- Berbeda: stok tidak pernah minus, rata-rata per gudang, akun penyesuaian bukan ekuitas.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Penyesuaian Persediaan | Inventory Adjustment |
| Penambahan / Pengurangan / Atur Stok | belum ada (mode baris Inventory Adjustment) |
| Pemindahan Barang (Kirim / Terima) | belum ada (usul: Stock Transfer) |
| Gudang Transit | belum ada |
| Pengiriman Pesanan | Delivery Order |
| Persediaan Terkirim | belum ada (perlu grill) |
| Barang per Gudang | Warehouse Stock |
| Stock Opname | belum ada |

## Area 7: Koreksi

Data fiktif: Pembayaran 110104.2026.12.00005 (PPh 23 Pembelian 600.000.000, diubah ke 600.000, lalu dihapus), Penerimaan Penjualan 110104.2026.12.00001 (sudah ditandai ada di rekening koran), Penerimaan Barang RI.2026.12.00001 (sudah difakturkan), Faktur Penjualan SI.2026.12.00001 (lunas), Preferensi Pembatasan Tanggal Transaksi dipasang sementara (cegah sebelum 17/12/2026) lalu dikembalikan ke "Tidak dibatasi".

### Alur Accurate

1. Dokumen tersimpan dibuka dari daftar dan langsung bisa diubah; tidak ada status Draf, Ajukan, atau Posting, dan tidak ada aksi Batal/Void di menu Lain-lain. Koreksi hanya dua: **ubah di tempat** atau **hapus** (tombol tempat sampah merah).
2. Ubah: ganti nilai lalu Simpan. Jurnal yang sama (nomor JV tetap) ditulis ulang tanpa konfirmasi dan tanpa jurnal pembalik. Log Aktifitas mencatat operasi Buat, Ubah, Hapus beserta pengguna, waktu, dan nomor versi jurnal (v1 lalu v2).
3. Hapus: satu konfirmasi "yakin akan melakukan penghapusan data", lalu proses lewat antrean latar. Baris jurnal hilang; header nomor JV masih bisa dibaca tanpa baris (pola yang sama dengan jurnal kosong di Area 5). Log mencatat Hapus.
4. Penolakan baru muncul setelah konfirmasi dan simpan, sebagai item gagal di antrean (Batal/Edit), bukan saat dokumen dibuka:
   - Dokumen yang sudah dicocokkan dengan rekening koran: "tidak dapat diubah/dihapus".
   - Penerimaan Barang yang barisnya sudah dipakai Faktur Pembelian: tidak dapat dihapus.
   - Faktur yang sudah ada pembayarannya: tidak dapat dihapus.
5. Periode tertutup tidak ada sebagai status periode. Penggantinya **Preferensi → Pembatasan → Tanggal Transaksi** dengan empat pilihan: Tidak dibatasi, rentang waktu, tanggal tertentu, atau sejumlah hari setelah akhir periode (kunci bergulir). Mode tanggal tertentu punya dua tingkat: **Peringati** jika tanggal di luar rentang, atau **Cegah**; plus daftar pengguna pengecualian dan pilihan "Semua Transaksi" atau "Transaksi berjurnal".
6. Dengan Cegah sebelum 17/12/2026, mengubah Faktur Penjualan bertanggal 01/12/2026 ditolak "Tanggal data diluar dari rentang yang di perbolehkan". Ubah dan hapus dokumen lama ikut terkunci karena aturan dibaca dari tanggal dokumen.

### Field penting dan validasi

- Tidak ada tanggal koreksi: ubah dan hapus selalu bekerja di tanggal dokumen asli, sehingga laporan periode lalu berubah diam-diam bila periode tidak dikunci.
- Kunci tanggal adalah preferensi perusahaan, bukan per periode; tidak ada riwayat buka-tutup, dan pengguna pengecualian bisa menembusnya.
- Dokumen terkunci (terekonsiliasi, dipakai dokumen lain, lunas) tetap tampil bisa diedit; pengguna baru tahu setelah menyimpan.
- Pesan penolakan menyebut dokumen penghalang secara umum ("Rincian Faktur Pembelian", "sudah ada pembayarannya"), tanpa nomor dokumennya.

### Jurnal dan efek

| Aksi | Efek di buku besar |
| --- | --- |
| Ubah 110104.2026.12.00005 dari 600.000.000 ke 600.000 | JV.2026.12.00012 ditulis ulang: Debit PPh 23 Pembelian 600.000, Kredit Bank Fiktif IDR 600.000; nilai lama hilang dari buku besar, tersisa di log versi |
| Hapus 110104.2026.12.00005 | Baris JV.2026.12.00012 hilang, header nomor tersisa tanpa baris; saldo bank kembali seolah tidak pernah ada |
| Ubah penerimaan terekonsiliasi, hapus RI terfakturkan, hapus faktur lunas | Ditolak, jurnal tidak berubah |
| Ubah faktur bertanggal sebelum kunci | Ditolak, jurnal tidak berubah |

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Dokumen terposting diubah di tempat, jurnal ditulis ulang | Tolak | ADR 0003 dan 0007: Journal Entry final, tanpa `UPDATE`/`DELETE`. Risiko bila ditiru: laporan yang sudah dikirim ke bank atau DJP berubah tanpa jejak di buku besar, dan rekonsiliasi atau SPT lama tidak bisa direproduksi. Kita: Void dengan Jurnal Pembalik bertanggal void, lalu dokumen baru. |
| Hapus dokumen terposting | Tolak | ADR 0015: hapus hanya selama Draf. Risiko: nomor resmi hilang dari urutan (Document Sequence tanpa celah) dan auditor tidak bisa menelusuri transaksi yang pernah ada. |
| Log Aktifitas dengan versi jurnal | Lampaui | ERP-JSM sudah punya Document Trail (pembuat, pengaju, pemosting, pemvoid) per dokumen; karena jurnal tidak pernah berubah, jejak versi tidak diperlukan. Tambahkan tampilan Document Trail di setiap form, bukan dialog terpisah yang bisa macet. |
| Kunci untuk dokumen terekonsiliasi | Adopsi | Void Customer Payment atau Kas & Bank yang sudah dicocokkan dengan rekening koran harus ditolak lewat Pemeriksaan Void (ADR 0015) sampai pencocokannya dibatalkan. |
| Tolak hapus dokumen yang dipakai dokumen lain | Adopsi | Sama dengan Pemeriksaan Void ADR 0015 (Sales Invoice dengan pelunasan `POSTED` tidak boleh di-void); perluas ke Goods Receipt yang sudah ditagih AP Bill dan Delivery Order yang sudah difakturkan. |
| Penolakan baru muncul setelah konfirmasi dan simpan | Lampaui | Tampilkan prasyarat sebelum aksi: tombol Void nonaktif dengan alasan dan nomor dokumen penghalang (tautan), karena pemeriksaan Void bisa dijalankan sebagai baca-saja. |
| Pembatasan Tanggal Transaksi sebagai preferensi | Adaptasi | ERP-JSM memakai Fiscal Period `OPEN`/`CLOSED` yang ditutup berurutan dan ditahan dokumen `SUBMITTED` (GLOSSARY), lebih ketat dan tercatat. Ambil dari Accurate dua hal: mode Peringati sebelum Cegah (misal peringatan untuk tanggal di periode lalu yang masih terbuka) dan kunci bergulir N hari setelah akhir bulan sebagai pengingat tutup periode, bukan pengganti. |
| Pengguna pengecualian yang menembus kunci tanggal | Tolak | Risiko: satu akun bisa mengubah periode yang sudah dilaporkan tanpa membuka periode. Kita: hanya aksi Buka kembali Fiscal Period oleh Permission khusus, tercatat. |
| Void pada tanggal asli | Tolak | ADR 0007 sudah menolak; Accurate tidak punya void, jadi tidak ada pembanding langsung. Koreksi atas periode tertutup tetap lewat Jurnal Pembalik di periode terbuka. |

### Status di ERP-JSM

- Sudah ada: siklus Draf → Ajukan → Posting → Void untuk Manual Journal dan Sales Invoice (ADR 0015), Jurnal Pembalik bertanggal void (ADR 0007), Fiscal Period dengan Tutup dan Buka kembali, Document Trail, Pemeriksaan Void untuk Sales Invoice yang sudah dilunasi.
- Belum ada: rekonsiliasi bank (sehingga belum ada kunci dokumen terekonsiliasi), Pemeriksaan Void untuk Goods Receipt dan Delivery Order, mode peringatan tanggal, tampilan alasan Void nonaktif sebelum aksi.
- Berbeda: tidak ada ubah atau hapus setelah Posting, dan tidak ada pengecualian pengguna atas periode tertutup.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Ubah dokumen tersimpan | tidak ada (Void lalu dokumen baru) |
| Hapus dokumen | hapus Draf saja |
| Log Aktifitas | Document Trail |
| Pembatasan Tanggal Transaksi | Fiscal Period (Tutup / Buka kembali) |
| Dicocokkan dengan rekening koran | belum ada (rekonsiliasi bank) |

## Area 8: Laporan

Data fiktif: seluruh transaksi Area 1 sampai 7 per 18 Des 2026; laporan Laba/Rugi (Standar) 1 sampai 18 Des 2026, Neraca (Standar) per 18 Des 2026, Histori Buku Besar akun Penjualan (lewat telusur), Rincian Umur Piutang, Rincian Umur Utang, Kartu Stok Persediaan dan Rincian Nilai Persediaan untuk Toner Fiktif B. Tidak ada yang diekspor atau diunduh.

### Alur Accurate

1. Daftar Laporan berupa kategori di kiri (Memorize, Keuangan, Buku Besar, Kas & Bank, Piutang, Penjualan, Utang, Pembelian, Persediaan, Gudang, Pajak, Pemeriksaan, dan lain-lain) dan kartu laporan di kanan dengan satu kalimat penjelasan. Kategori Piutang saja berisi sekitar 20 laporan; Keuangan punya varian Standar, Multi Periode, Multi Year, Perbandingan Periode, Perbandingan Anggaran, Kuartal, Induk Skontro, Arus Kas langsung/tak langsung, dan rasio keuangan.
2. Klik kartu membuka dialog Parameter Laporan (tab Umum dan Kolom): rentang tanggal atau per tanggal, Cabang, Mata Uang, dan opsi tampilan (hanya total, akun induk, akun anak, saldo nol, saldo akun induk). Laporan barang wajib memilih Barang & Jasa.
3. Hasil tampil sebagai pratinjau halaman cetak (kop perusahaan, judul, rentang, "Tercetak pada", nomor halaman) di sub-tab sendiri. Toolbar: ubah parameter, Rancangan (desain cetak), segarkan, cetak, simpan ke Memorize, favorit, ekspor, perbesar/perkecil.
4. Angka di laporan bisa diklik: Penjualan di Laba/Rugi membuka Histori Buku Besar akun itu (tanggal, tipe transaksi, nomor bukti, keterangan, debit, kredit) di sub-tab baru.
5. Jurnal tiap dokumen dibaca dari menu Lain-lain → Rincian Jurnal pada form dokumen; tidak ada daftar jurnal yang menampilkan nomor dokumen sumber di sebelah nomor JV, sehingga penelusuran memakai keterangan otomatis ("Faktur Penjualan Ke ...").

### Field penting dan validasi

- Nomor jurnal sendiri (JV.2026.12.000nn) terpisah dari nomor dokumen; urutannya mengikuti waktu simpan, bukan tanggal dokumen (Saldo Awal pelanggan 15 Nov mendapat JV.2026.11.00001, faktur 1 Des mendapat JV.2026.12.00004).
- Neraca menghitung Laba Tahun Ini langsung dari akun laba rugi; tidak ada jurnal penutup.
- Mata uang asing di Neraca tetap pada kurs historis: Bank Fiktif USD 176.600.000 (10.000 @16.000 + 1.000 @16.600) dan Piutang Usaha USD 16.500.000; tidak ada revaluasi akhir periode yang terlihat.
- Umur piutang dikelompokkan per mata uang lalu pelanggan, nilai dalam mata uang faktur (USD 1.000), kolom Belum Jatuh Tempo, 1-30, 31-60, 61-90, 91-120, lebih dari 120; Sisa Kredit (lebih bayar 800.000) tampil di kepala pelanggan, terpisah dari faktur.
- Umur utang memperlakukan retur sebaliknya: PRT.2026.12.00001 tampil sebagai baris negatif -577.200 di antara faktur.
- Kartu Stok hanya kuantitas (masuk, keluar, akhir, gudang); nilainya di laporan lain, Rincian Nilai Persediaan, yang tidak memuat gudang. Pengiriman yang belum difakturkan sudah mengurangi stok.

### Jurnal dan efek

Semua jurnal yang tersisa di demo (23 nomor), dibaca lewat Rincian Jurnal:

| JV | Dokumen | Debit | Kredit |
| --- | --- | --- | --- |
| 2026.11.00001 (15 Nov) | Saldo awal piutang LAMA-001 | Piutang Usaha IDR 11.100.000 | Equitas Saldo Awal 11.100.000 |
| 2026.12.00001 | Saldo awal Bank USD | Bank Fiktif USD 160.000.000 (USD 10.000 @16.000) | Equitas Saldo Awal 160.000.000 |
| 2026.12.00002 | Saldo awal Bank IDR | Bank Fiktif IDR 500.000.000 | Equitas Saldo Awal 500.000.000 |
| 2026.12.00003 | Saldo awal Laptop Fiktif A | Persediaan 70.000.000 | Equitas Saldo Awal 70.000.000 |
| 2026.12.00004 | SI.2026.12.00001 jasa, DPP 11/12 | Piutang Usaha IDR 11.100.000 | Penjualan 10.000.000; PPN Keluaran 1.100.000 |
| 2026.12.00005 | SI.2026.12.00002 2 Laptop | Piutang Usaha IDR 22.200.000; Beban Pokok Penjualan 14.000.000 | Penjualan 20.000.000; PPN Keluaran 2.200.000; Persediaan 14.000.000 |
| 2026.12.00006 | SI.2026.12.00003 USD tanpa PPN | Piutang Usaha USD 16.500.000 (USD 1.000 @16.500) | Penjualan 16.500.000 |
| 2026.12.00007 | Penerimaan LAMA-001 dan SI.2026.12.00001 | Bank Fiktif IDR 15.900.000; PPh 23 Penjualan 200.000 | Piutang Usaha IDR 16.100.000 |
| 2026.12.00008 | Penerimaan SI.2026.12.00002 lebih bayar | Bank Fiktif IDR 23.000.000 | Piutang Usaha IDR 22.200.000 + 800.000 (dua baris) |
| 2026.12.00009 | SI.2026.12.00004 uang muka | Piutang Usaha IDR 5.550.000 | Uang Muka Penjualan IDR 5.000.000; PPN Keluaran 550.000 |
| 2026.12.00010 | Penerimaan lain jasa giro | Bank Fiktif IDR 200.000; Pajak Jasa Giro 50.000 | Pendapatan Jasa Giro 250.000 |
| 2026.12.00011 | Pembayaran lain sewa | Beban Sewa Gedung 1.000.000 | Bank Fiktif IDR 1.000.000 |
| 2026.12.00012 | Pembayaran 110104.2026.12.00005 (dihapus) | tanpa baris | |
| 2026.12.00013 | Transfer IDR ke USD | Bank Fiktif USD 16.600.000 (USD 1.000 @16.600); Beban Adm. Bank 6.500 | Bank Fiktif IDR 16.606.500 |
| 2026.12.00014 | RI.2026.12.00001 10 Toner | Persediaan 5.200.000 | Hutang Pembelian Belum Ditagih 5.200.000 |
| 2026.12.00015 | PI.2026.12.00001 | Hutang Pembelian Belum Ditagih 5.200.000; PPN Masukan 572.000 | Utang Usaha IDR 5.772.000 |
| 2026.12.00016 | PI.2026.12.00002 jasa PPh 23 | Beban Operasional Lainnya 10.000.000 | Utang Usaha IDR 9.800.000; PPh 23 Pembelian 200.000 |
| 2026.12.00017 | Pembayaran PI.2026.12.00001 | Utang Usaha IDR 5.772.000 | Bank Fiktif IDR 5.772.000 |
| 2026.12.00018 | Faktur pembelian yang disimpan ulang | tanpa nilai (dua baris nol) | |
| 2026.12.00019 | PRT.2026.12.00001 retur 1 Toner | Utang Usaha IDR 577.200 | Persediaan 520.000; PPN Masukan 57.200; baris Beban Pokok Penjualan nol |
| 2026.12.00020 | IA.2026.12.00002 Toner -1 | Equitas Saldo Awal 520.000 | Persediaan 520.000 |
| 2026.12.00021 | IA.2026.12.00003 Toner +2 | Persediaan 1.200.000 | Equitas Saldo Awal 1.200.000 |
| 2026.12.00022 | DO.2026.12.00001 1 Toner | Persediaan Terkirim 536.000 | Persediaan 536.000 |

- SI.2026.12.00002 mengakui HPP di faktur (bukan di pengiriman) karena tidak ada Pengiriman Pesanan; SI.2026.12.00003 tidak memuat PPN dan tidak ada selisih kurs karena belum dibayar.
- Laba/Rugi 1 sampai 18 Des: Penjualan 46.500.000, Beban Pokok Penjualan 14.000.000, Laba Kotor 32.500.000, Beban Operasional 11.000.000, pendapatan dan beban non operasional bersih 193.500, Laba Bersih 21.693.500.
- Neraca 18 Des: Jumlah Aset 781.746.300 sama dengan Jumlah Liabilitas dan Ekuitas. Kas dan Bank 692.321.500 (IDR 515.721.500), Piutang 27.350.000, Persediaan 61.360.000 (termasuk Persediaan Terkirim 536.000), PPN Masukan 514.800, PPh 23 Penjualan 200.000; Utang Usaha IDR 9.222.800, Uang Muka Penjualan 5.000.000, PPN Keluaran 3.850.000, PPh 23 Pembelian 200.000; Equitas Saldo Awal 741.780.000, Laba Tahun Ini 21.693.500.
- Saldo lawan arah dinetokan diam-diam: Piutang Usaha IDR 10.850.000 sudah dikurangi lebih bayar 800.000, dan Utang Usaha IDR 9.222.800 sudah dikurangi debit retur 577.200; neraca tidak memindahkannya ke liabilitas atau aset.
- Rincian Nilai Persediaan Toner cocok dengan buku besar: nilai akhir 4.824.000 untuk 9 unit (rata-rata 536.000); ditambah Laptop 56.000.000 sama dengan saldo Persediaan 60.824.000.

### Putusan

| Temuan Accurate | Putusan | Alasan |
| --- | --- | --- |
| Telusur dari angka laporan ke Histori Buku Besar | Adopsi | Pola paling berguna di laporan; ERP-JSM perlu tautan dari Profit and Loss dan Balance Sheet ke General Ledger akun itu dengan rentang yang sama, lalu dari baris ke dokumen sumber. |
| Jurnal punya nomor sendiri, dokumen sumber hanya di keterangan | Tolak | GLOSSARY: Journal Entry memakai nomor dokumen sumbernya. Risiko bila ditiru: auditor harus mencocokkan dua nomor dan nomor JV yang dihapus (Area 7) meninggalkan celah tanpa penjelasan. |
| Laba Tahun Ini dihitung langsung di Neraca | Adopsi | Sama dengan GLOSSARY Balance Sheet (Laba Tahun Berjalan tanpa Closing Entry). |
| Neraca tanpa revaluasi valas | Lampaui | ADR 0003 menyimpan `amount_tx` dan `amount_base`; tambahkan revaluasi akhir periode (selisih kurs belum terealisasi untuk kas, piutang, utang valas) sebagai dokumen yang dijurnal dan dibalik awal bulan berikutnya. Perlu grill. |
| Saldo lawan arah dinetokan di akun kontrol | Lampaui | Umur piutang dan utang menampilkan kredit dan retur per pihak, tetapi Balance Sheet menetokannya. Tampilkan saldo kredit pelanggan sebagai liabilitas dan debit pemasok sebagai aset (reklasifikasi laporan, bukan jurnal), sesuai penyajian SAK. |
| Umur piutang per mata uang dengan Sisa Kredit di kepala | Adopsi | Nilai dalam mata uang faktur mencegah aging valas tercampur kurs. |
| Retur tampil negatif di umur utang, kredit terpisah di umur piutang | Tolak | Satu aturan untuk keduanya: kredit (lebih bayar, retur, Nota Kredit) tampil sebagai baris pengurang berlabel jelas di kedua laporan. |
| Kartu Stok kuantitas dan laporan nilai terpisah tanpa gudang | Lampaui | Stock Ledger ERP-JSM menyimpan nilai per barang per Warehouse; satu kartu stok dengan kolom kuantitas, nilai, dan rata-rata berjalan, bisa disaring per Warehouse. |
| Pratinjau halaman cetak sebagai tampilan utama | Adaptasi | Kop dan tanggal cetak berguna untuk arsip, tetapi tampilan layar harus tabel interaktif (urut, saring, telusur); cetak dan ekspor dari tabel yang sama. ERP-JSM sudah punya ekspor Trial Balance dan General Ledger. |
| Banyak varian laporan (Multi Periode, Perbandingan Anggaran, Rasio) | Adaptasi | Satu laporan dengan parameter perbandingan (periode sebelumnya, tahun lalu) lebih mudah dirawat daripada kartu terpisah; anggaran dan rasio ditunda. |
| Memorize parameter laporan | Adopsi | Simpan parameter sebagai laporan favorit per User. |

### Status di ERP-JSM

- Sudah ada: General Ledger, Trial Balance, Profit and Loss, Balance Sheet berbasis Report Line SAK EP, saringan Cost Center, ekspor Trial Balance dan General Ledger.
- Belum ada: telusur dari laporan ke General Ledger dan dokumen, umur piutang/utang (menunggu Customer Payment dan AP Bill), kartu stok (menunggu modul `inventory`), revaluasi valas, laporan favorit.
- Berbeda: Journal Entry bernomor dokumen sumber; jurnal tidak pernah kosong atau dihapus, jadi buku besar tidak punya nomor tanpa baris.

### Istilah

| Accurate | GLOSSARY ERP-JSM |
| --- | --- |
| Laba/Rugi (Standar) | Profit and Loss |
| Neraca (Standar) | Balance Sheet |
| Histori Buku Besar | General Ledger |
| Laba Tahun Ini | Laba Tahun Berjalan |
| Rincian Umur Piutang / Utang | belum ada |
| Kartu Stok Persediaan | belum ada (dari Stock Ledger) |
| Rincian Nilai Persediaan | belum ada (dari Stock Ledger) |
| Memorize | belum ada |

## Checklist paritas

Kemampuan Accurate yang harus ada (atau sengaja diganti) sebelum ERP-JSM layak dipakai untuk siklus penjualan, pembelian, kas, dan stok. Status per 21 Des 2026, sesudah Slice Kas & Bank, Pelunasan Piutang, Nota Kredit (spec #134, #144, #154). Baris `Belum` adalah calon Slice berikutnya.

| Kemampuan | Putusan | ERP-JSM sekarang | Slice |
| --- | --- | --- | --- |
| Penerimaan pelanggan melunasi banyak faktur, sebagian per faktur | Adopsi | Ada (#148) | selesai |
| PPh 23 dipotong pelanggan saat penerimaan | Lampaui (Withholding Certificate) | Ada (#149, koreksi lewat Nota Kredit #162) | selesai |
| Lebih bayar dan pemakaian kredit | Adaptasi (Customer Credit) | Ada (#151, #161; Pengembalian Dana #163) | selesai |
| Diskon pelunasan cepat | Lampaui (dari Payment Term) | Ada (#150); server belum menolak lewat batas hari (#198) | selesai |
| Selisih kurs terealisasi | Adopsi | Belum | Slice Valas, belum dijadwalkan |
| Uang muka penjualan ber-PPN dan pemotongannya | Adaptasi | Belum (Penerimaan Pelanggan tanpa alokasi ditolak) | Slice sendiri, belum dijadwalkan |
| Retur penjualan atas faktur | Adaptasi (Nota Kredit) | Ada (#186–#189, #161) | selesai |
| Penerimaan dan pembayaran lain | Adopsi | Ada (#138, #139) | selesai |
| Transfer antar rekening, termasuk valas | Adopsi | Ada tanpa valas (#141) | valas: Slice Valas |
| Rekonsiliasi bank dan kunci dokumen terekonsiliasi | Lampaui (impor CSV) | Ada tanpa impor CSV (#137, #142) | impor CSV: belum dijadwalkan |
| Saldo bank tidak minus tanpa izin | Lampaui | Ada (#140) | selesai |
| Pesanan, penerimaan barang, faktur pembelian, pembayaran | Adopsi | Rancangan ADR 0005 | `procurement` |
| PPh 23 pembelian dan bukti potong keluar | Lampaui | Rancangan ADR 0004 | `procurement` |
| Selisih harga penerimaan vs faktur | Lampaui (GRIR, three-way match) | Rancangan ADR 0005 | `procurement` |
| Retur pembelian atas faktur lunas | Lampaui (Vendor Credit) | Belum | `procurement` |
| Penyesuaian persediaan (tambah, kurang, atur stok) | Adopsi | Rancangan | `inventory` |
| Pemindahan gudang dua langkah | Adopsi | Belum di GLOSSARY | `inventory` |
| Pengiriman barang dan HPP | Adaptasi (perlu grill) | Rancangan | `inventory` |
| Rata-rata bergerak | Adopsi | Rancangan ADR 0005 (per gudang) | `inventory` |
| Koreksi dokumen terposting | Tolak (Void) | Ada (semua dokumen; Nota Kredit untuk faktur) | semua |
| Kunci periode | Adaptasi (Fiscal Period) | Ada | semua |
| Jejak audit per dokumen | Lampaui (Document Trail) | Ada | semua |
| Laba rugi, neraca, buku besar, neraca saldo | Adopsi | Ada | selesai |
| Telusur angka laporan ke buku besar dan dokumen | Adopsi | Belum | laporan, belum dijadwalkan |
| Umur piutang dan utang per mata uang | Adopsi | Piutang ada dalam mata uang dasar (#152) | utang: `procurement`; per mata uang: Slice Valas |
| Kartu stok bernilai per gudang | Lampaui | Belum | `inventory` |
| Revaluasi valas akhir periode | Lampaui (perlu grill) | Belum | Slice Valas, belum dijadwalkan |
| Laporan favorit | Adopsi | Belum | laporan, belum dijadwalkan |

## Daftar Lampaui (urut nilai terbesar)

1. **Withholding Certificate dan tanda pemotong PPh 23 di Customer** (Area 2, 3): bukti potong `PENDING`/`RECEIVED` dengan nomor, tanggal, lampiran, dan laporan yang tertunggak. Pelanggan B2B outsourcing hampir selalu memotong PPh 23; Accurate hanya menyimpan teks bebas, jadi kredit pajak yang belum dibuktikan tidak terlihat.
2. **Koreksi lewat Void dengan Jurnal Pembalik, dengan prasyarat terlihat sebelum aksi** (Area 7): laporan yang sudah dikirim tidak pernah berubah; tombol Void nonaktif menyebut dokumen penghalang beserta tautannya.
3. **Impor mutasi bank dan pencocokan berbasis aturan** (Area 4): rekonsiliasi semua rekening tanpa bergantung pada e-Banking.
4. **PPh 23 pembelian dari Tax Code dan bukti potong keluar** (Area 5): menggantikan baris biaya negatif yang dihitung manual.
5. **Three-way match dengan toleransi per Vendor** (Area 5): selisih harga dan kuantitas terlihat saat Ajukan, bukan setelah jurnal penerimaan ditulis ulang.
6. **Kode transaksi Faktur Pajak diturunkan dari Tax Code dan divalidasi di form** (Area 3, 5): menghapus kelas kesalahan DPP 11/12 dengan kode 01 yang muncul di setiap faktur dan retur.
7. **Retur selalu dari dokumen asal, menghasilkan Customer/Vendor Credit** (Area 3, 5): retur faktur lunas tanpa jalan pintas "Tanpa Faktur".
8. **Saldo bank tidak boleh minus kecuali rekening cerukan** (Area 4): mencegah salah ketik seperti 600 juta lolos.
9. **Diskon pelunasan otomatis dari Payment Term** (Area 3).
10. **Revaluasi valas akhir periode** (Area 8): neraca valas tidak tertahan di kurs historis.
11. **Penyajian saldo lawan arah** (Area 8): kredit pelanggan sebagai liabilitas, debit pemasok sebagai aset.
12. **Kartu stok bernilai per gudang** (Area 6, 8): satu laporan untuk kuantitas, nilai, dan rata-rata berjalan.
13. **Alasan penyesuaian persediaan per baris yang memetakan akun** (Area 6) dan Internal Goods Issue berdimensi.
14. **Pajak pemotongan di pembayaran dan penerimaan lain** (Area 4): PPh 23/4(2) tanpa harus membuat AP Bill.
15. **Lampiran wajib per jenis dokumen** (Area 1).
16. **Pratinjau jurnal yang dihitung ulang setiap perubahan** (Area 4).
17. **Document Trail tampil di setiap form** (Area 7).
18. **Tidak ada kegagalan diam-diam**: validasi master saat simpan, form tetap di tempat dengan field salah disorot (Area 1, 2).

## Daftar Tolak beserta risikonya

| Pola Accurate | Risiko bila ditiru | Pengganti di ERP-JSM |
| --- | --- | --- |
| Dokumen terposting diubah di tempat, jurnal ditulis ulang (Area 3, 5, 7) | Laporan yang sudah dikirim ke bank atau DJP berubah tanpa jejak di buku besar | Void dengan Jurnal Pembalik (ADR 0007, 0015) |
| Hapus dokumen terposting (Area 7) | Nomor resmi hilang; transaksi tidak bisa ditelusuri | Hapus hanya Draf |
| Simpan latar belakang dengan antrean (Area 3, 4, 5) | Pengguna mengira tersimpan padahal gagal; satu item gagal menahan antrean | Simpan sinkron |
| Validasi pajak setelah form ditutup (Area 3, 5) | Kesalahan ditemukan terlambat, isian harus dipulihkan | Validasi saat Ajukan |
| Saldo awal diketik di master (Area 1, 2) | Tidak ada dokumen, nomor, atau Void; piutang awal tanpa faktur | Dokumen saldo awal (ADR 0013, Inventory Adjustment) |
| Nomor piutang awal memakai urutan Faktur Penjualan (Area 2) | Urutan nomor faktur rusak | Nomor faktur lama apa adanya |
| Tarif pajak bisa diubah setelah dipakai, DPP 11/12 sakelar global, DPP sebagai persen desimal (Area 1, 2, 5) | Arti dokumen lama berubah; pembulatan | Tax Code tetap, rasio pecahan (ADR 0011) |
| Akun per pelanggan/pemasok (Area 2) | Akun kontrol tidak tunggal; subledger tidak rekonsil | Account Mapping terpusat (ADR 0013) |
| Akun induk dari akun detail (Area 1) | Akun berubah jadi header diam-diam | Header dan leaf terpisah |
| Baris bernilai negatif (Area 4, 5) | Jurnal sulit dibaca, PPh tidak terlacak | Debit/kredit eksplisit atau Tax Code |
| Akun selisih transfer bebas dipilih (Area 4) | Selisih kurs tersebar di akun acak | Account Mapping laba/rugi kurs |
| Jurnal kosong bernomor; jurnal bernomor sendiri (Area 5, 8) | Celah nomor tanpa penjelasan; dua nomor untuk satu transaksi | Journal Entry bernomor dokumen, wajib bernilai |
| Akun penyesuaian bawaan Ekuitas Saldo Awal (Area 6) | Kehilangan barang tidak tampil di laba rugi | Account Mapping selisih persediaan |
| Stok minus bisa dipaksa (Area 6) | Rata-rata tidak terdefinisi, HPP salah | `qty_on_hand >= 0` |
| Transit dihitung stok dapat dijual; gudang tujuan sama dengan asal (Area 6) | Janji kirim atas barang yang tidak ada | Stok tersedia hanya dari Warehouse fisik |
| Pengguna pengecualian menembus kunci tanggal (Area 7) | Periode yang sudah dilaporkan berubah | Buka kembali Fiscal Period dengan Permission |
| Retur negatif di umur utang, kredit terpisah di umur piutang (Area 8) | Pembaca salah membaca total umur | Satu aturan penyajian kredit |
| "Bayar" termasuk diskon (Area 3) | Faktur tersisa bila pengguna mengurangi Bayar | Rincian Dilunasi per komponen |
| Ditunda: Atribut Tambahan, Pelanggan Induk, Penangguhan, Cocokkan dengan AI (Area 1 sampai 5) | Kompleksitas tanpa kebutuhan nyata | Ditinjau ulang bila diminta |

## Pertanyaan terbuka untuk grill

1. **HPP saat Delivery Order atau saat Sales Invoice?** GLOSSARY: DO menjurnal Debit COGS / Credit Inventory. Accurate memakai Persediaan Terkirim sampai faktur (dikonfirmasi lagi di SI.2026.12.00005). Bila faktur sering terbit setelah tutup bulan, HPP jatuh di periode tanpa pendapatan.
2. **Customer Credit**: dokumen tersendiri dengan sisa yang dialokasikan, atau saldo kredit di `AR_TRADE`? Bagaimana Balance Sheet menyajikannya?
3. **Uang muka penjualan**: jenis dokumen sendiri (Customer Deposit) dengan PPN; hanya uang muka yang sudah diterima yang boleh dipotong? Bagaimana Faktur Pajak pelunasan menampilkan pengurang uang muka?
4. **Nota Kredit dan retur faktur lunas**: hasilnya kredit pelanggan atau refund; penomoran dan Nota Retur Coretax.
5. **Diskon pelunasan**: dihitung dari Payment Term, boleh diubah dengan alasan? Akun Diskon Penjualan sebagai Account Mapping?
6. **Kurs pajak per dokumen**: tambahkan ke ADR 0003 di samping `exchange_rate`?
7. **Revaluasi valas**: bulanan dengan pembalikan awal bulan, atau hanya saat tutup tahun? Satu akun laba/rugi kurs atau per mata uang?
8. **Pemindahan antargudang**: nilai keluar pada rata-rata gudang asal; perlu gudang/akun Persediaan Dalam Perjalanan?
9. **Saldo bank minus**: tolak keras atau peringatan, dan siapa yang boleh menandai rekening cerukan?
10. **Void dokumen kas yang sudah direkonsiliasi**: tolak sampai pencocokan dibatalkan?
11. **Kunci periode**: perlu mode peringatan untuk periode lalu yang masih terbuka, atau pengingat tutup periode N hari setelah akhir bulan?
12. **Sales Invoice langsung untuk usaha kecil**: boleh membuat Delivery Order otomatis dalam satu transaksi?
13. **Pajak di penerimaan/pembayaran lain**: Tax Code pemotongan (PPh 4(2) jasa giro, PPh 23 jasa) langsung di baris, atau wajib lewat AP Bill?
14. **Selisih persediaan**: Account Mapping `INVENTORY_ADJUSTMENT` tunggal atau akun per alasan; saldo awal stok saat go-live lewat Inventory Adjustment bertanda saldo awal?
