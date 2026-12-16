# ADR 0015: Siklus Source Document Dimiliki `finance`, Satu Adapter per Dokumen Didaftarkan di Composition Root

_Status: diterapkan (spec #80): fungsi wiring bersama, Posting Engine yang berbicara istilah pemanggil (#82, #83), module siklus dengan Jurnal Umum (#84), dan Faktur Penjualan (#85). `PendingDocumentCounter` dan `finance.PendingOnly` sudah dihapus._

Setiap **Source Document** (Manual Journal dan Sales Invoice sekarang, kelak Goods Receipt, AP Bill, Delivery Order, Customer Payment, Internal Goods Issue) menjalani siklus yang sama: Ajukan, Kembalikan ke Draf, Posting, dan Void, serta ubah dan hapus selama Draf. Siklus itu dijalankan oleh satu module di root package `finance`, bukan ditulis ulang per dokumen. Module ini mengunci dokumen `FOR UPDATE`, memeriksa versi dan status, menjalankan pemeriksaan dokumen beserta pemeriksaan Posting Engine (yang menahan Fiscal Period `FOR SHARE`), mengambil nomor Document Sequence, memanggil `PostJournal` atau `ReverseJournal`, dan mengubah konflik versi menjadi satu error yang sama. Tiap dokumen hanya menyediakan adapter kecil di atas store-nya sendiri: kunci baris, pemeriksaan dokumen per tahap (Ajukan atau Posting), satu tulisan status per transisi, hapus Draf, dan hitungan dokumen `SUBMITTED` per rentang tanggal. Adapter itu tinggal di modul pemilik dokumen, karena `finance` tidak boleh mengimpor store modul lain.

Posting menjalankan ulang setiap pemeriksaan Ajukan di dalam transaksi yang sama, karena master data yang dirujuk dokumen bisa berubah selama dokumen menunggu (GLOSSARY: Document Status). Pekerjaan khusus saat Ajukan, seperti membekukan identitas Customer dan menyalin Akun Pendapatan pada Sales Invoice, dilakukan adapter di pemeriksaan tahap Ajukan; bila pemeriksaan gagal, seluruh transaksi dibatalkan bersama tulisan itu.

Ubah Draf memeriksa versi lebih dulu: isian dokumen divalidasi di dalam fungsi tulis yang dijalankan siklus setelah kunci dan pemeriksaan versi, sehingga konflik versi menang atas error validasi di setiap dokumen.

Dokumen yang tahu jurnalnya tidak mungkin seimbang (Sales Invoice tanpa baris atau ber-Total 0) menyebut sebabnya sebagai pelanggarannya sendiri dan menandai pemeriksaannya `JournalIncomplete`; siklus lalu tidak mengulang `JOURNAL_UNBALANCED` dari Posting Engine.

Adapter didaftarkan ke `finance.New` oleh satu fungsi wiring yang dipakai aplikasi dan tes. Yang didaftarkan adalah pembangun adapter (`finance.DocumentAdapter`), yang dipanggil `finance.New` dengan Service yang akan dikembalikannya: pemeriksaan Sales Invoice mengunci Kode Pajak lewat `finance`, sedangkan `finance` membutuhkan adapternya saat dirakit. Pendaftaran itu sekaligus membuat penutupan Fiscal Period menghitung dokumen `SUBMITTED` jenis itu, sehingga ADR 0012 dijalankan lewat adapter dan `PendingDocumentCounter` yang dirakit terpisah tidak dipakai lagi. Mendaftarkan dokumen tidak mungkin lupa menyertakan pemeriksaan penutupan periode.

Dokumen komitmen yang berakhir di `APPROVED` (Purchase Order, Sales Order), mutasi stok saat Posting, dan **Closing Entry** di luar module ini. Bentuk untuk keduanya diputuskan saat dokumen pertamanya dibangun.

## Considered Options
- **Siklus ditulis per dokumen (keadaan Slice 3):** Ditolak. Dua salinan sudah menyimpang (pembacaan tanpa snapshot, urutan pemeriksaan versi berbeda, Posting yang tidak memeriksa ulang dengan cara sama), dan lima dokumen berikutnya akan menambah salinan.
- **Package tersendiri di luar `finance` (modul `document` atau `internal/platform`):** Ditolak. Status `POSTED` berarti terbentuk Journal Entry, yang menjadi wilayah `finance` (ADR 0003). Modul tanpa tabel dan tanpa istilah domain sendiri butuh aturan depguard baru, dan `platform` hanya berisi infrastruktur.
- **Satu method generik dengan aksi sebagai nilai:** Ditolak. Interface-nya lebih sempit, tetapi aksi yang sah per status tidak terlihat, dan adapter menerima satu struct tulisan yang sebagian field-nya diabaikan.
- **Generic per jenis dokumen dengan hook di setiap tulisan status:** Ditolak. Adapter menjadi paling lebar, dan tulisan status yang boleh mengerjakan apa saja menyebarkan logika dokumen kembali ke tempat yang tidak terlihat.
