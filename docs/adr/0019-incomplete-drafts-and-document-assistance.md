# ADR 0019: Draf Boleh Belum Lengkap, dan Bantuan Pengisian Mengingatkan Tanpa Memutuskan

_Status: diputuskan 23 Desember 2026, dikerjakan lewat spec #518. Pratinjau Entri Jurnal dan antrean pemeriksaan sudah diterapkan (#531), begitu juga alasan dikembalikan ke Draf (#532) harga terakhir dan catatan pemeriksaan (#533), serta Draf belum lengkap pada Sales Invoice dan Customer Deposit (#534), 29 Desember 2026, dan pada AP Bill, Vendor Deposit, Credit Note, Cash Receipt, Cash Disbursement, dan Manual Journal (#535), 30 Desember 2026; selebihnya belum. Bagian dari tahap 2 ADR 0018. Aturan di bawah melengkapi siklus di ADR 0015._

Prototipe F2 menunjukkan kebutuhan yang belum dilayani: menyimpan pekerjaan yang belum selesai, tahu sebab dokumen dikembalikan, dan melihat kejanggalan sebelum Posting. Dua prinsip dipakai untuk semuanya. Pertama, pekerjaan yang belum selesai hanya punya satu tempat, yaitu Draf. Kedua, aplikasi menolak hal yang pasti salah dan hanya mengingatkan hal yang bisa saja benar.

**Draf belum lengkap.** Draf cukup berisi pihak lawannya (misal Customer) dan tanggal. Baris yang belum lengkap boleh tersimpan. Kelengkapan diperiksa saat Ajukan, yang menolak dan menyebut setiap baris yang belum lengkap. Total Draf seperti itu adalah jumlah baris yang sudah lengkap, bertanda "Total sementara". Aturan ini berlaku untuk setiap **Source Document** berbaris, dimulai dari **Sales Invoice**. **Manual Journal** cukup berisi tanggal, **Cash Receipt** dan **Cash Disbursement** juga butuh **Cash Account**. Penerimaan Pelanggan, Pembayaran Vendor, Pengembalian Dana, Transfer, dan Saldo Awal tidak ikut.

**Alasan dikembalikan ke Draf.** Alasan wajib diisi bila yang mengembalikan bukan pengajunya, dan boleh kosong bila pengaju menarik dokumennya sendiri. Pelaku, waktu, dan alasan terakhir masuk **Document Trail** dan tampil di Draf sampai dokumen diajukan lagi. Aturan ini milik siklus, jadi berlaku untuk semua dokumen.

**Aksi banyak dokumen.** Ajukan, Cetak, dan ekspor Excel boleh sekaligus. Tiap dokumen diajukan dalam transaksinya sendiri. Yang gagal tetap Draf dan sebabnya disebut. Posting dan Void hanya satu per satu. Penggantinya antrean pemeriksaan menurut tanggal dokumen: periksa, Posting, lalu dokumen berikutnya.

**Ditolak, atau hanya diingatkan.**

| Keadaan | Perlakuan |
| --- | --- |
| Tanggal Faktur Pajak sesudah hari ini | Ditolak, karena yang dicatat adalah dokumen yang sudah terbit |
| Bulan Faktur Pajak berbeda dari bulan faktur | Peringatan |
| Tanggal Void sesudah hari ini | Peringatan. Dokumen bertanggal bulan depan hanya bisa di-void pada atau sesudah tanggalnya |
| No. PO sudah dipakai Customer yang sama | Catatan, karena satu PO jasa biasa ditagih tiap bulan |
| No. PO, Total, dan bulan faktur sama | Peringatan kemungkinan tagihan ganda |
| Tanggal di luar bulan berjalan, harga 0, tanpa **Tax Code**, tanpa **Cost Center** yang tidak diwajibkan | Peringatan sebelum Posting |

**Harga terakhir.** Diambil dari **Sales Invoice** `POSTED` terbaru untuk Customer, Item, dan satuan yang sama. Harga itu ditawarkan beserta nomor dan tanggal fakturnya, dan tidak pernah terisi sendiri. "Terbaru" berarti tanggal faktur paling akhir, lalu waktu Posting. Hanya faktur yang di-Void yang dilewati; faktur yang punya **Credit Note** tetap dihitung. Harga terakhir hanya untuk pemegang `sales_invoice.read`.

**Catatan pemeriksaan.** Server memberi catatan atas **Sales Invoice** `SUBMITTED`, dan tidak satu pun menghalangi Posting:
- Harga baris berbeda dari harga terakhir, naik atau turun berapa pun, dengan persen satu angka di belakang koma. Bila faktur terakhir menagih Item itu dengan beberapa harga, salah satunya sudah dianggap sama.
- No. PO kosong padahal tiga faktur `POSTED` terakhir Customer itu ber-No. PO. Angka tiga adalah asumsi yang belum dikonfirmasi Finance JSM.
- No. PO sudah dipakai, dan kemungkinan tagihan ganda, seperti pada tabel di atas. Keduanya membandingkan dengan faktur `SUBMITTED` dan `POSTED` lain milik Customer itu.

**Piutang di samping form.** Angkanya mengikuti izin **Receivables Aging** (`financial_report.read` atau `customer_payment.read`). Tanpa izin itu hanya termin pembayaran yang tampil.

**Pratinjau Entri Jurnal.** Dihitung server dari dokumen `SUBMITTED` dengan jalur yang sama seperti Posting, dan terlihat oleh siapa pun yang boleh membaca dokumennya.

**Penggantian Faktur Pajak.** Nomor lama, nomor baru, pelaku, dan waktunya masuk **Document Trail**.

**Status di daftar.** Daftar Sales Invoice menampilkan status pelunasan menggantikan "Diposting" dalam satu kolom. Ini tidak rancu, karena **Settlement** hanya ada pada faktur `POSTED`. Halaman detail tetap menampilkan keduanya.

## Considered Options
- **"Simpan sementara" di peramban (bentuk F2):** Ditolak. Ada dua macam pekerjaan yang belum selesai, dan yang di peramban tidak terlihat dari komputer lain serta hilang saat data peramban dihapus.
- **Draf tetap harus lengkap:** Ditolak. Pengguna yang menunggu satu harga terpaksa mengarang angka agar pekerjaannya tersimpan, dan angka itu bisa ikut diajukan.
- **Posting banyak dokumen sekaligus:** Ditolak. Pemeriksa menyetujui dokumen yang tidak dibacanya, sehingga pemisahan pembuat dan pemeriksa kehilangan artinya.
- **Menolak No. PO ganda:** Ditolak. Penagihan jasa bulanan atas satu PO adalah praktik biasa.
- **Mengisi harga terakhir secara otomatis:** Ditolak. Harga lama yang tidak diperiksa ikut tertagih tanpa ada yang memilihnya.
- **Menolak tanggal Void sesudah hari ini:** Ditolak. Dokumen bertanggal maju menjadi mustahil dibatalkan sampai tanggalnya tiba.
