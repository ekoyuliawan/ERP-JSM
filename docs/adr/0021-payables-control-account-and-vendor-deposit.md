# ADR 0021: Utang Usaha adalah Akun Kontrol, dan Uang Muka Vendor Berbagi Bentuk dengan Tagihan

_Status: diputuskan 26 Desember 2026 dan diterapkan (spec #436). Diputuskan menurut kebiasaan aplikasi ERP di Indonesia, karena belum ada orang Finance JSM yang dapat mengonfirmasi._

Saldo Akun `AP_TRADE` harus selalu sama dengan utang yang tercatat per **Vendor**, dengan alasan dan aturan yang sama dengan `AR_TRADE` (ADR 0013): hanya dokumen utang (**AP Bill**, **Vendor Deposit**, **Vendor Payment**, **Opening Payable**) yang boleh menjurnalnya, pemetaan pertamanya ke Akun tanpa baris jurnal, dan pemetaannya terkunci sesudahnya. `PPN_IN`, `PPH23_PAYABLE`, `PURCHASE_DISCOUNT`, dan `PURCHASE_DEPOSIT` tetap terbuka, karena penyetoran pajak dibukukan lewat Kas Keluar atau Jurnal Umum.

Karena Akun itu tertutup, semua yang mengurangi utang harus punya tempat di dokumennya: PPh 23 dari **Tax Code**, pajak lain dan retensi sebagai **Bill Deduction**, selisih kecil sebagai Potongan di Vendor Payment. Tanpa itu, sisa yang tidak dibayar akan menggantung selamanya.

**Vendor Deposit** adalah jenis dokumen sendiri dengan nomor dan izinnya sendiri, seperti Uang Muka Pembelian di Accurate. Isinya sama dengan tagihan: nomor dari Vendor, jatuh tempo, PPN, PPh 23, dan dilunasi oleh Vendor Payment. Karena itu keduanya disimpan di satu tabel dan dijalankan satu implementasi yang dibedakan oleh `kind`, menurut pola ADR 0017. Hanya Vendor Deposit yang sudah lunas yang dapat dipotong dari AP Bill; memotong yang belum dibayar berarti mengurangi utang dengan uang yang belum keluar. PPN dan PPh 23-nya ikut dipotong sebanding, karena sudah dibukukan saat uang muka ditagih.

AP Bill membawa dua tanggal. Tagihan bertanggal Desember bisa baru tiba setelah Desember `CLOSED`, sehingga satu tanggal memaksa pengguna memalsukan tanggal tagihan atau membuka periode. Jatuh tempo mengikuti tanggal tagihan, sedangkan jurnal, nomor, dan **Payables Aging** mengikuti tanggal pembukuan.

## Considered Options
- **Satu tanggal seperti Accurate dan Sales Invoice:** Ditolak karena alasan di atas. Faktur sendiri terbit pada tanggal yang kita tentukan, sedangkan tagihan Vendor tidak.
- **Uang muka sebagai baris Akun Aset di AP Bill biasa, lalu dikurangi lewat Bill Deduction:** Ditolak. Sisa uang muka per Vendor tidak terlacak, dan PPN pelunasannya dihitung tangan.
- **PPh 23 dipotong saat pembayaran, seperti contoh jurnal Mekari Jurnal dan sisi penjualan kita:** Ditolak; ADR 0004 tetap berlaku. Kita yang memotong, sehingga angkanya sudah pasti saat tagihan dibukukan. Accurate menjurnalnya dengan cara yang sama.
- **Baris memakai Barang/Jasa seperti Accurate:** Ditunda sampai Purchase Order dan stok. Biaya rutin tidak membutuhkan katalog, dan pengaturan pembelian per Item menuntut seam di ADR 0014.
