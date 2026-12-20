# ADR 0012: Penutupan Fiscal Period Menanyai Modul Lain lewat Interface yang Disuntikkan

_Status: berlaku, dijalankan lewat adapter Source Document (ADR 0015): hitungan dokumen `SUBMITTED` kini fungsi `CountSubmitted` adapter yang didaftarkan ke `finance.New`, menggantikan interface penghitung terpisah. Pola yang sama dipakai Neraca (ADR 0016): `finance.ReceivableSubledger`, fungsi piutang neto per Customer yang disuntikkan `sales` ke `finance.New` dan dibaca dalam transaksi snapshot laporan._

Fiscal Period tidak boleh ditutup selama masih ada dokumen `SUBMITTED` bertanggal di dalamnya, dan dokumen itu kini juga hidup di luar `finance` (Sales Invoice di `sales`, kelak AP Bill, Goods Receipt, dan seterusnya). Modul lain sudah mengimpor `finance` untuk Posting Engine, sehingga `finance` tidak boleh balik mengimpor mereka. Karena itu `finance` mendefinisikan interface kecil "penghitung dokumen menunggu posting per Fiscal Period". Setiap modul pemilik dokumen menyediakan implementasinya, dan composition root (`main`) menyuntikkannya ke `finance.New`. `CloseFiscalPeriod` memanggil semuanya di dalam `pgx.Tx` yang sama dan menolak dengan jumlah per jenis dokumen. Submit di modul mana pun menahan Fiscal Period-nya `FOR SHARE` lewat method publik `finance`, seperti Manual Journal, sehingga tidak ada dokumen yang masuk di antara hitungan dan penutupan.

## Considered Options
- **`finance` membaca tabel `sls_`/`prc_`/`inv_` langsung lewat SQL:** Ditolak. Isolasi modul (`depguard`) hanya menjaga impor Go, sehingga skema modul lain diam-diam menjadi kontrak `finance`.
- **Tabel bersama di `core` berisi semua dokumen `SUBMITTED`:** Ditolak. Setiap transisi status harus menulis ke dua tempat, dan keduanya bisa menyimpang.
