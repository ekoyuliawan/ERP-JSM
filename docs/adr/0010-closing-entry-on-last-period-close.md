# ADR 0010: Jurnal Penutup Dibuat saat Periode Terakhir Ditutup, Bersifat Tambahan, & Laba Belum Ditutup Dihitung Virtual

Tutup tahun bukan aksi tersendiri. Saat Fiscal Period terakhir sebuah Fiscal Year ditutup, sistem memposting **Closing Entry** di dalam `pgx.Tx` yang sama. Entri ini bertanggal hari terakhir Fiscal Year dan dibuat selagi periode itu masih `OPEN`, baru setelah itu periode menjadi `CLOSED`. Dengan urutan ini, Fiscal Lock di ADR 0003 tetap berlaku tanpa pengecualian. Closing Entry menolkan saldo **kumulatif** setiap Akun Pendapatan dan Beban per Cost Center ke Akun `RETAINED_EARNINGS` dari **Account Mapping**. Penutupan berurutan menjamin tahun-tahun sebelumnya sudah ditutup, sehingga saldo kumulatif itu sama dengan sisa tahun ini.

Membuka kembali periode terakhir tidak membatalkan Closing Entry. Penutupan berikutnya memposting Closing Entry tambahan hanya untuk sisa saldo yang muncul selama periode terbuka. Bila tidak ada sisa, tidak ada dokumen dan tidak ada nomor yang terpakai. Setiap Closing Entry adalah dokumen sistem sendiri bernomor `JP/{YYYY}/{SEQ:2}`, sehingga aturan "satu Journal Entry `ORIGINAL` per dokumen sumber" tetap utuh.

Karena tahun boleh belum ditutup saat tahun berikutnya sudah berjalan, Balance Sheet tidak bergantung pada Closing Entry. Laba Tahun Berjalan dihitung dari awal Fiscal Year tanggal laporan tanpa Closing Entry tahun itu, dan laba tahun-tahun sebelumnya yang belum ditutup digabung ke Saldo laba. Akibatnya Balance Sheet akhir tahun bernilai sama sebelum dan sesudah tutup tahun. Profit and Loss tidak pernah memuat Closing Entry.

## Considered Options
- **Membalik Closing Entry saat periode terakhir dibuka kembali, lalu membuat yang baru penuh saat ditutup ulang:** Ditolak. Setiap siklus buka-tutup menambah dua Journal Entry besar ke Buku Besar tanpa informasi baru. Closing Entry tambahan hanya mencatat apa yang benar-benar berubah.
- **Aksi "Tutup Tahun Fiskal" terpisah setelah 12 periode `CLOSED`:** Ditolak. Tanggal Closing Entry jatuh di periode yang sudah `CLOSED`, sehingga Posting Engine butuh pengecualian Fiscal Lock.
- **Tanpa Closing Entry (Laba Ditahan sepenuhnya virtual, pola Xero/QuickBooks):** Ditolak. Auditor di Indonesia mengharapkan jejak jurnal penutup, dan saldo awal Pendapatan/Beban di Trial Balance tahun baru seharusnya nol.
