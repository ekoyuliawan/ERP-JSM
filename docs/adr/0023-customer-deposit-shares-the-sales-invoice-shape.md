# ADR 0023: Uang Muka Pelanggan Berbagi Bentuk dengan Faktur Penjualan, Dibedakan oleh `kind`

_Status: diputuskan 28 Desember 2026 dan diterapkan (spec #488)._

**Customer Deposit** adalah jenis dokumen sendiri dengan nomor, izin, dan jurnalnya sendiri, tetapi kepalanya sama dengan **Sales Invoice**: Pelanggan, tanggal, jatuh tempo, Termin beku, PPN, Faktur Pajak, dan diterima lewat **Customer Payment**. Karena itu keduanya disimpan di satu tabel `sls_sales_invoices` dengan kolom `kind` dan dijalankan satu implementasi, menurut pola ADR 0017 dan 0021. Semua kueri atas kepala dokumen menyaring `kind`, atau sengaja mengembalikannya bila memang membaca keduanya (Umur Piutang, faktur terbuka, Laporan PPN). `draft_code` dan `number` unik per `kind`, sedangkan nomor Faktur Pajak unik lintas kedua jenis.

Isinya satu nilai (Keterangan, Nominal, Kode Pajak), disimpan sebagai satu baris tanpa **Item** dan Akun Pendapatan, sehingga aturan PPN, PPh 23, dan pembulatan memakai kode yang sama dengan faktur. Jurnalnya Debit `AR_TRADE` sebesar Total, Kredit `SALES_DEPOSIT` sebesar Nominal, dan Kredit `PPN_OUT`: uang muka bukan pendapatan, dan PPN-nya terutang saat ditagih atau diterima. Akun `SALES_DEPOSIT` ditolak di baris Faktur Penjualan dan baris kas, supaya saldonya hanya bergerak lewat uang muka dan pemotongannya; **Manual Journal** tetap boleh, karena bukan akun kontrol.

## Considered Options
- **Tabel sendiri untuk uang muka:** Ditolak. Penerimaan, Umur Piutang, Faktur Pajak, dan Laporan PPN harus menggabungkan dua sumber dan menulis aturan yang sama dua kali.
- **Faktur Penjualan biasa dengan baris ke Akun Uang Muka Penjualan:** Ditolak. Sisa uang muka per Pelanggan tidak terlacak, dan faktur pelunasan tidak tahu PPN mana yang sudah dipungut.
- **Uang diterima dulu sebagai Kredit Pelanggan tanpa tagihan:** Ditolak. PPN atas uang muka tidak tercatat dan Faktur Pajaknya tidak punya dokumen asal.
