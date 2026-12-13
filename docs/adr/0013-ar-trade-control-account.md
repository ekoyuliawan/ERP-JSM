# ADR 0013: Akun Piutang Usaha sebagai Akun Kontrol yang Tertutup bagi Jurnal Umum

Saldo Akun yang dipetakan ke `AR_TRADE` harus selalu sama dengan total piutang yang tercatat per Customer di modul `sales`. Karena itu Posting Engine menolak baris **Manual Journal** pada Akun itu. Hanya dokumen piutang (Sales Invoice, kelak Customer Payment dan Saldo Awal Piutang) yang boleh menyentuhnya. Pemetaan `AR_TRADE` juga dikunci begitu ada satu Sales Invoice `POSTED`, karena mengganti Akunnya akan memecah piutang ke dua Akun dan membuka Akun lama bagi Jurnal Umum. `PPN_OUT` sengaja tidak dikunci, karena penyetoran PPN bulanan (PPN Keluaran dikurangi PPN Masukan) memang dibukukan lewat Jurnal Umum.

Akibatnya, saldo awal piutang saat Go-Live (ADR 0003, *Open AR*) tidak bisa lewat Jurnal Umum. Saldo itu masuk lewat dokumen Saldo Awal Piutang per faktur lama, yang dibangun bersama Customer Payment.

## Considered Options
- **Jurnal Umum tetap boleh ke `AR_TRADE`, rekonsiliasi diserahkan ke akuntan:** Ditolak. Selisih antara Buku Besar dan piutang per Customer bisa muncul tanpa jejak, dan Umur Piutang tidak bisa dipercaya.
- **Saldo awal piutang lewat Sales Invoice biasa dengan Item khusus:** Ditolak. Akun Item wajib Akun Pendapatan, dan faktur lama tidak boleh memakai nomor resmi faktur baru.
