# ADR 0024: Menu di Rel Kiri, Kepala Terang, dan Tabel Selebar Jendela (Tampilan 4B)

_Status: diputuskan `ekoyuliawan` 28 Desember 2026, diterapkan seluruhnya (spec #518, tiket #519 sampai #540, selesai 30 Desember 2026). Mengganti bingkai gelap, menu atas, dan kepala dokumen gelap di ADR 0018; bagian lain ADR 0018 tetap._

Demo pertama dinilai terlalu polos, dan tampilan Klasik tidak lagi menjadi keharusan. Pengguna memilih arah "Galeri" lalu meminta audit ketat untuk pemakaian ERP, dengan syarat seleranya kalah bila audit berkata lain. Rancangan pertama mendapat 50 dari 108, dan hasil perbaikannya, **4B**, mendapat 94. Penilaian itu atas gambar rancangan; aplikasinya sendiri mendapat 83 dari 108 (#540). Yang dipilih di sini tetap susunan dan cara kerja, sedangkan huruf, warna, dan ukuran hanya ditulis di berkas tema.

**Rel kiri menggantikan menu atas.** Rel gelap selebar 96px memuat Beranda dan semua modul, berikon dan berlabel. Modul membuka panel berisi halamannya, dan panel menutup sesudah dipakai. ADR 0018 menolak sidebar karena mengambil 240px dari lebar tabel. Rel hanya mengambil 96px, mengembalikan satu baris tinggi layar, dan masih muat bila modul Persediaan ditambahkan. Di bawah 1024px menu tetap berada di balik satu tombol. Gambar 4B menulis 80px; pada lebar itu kata "Pengaturan" hanya berjarak 0,6 piksel dari tepi kotak aktifnya, sehingga rel dilebarkan agar setiap kata berjarak minimal 8 piksel (#635).

**Hanya rel yang gelap.** Kepala halaman, judul, dan kepala dokumen terang seperti isinya, sehingga mata tidak berpindah antara gelap dan terang sepanjang hari.

**Satu layar kerja, satu wilayah gulir.** Pada daftar, laporan, dan form berbaris, halaman setinggi jendela dan hanya tabelnya yang bergulir. Judul, filter, kepala kolom, total, dan tombol simpan selalu terlihat. Tabel memakai seluruh lebar tanpa kartu. Detail dokumen, Beranda, dan master bergulir sebagai halaman biasa.

**Rapat, tetapi terbaca.** Baris tabel satu baris teks setinggi 36px, atau 30px bila jendela pendek (paling tinggi 760px). Nama yang panjang dipotong dengan elipsis dan terbaca utuh saat ditunjuk atau difokus. Nominal tidak pernah dipotong atau turun baris, dan kolomnya memuat 13 digit. Teks terkecil 13px.

**Warna bermakna satu.** Kuning hanya untuk satu tombol langkah berikutnya di tiap layar. Ungu untuk yang dipilih, yang berfokus, dan tautan. Hijau, jingga, dan merah untuk keadaan. Modul yang sedang dibuka ditandai petak lavender lembut di rel, dengan ikon dan namanya ungu, supaya petak logo tetap satu-satunya yang putih (`ekoyuliawan`, 31 Desember 2026); segi enam berwarna modul di belakang ikonnya dibuang karena mengganggu mata (keluhan `ekoyuliawan`, 31 Desember 2026). Status selalu berupa ikon dan kata.

**Yang tidak dipakai lagi walau disukai**, karena audit menemukannya memperlambat kerja: foto di belakang judul, kotak ikon berwarna di tiap baris, angka kas raksasa, faktur berbentuk kertas sebagai panggung utama, dan ikon menu berwarna-warni.

**Perilaku tidak ikut berganti.** Alamat halaman, pintasan, konfirmasi Posting dan Void, pemeriksaan "Perlu diperiksa", dan aturan fokus tetap seperti sekarang, kecuali tiket menyebutnya. Cetakan tidak berubah.

## Considered Options
- **Menu atas dipertahankan:** Ditolak. Enam modul, pencarian, dan akun berebut satu baris dan sudah menyusut di 1200px, sedangkan modul Persediaan masih akan datang.
- **Sidebar 240px dengan semua halaman terbuka:** Ditolak, dengan alasan ADR 0018: lebarnya diambil dari tabel.
- **Isi di dalam kartu bertepi:** Ditolak untuk daftar, laporan, dan form. Tepinya memakan sekitar 48px dan dua baris, sehingga di layar 1280 x 600 hanya 4 baris faktur yang terlihat, dibanding 14.
- **Kepala dokumen tetap gelap:** Ditolak. Angka kunci terbaca di pita putih, dan bidang gelap besar di samping rel gelap membuat isi terasa sempit.
