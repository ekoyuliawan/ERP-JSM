# ADR 0018: Antarmuka Mengikuti Arah F2: Bingkai Grafit, Menu Atas, dan Susunan yang Dimiliki Modul Bersama

_Status: tahap 1 diterapkan (spec #262), dengan tampilan **Klasik** (#263). Bingkai gelap, menu atas, dan kepala detail yang gelap diganti ADR 0024; bagian lain tetap berlaku. Dua pemeriksaan oleh manusia masih ditunda, jadi tahap 1 belum diterima sepenuhnya: pembaca layar (#289), serta demo yang diperbarui dan percobaan staf JSM (#290). Tahap 2 dikerjakan lewat spec #518 sebelum #290, kecuali piutang Pelanggan di samping form dan riwayat penggantian Faktur Pajak (diputuskan `ekoyuliawan` 28 Desember 2026). Dasar susunannya prototipe F2 (`frontend/prototype/f2/` di branch lokal prototipe, commit 38b5a04), yang tidak digabung ke `main`._

Tampilan bawaan Ant Design dengan sidebar cukup untuk bekerja, tetapi tidak terasa premium dan membuat setiap jenis halaman punya kebiasaannya sendiri. Aplikasi beralih ke arah F2: bingkai grafit gelap (menu, judul, status, aksi, dan angka kunci) mengelilingi isi yang terang.

**Yang tetap dan yang bebas.** Yang diputuskan di sini adalah susunan dan cara kerja: bingkai gelap dengan isi terang, menu atas, susunan tiap jenis layar, Enter yang berpindah isian, total yang selalu terlihat, dan pemeriksaan sebelum Posting. Huruf, ukuran, jarak, corak warna, sudut, bayangan, ikon, bentuk grafik, dan animasi sengaja tidak diputuskan di sini, termasuk huruf yang dipakai prototipe. Tiket pertama membandingkan dua atau tiga usulan di atas layar F2, pengguna memilih, lalu nilainya dikunci di satu berkas tema. Syarat huruf hanya tiga: dilayani dari aplikasi sendiri, berlisensi terbuka, dan angkanya sejajar di kolom. Kontras teks minimal 4,5:1.

**Gaya.** Semua warna, jarak, dan sudut berasal dari token tema Ant Design. Yang tidak tercapai lewat token ditulis sebagai CSS Modules, hanya di modul bersama dan hanya dengan nilai token. Halaman tetap tidak boleh punya gaya sendiri, dan ESLint menjaganya. Tidak ada pustaka gaya baru.

**Susunan tiap layar.**
- **Menu:** Beranda, Penjualan, Kas & Bank, Keuangan, Laporan, dan Pengaturan. Modul baru menambah satu entri. Entri yang tidak boleh dibuka pengguna tidak ditampilkan. Ctrl K membuka halaman dan membuat dokumen. Tombol ? menampilkan daftar pintasan.
- **Halaman detail:** satu susunan untuk semua **Source Document**. Kepala gelap memuat nomor, status, aksi, dan paling banyak tiga angka kunci yang ditentukan tiap dokumen. Di bawahnya ada lembar isi (data, baris, total) dan kolom samping (dokumen terkait, **Document Trail**). Kop perusahaan hanya ada di cetakan, karena tidak membantu pemeriksaan.
- **Beranda:** halaman pertama setelah login. Isinya posisi kas, **Receivables Aging**, dan pekerjaan yang menunggu. Tiap bagian memakai izin baca sumbernya, dan bagian tanpa izin tidak ditampilkan sama sekali. Pengguna tanpa satu pun bagian melihat tautan ke halaman yang boleh ia buka. Kesehatan Sistem pindah ke Pengaturan.

**Dua tahap.** Tahap 1 menerapkan tampilan dan cara kerja dengan data yang sudah dilayani API. Tahap 2 menambah kemampuan yang membutuhkan API baru, dan spec-nya ditulis setelah staf JSM mencoba tahap 1 dengan pekerjaan sungguhan.

| Tahap 1 | Tahap 2 |
| --- | --- |
| Tema, menu, daftar, detail, form, master, laporan | Sisa dan status pelunasan di daftar, angka ringkasan |
| Beranda: saldo, umur piutang, jumlah pekerjaan | Beranda: grafik kas, aktivitas terbaru |
| Ctrl K untuk halaman dan membuat dokumen, daftar pintasan | Pencarian dokumen, pengurutan, dokumen sebelumnya, berikutnya, dan terakhir dibuka, jawaban "Cara mengerjakan" |
| Daftar "Perlu diperiksa" sebelum Posting, dari isi dokumen | Pratinjau Entri Jurnal, peringatan No. PO ganda |
| Salin faktur, buat Penerimaan dari faktur | Harga terakhir, piutang Pelanggan di samping form, aksi banyak dokumen |
| Batas panjang nama dan alamat, teks "tidak ditemukan" dan "dibatalkan", kurangi gerak | Draf belum lengkap, alasan pengembalian, riwayat penggantian Faktur Pajak |

Aturan bisnis tahap 2 ada di ADR 0019.

**Urutan tahap 1** mengikuti modul bersama, bukan menu: tema dan kerangka, daftar, detail, form (dimulai dari Faktur Penjualan), master, laporan dan halaman berpola sendiri, lalu Beranda. Tiap langkah digabung ke `main` begitu selesai. Demo baru diperbarui setelah semuanya selesai, sehingga calon pengguna tidak melihat campuran tampilan lama dan baru.

**Lebar dan aksesibilitas.** Lebar 1200px ke atas dirancang penuh. Pada 1024 sampai 1199px semua fungsi terjangkau dan tabel bergulir di dalam kartunya. Di bawah itu halaman bisa dibuka, tetapi tidak dirancang khusus. Kontras dan nama isian diperiksa otomatis di CI untuk tiap jenis halaman, dan pembaca layar diperiksa manual satu kali. Animasi mati bila perangkat memintanya. Mode gelap di luar cakupan.

## Considered Options
- **Sidebar dipertahankan dengan warna baru:** Ditolak. Sidebar mengambil 240px dari lebar yang dibutuhkan tabel dan baris dokumen, sedangkan menunya hanya dipakai saat berpindah.
- **Mengganti tampilan per menu (Penjualan dulu, lalu Kas & Bank):** Ditolak. Modul bersama harus melayani dua tampilan sekaligus, dan pengguna berpindah di antara keduanya sepanjang hari.
- **Satu branch besar yang digabung saat semuanya selesai:** Ditolak. Pekerjaan lain terus mengubah modul yang sama, jadi konfliknya menumpuk dan reviewnya terlalu besar.
- **Tampilan dan API baru dalam satu spec:** Ditolak. Tampilan baru tertahan oleh fitur yang belum tentu dibutuhkan, padahal percobaan staf bisa mengubah prioritasnya.
- **Tailwind atau pustaka gaya lain:** Ditolak. Ada dua sumber nilai desain, padahal token Ant Design sudah berupa variabel CSS.
- **Menyalin kode prototipe:** Ditolak. Kode itu menimpa kelas dalam Ant Design di sekitar seratus tempat, sehingga rapuh saat Ant Design diperbarui, dan memakai data tiruan.
- **Kotak terkunci di Beranda untuk bagian tanpa izin:** Ditolak. Kotak itu memberi tahu adanya data yang tidak boleh dilihat dan tidak membantu pekerjaan pengguna.
