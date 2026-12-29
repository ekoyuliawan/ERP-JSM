# ADR 0004: Pajak B2B Indonesia (DPP Nilai Lain, PPN, PPh 23) & Dimensi Akuntansi

## Konteks
Operasional B2B Indonesia (Manpower Outsourcing, BPO, Telco, System Dev) membutuhkan pemisahan baris objek pajak vs non-pajak (reimbursement gaji), formula DPP Nilai Lain (misal rasio `11/12`), perlakuan asimetris PPh 23 antara sisi AR vs AP, serta laporan laba-rugi per divisi dan proyek klien.

## Keputusan
- **Line-Level Tax & DPP Nilai Lain:** Pajak dihitung di level baris (`sls_sales_invoice_lines` / `prc_ap_bill_lines`) merujuk ke `fin_tax_codes` yang menyimpan rasio formula DPP (pecahan bilangan bulat, lihat ADR 0011), tarif PPN (`PPN_OUT` / `PPN_IN`), dan tarif pemotongan PPh 23 (konfigurabel, tidak boleh hardcode `2%`).
- **PPh 23 Sisi Sales (AR - Saat Settlement):** `Sales Invoice` dijurnal 100% gross (`DPP + PPN_OUT`) saat `POSTED`, kecuali PPN yang dipungut Customer, yang tidak masuk piutang (ADR 0025). Potongan `PPH23_PREPAID` baru dijurnal saat `Customer Payment` ketika pelanggan memotong pembayaran, disertai pembuatan catatan `Withholding Certificate` (`fin_withholding_certificates`) berstatus `PENDING` atau `RECEIVED`.
- **PPh 23 Sisi Procurement (AP - Saat Bill Posted):** Potongan `PPH23_PAYABLE` langsung dihitung dan dijurnal saat `AP Bill` berstatus `POSTED`, sehingga saldo Hutang Usaha (`AP_TRADE`) ke `Vendor` tercatat net siap bayar.
- **Dimensi Akuntansi Berbasis Flag COA:** Setiap baris dokumen transaksi dan `fin_journal_entry_lines` memiliki kolom `cost_center_id` dan `project_id`. Validasi wajib/opsional dikendalikan secara dinamis oleh flag `is_cost_center_required` dan `is_project_required` pada `fin_accounts`.

## Alternatif yang ditolak
- **Pajak di Level Header Dokumen:** Gagal menangani tagihan split-billing Manpower Outsourcing (baris reimbursement bebas pajak + baris management fee kena PPN & PPh 23 dalam satu faktur).
- **Potong PPh 23 AR di Awal Saat Invoice Terbit:** Menyulitkan rekonsiliasi piutang ketika pelanggan terlambat menyerahkan Bukti Potong atau telanjur membayar 100% gross.
- **Hardcode Kewajiban Cost Center/Project via Prefix Nomor Akun (`4xxx/5xxx/6xxx`):** Kaku terhadap perubahan bagan akun klien B2B baru.

## Konsekuensi
Sistem patuh terhadap praktik perpajakan B2B Indonesia dan mampu menyajikan laporan Laba-Rugi per `Cost Center` maupun per `Project` secara akurat tanpa hardcode aturan pajak.
