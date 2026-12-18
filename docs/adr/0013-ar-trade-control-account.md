# ADR 0013: Akun Piutang Usaha sebagai Akun Kontrol yang Tertutup bagi Jurnal Umum

Saldo Akun yang dipetakan ke `AR_TRADE` harus selalu sama dengan total piutang yang tercatat per Customer di modul `sales`. Karena itu Posting Engine hanya menerima baris pada Akun itu dari dokumen piutang (Sales Invoice, kelak Customer Payment dan Saldo Awal Piutang) dan menolak sumber lain, termasuk **Manual Journal** dan **Closing Entry**. Pemetaan `AR_TRADE` pertama harus ke Akun yang belum punya baris jurnal, dan pemetaannya dikunci begitu Akun itu memiliki baris jurnal (biasanya dari Sales Invoice `POSTED` pertama; tetap terkunci setelah faktur itu di-void, karena jurnal pembaliknya juga baris di Akun itu), karena mengganti Akunnya akan memecah piutang ke dua Akun dan membuka Akun lama bagi Jurnal Umum. `PPN_OUT` sengaja tidak dikunci, karena penyetoran PPN bulanan (PPN Keluaran dikurangi PPN Masukan) memang dibukukan lewat Jurnal Umum.

Akibatnya, saldo awal piutang saat Go-Live (ADR 0003, *Open AR*) tidak bisa lewat Jurnal Umum. Saldo itu masuk lewat dokumen Saldo Awal Piutang per faktur lama, yang sudah dibangun (spec #144, tiket #147) dan dilunasi lewat Customer Payment.

## Considered Options
- **Jurnal Umum tetap boleh ke `AR_TRADE`, rekonsiliasi diserahkan ke akuntan:** Ditolak. Selisih antara Buku Besar dan piutang per Customer bisa muncul tanpa jejak, dan Umur Piutang tidak bisa dipercaya.
- **Saldo awal piutang lewat Sales Invoice biasa dengan Item khusus:** Ditolak. Akun Item wajib Akun Pendapatan, dan faktur lama tidak boleh memakai nomor resmi faktur baru.
