# ADR 0007: Manual Journal Terpisah dari Buku Besar Immutable, Pembalikan Bertanggal Void, & Maker-Checker via Permission

**Manual Journal** adalah dokumen sumber biasa (`fin_manual_journals`), sama seperti `Goods Receipt` atau `Sales Invoice`. Dokumen ini boleh diedit dan dihapus selama `DRAFT`, lalu saat `POSTED` memanggil **Posting Engine** untuk membuat **Journal Entry**. Buku besar (`fin_journal_*`) hanya berisi Journal Entry yang sudah final sejak dibuat, sehingga larangan `DELETE` di ADR 0003 berlaku tanpa pengecualian. Setiap baris Journal Entry menyimpan `side` (`DEBIT`/`CREDIT`) dengan `amount_tx`/`amount_base` yang selalu positif. Rumus `SUM(debit_base) == SUM(credit_base)` di ADR 0003 dibaca sebagai "total `amount_base` sisi debit = total `amount_base` sisi kredit".

Void membuat **Reversing Journal Entry** pada **tanggal void** yang dipilih User. Tanggal itu tidak boleh lebih awal dari tanggal jurnal asli, dan harus jatuh di Fiscal Period `OPEN`. Periode jurnal asli boleh sudah `CLOSED`, karena koreksinya tercatat di periode yang masih terbuka dan Journal Entry asli tidak disentuh. Penolakan void pada periode `CLOSED` di ADR 0003 dibaca terhadap tanggal void ini.

Siklus `DRAFT → SUBMITTED → POSTED → VOIDED` mengikuti ADR 0002. Pemisahan tugas (*maker-checker*) ditegakkan lewat Permission (`manual_journal.submit` vs `.post`), bukan dengan melarang User yang sama melakukan kedua langkah. Larangan berbasis identitas akan mengunci Instance yang baru punya satu administrator. Pelakunya tetap dicatat (`submitted_by`, `posted_by`, `voided_by`).

## Considered Options
- **Status `DRAFT`/`POSTED` langsung di `fin_journal_entries`:** Ditolak. Buku besar akan berisi baris setengah jadi, dan larangan `DELETE` butuh pengecualian.
- **Kolom `debit_*`/`credit_*` terpisah per baris:** Ditolak. Baris bisa terisi di kedua sisi, sehingga perlu CHECK tambahan untuk sesuatu yang `side` cegah sejak awal.
- **Void pada tanggal jurnal asli:** Ditolak. Koreksi atas periode yang sudah `CLOSED` menjadi mustahil tanpa membuka ulang periode tersebut.
- **Pembuat ≠ pemeriksa berdasarkan User:** Ditunda di sini, lalu diputuskan untuk langkah persetujuan di ADR 0026. Untuk Posting kini tersedia sebagai pengaturan yang awalnya mati, di **Approval Settings** (#591).
