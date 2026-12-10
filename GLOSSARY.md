# ERP Domain Glossary (Ubiquitous Language)

Satu konsep, satu nama di Database, Go Struct, OpenAPI, dan React UI. Dilarang membuat sinonim baru (misal: jangan gunakan *Bill* untuk pelanggan, jangan gunakan *Cancel/Delete* untuk *Void*).

Nama kanonik (judul tiap entri) dipakai di seluruh kode, termasuk kode React. Teks yang dibaca pengguna memakai **Label UI** berbahasa Indonesia yang tercatat di entrinya (`_Label UI_`); istilah tanpa Label UI ditampilkan dengan nama kanoniknya. Label UI juga hanya satu per konsep: terjemahan lain dilarang, dan label baru ditetapkan di glossary sebelum tampil di UI.

## Cross-Module Lifecycle
- **Document Status:** Siklus hidup baku seluruh dokumen transaksi:
  - `DRAFT`: Sedang diedit (memakai kode sementara `DRAFT-xxxx`, belum berdampak ke stok/jurnal).
  - `SUBMITTED`: Menunggu persetujuan (*Maker-Checker*).
  - `APPROVED`: Disetujui pada dokumen komitmen non-jurnal (`Purchase Order`, `Sales Order`) dan mendapat nomor resmi.
  - `POSTED`: Disahkan pada dokumen akuntansi/stok (`Goods Receipt`, `AP Bill`, `Delivery Order`, `Sales Invoice`, `Payment`, `Internal Goods Issue`, `Journal Entry`), mendapat nomor resmi, dan membentuk mutasi stok/jurnal atomik.
  - `VOIDED`: Dibatalkan setelah `APPROVED`/`POSTED` (otomatis membentuk jurnal/stok pembalik tanpa menghapus baris data).

## Deployment
- **Instance:** Satu deployment ERP khusus untuk satu klien B2B (satu aplikasi + satu database), dimiliki tepat satu **Company Settings**. _Hindari_: Tenant.
- **Provisioning:** Penyiapan awal satu **Instance** yang menetapkan **Company Settings**, **Base Currency**, Role `ADMINISTRATOR`, dan **User** administrator pertama sekaligus. Dilakukan tepat sekali per Instance.

## Core & Dimensions (`core_`)
- **Company Settings (`core_company_settings`):** Identitas PT tunggal pemilik instance (nama legal, NPWP, NITKU, alamat, logo, `base_currency_code`). Tepat satu per instance. Pemetaan COA bukan bagian dari Company Settings, melainkan milik **Account Mapping**. _Label UI_: Pengaturan Perusahaan.
- **Base Currency (`base_currency_code`):** Mata uang dasar pembukuan perusahaan, ditetapkan saat provisioning dan tidak dapat diubah lewat aplikasi. _Label UI_: Mata uang dasar.
- **NPWP:** Nomor Pokok Wajib Pajak badan, format 16 digit.
- **NITKU:** Nomor Identitas Tempat Kegiatan Usaha, format 22 digit, identitas lokasi/cabang wajib pajak untuk e-Faktur.

## Access Control (`core_`)
- **User (`core_users`):** Orang yang login ke instance, diidentifikasi oleh email. Tidak pernah dihapus, hanya dinonaktifkan. _Hindari_: Account (bentrok dengan **Account / COA**), Member, Operator.
- **Role (`core_roles`):** Kumpulan **Permission** bernama yang dikonfigurasi per instance dan diberikan ke **User** (satu User bisa memiliki banyak Role). Role sistem `ADMINISTRATOR` selalu ada. _Hindari_: Group, Jabatan.
- **Permission (`core_permissions`):** Hak tunggal berbentuk `<resource>.<action>` (misal `company_settings.update`) dari katalog tetap yang didefinisikan aplikasi, bukan oleh klien. Aksi baku: `create`, `read`, `update`, `submit`, `approve`, `post`, `void`. `update` hanya berlaku untuk master data & konfigurasi; dokumen transaksi diedit hanya saat `DRAFT` di bawah `create`. _Hindari_: Privilege, Access Right. _Label UI_: Izin.
- **Session (`core_sessions`):** Bukti login aktif seorang **User** yang dapat dicabut server kapan saja (logout atau User dinonaktifkan). _Hindari_: Token (sebagai istilah domain).
- **Document Sequence (`core_document_sequences`):** Generator nomor urut dokumen resmi tanpa celah (*no-gap*) yang dikunci dengan `SELECT ... FOR UPDATE` saat transisi ke `APPROVED` atau `POSTED`.
- **Cost Center (`core_cost_centers` / `cost_center_id`):** Dimensi unit organisasi atau divisi internal (misal: BPO, SysDev, Telco, GA/Backoffice).
- **Project (`core_projects` / `project_id`):** Dimensi kontrak layanan atau proyek klien B2B (terhubung ke `customer_id`) untuk pelacakan Laba-Rugi per proyek.
- **Item (`core_items` / `item_type`):** Master katalog barang/jasa yang terbagi menjadi 3 tipe mutlak:
  - `SERVICE`: Jasa non-stok (`is_stockable = false`; BPO, Manpower, Telco, Milestone SysDev, atau item Unearned Revenue).
  - `CONSUMABLE_ASSET`: Barang/perangkat operasional internal yang disimpan di gudang (`is_stockable = true`).
  - `TRADE_GOOD`: Barang dagang untuk dijual ke pelanggan (`is_stockable = true`).

## Finance & Accounting (`fin_`)
- **Account / COA (`fin_accounts`):** Bagan akun hirarkis. Hanya akun leaf (`is_postable = true`) yang boleh menerima jurnal. Memiliki flag validasi `is_cost_center_required` dan `is_project_required`.
- **Fiscal Period (`fin_fiscal_periods`):** Periode akuntansi bulanan berstatus `OPEN` atau `CLOSED`. Periode `CLOSED` menolak keras segala aksi posting dan void.
- **Posting Engine (`finance.PostingEngine`):** Service domain tunggal pembuat `JournalEntry` yang dipanggil secara sinkron di dalam `pgx.Tx` milik transaksi sumber.
- **Account Mapping (`fin_account_mappings`):** Tabel pemetaan kode kejadian bisnis (`GRIR_CLEARING`, `AR_TRADE`, `AP_TRADE`, `PPN_IN`, `PPN_OUT`, `PPH23_PREPAID`, `PPH23_PAYABLE`) ke `account_id`.
- **Journal Entry (`fin_journal_entries` & `fin_journal_entry_lines`):** Catatan buku besar berpasangan (*double-entry*) yang wajib memenuhi `SUM(debit_base) == SUM(credit_base)`.
- **Amount Tx vs Amount Base (`amount_tx`, `amount_base`):** `amount_tx` adalah nilai dalam mata uang dokumen (`currency_code`); `amount_base` adalah nilai dalam mata uang dasar perusahaan (IDR) hasil konversi dengan `exchange_rate`.
- **Tax Code (`fin_tax_codes`):** Master aturan pajak baris transaksi yang mengatur rasio **DPP Nilai Lain** (misal `11/12`), tarif PPN, dan tarif pemotongan PPh 23.
- **Withholding Certificate (`fin_withholding_certificates`):** Catatan Bukti Potong PPh (seperti PPh 23) dengan nomor dokumen pajak, tanggal, dan status `PENDING` atau `RECEIVED`.

## Inventory & Warehouse (`inv_`)
- **Warehouse (`inv_warehouses` / `warehouse_id`):** Lokasi fisik penyimpanan barang/perangkat operasional.
- **Warehouse Stock (`inv_warehouse_stocks`):** Saldo kuantitas (`qty_on_hand >= 0`) dan harga pokok rata-rata (`unit_cost_wma`) terkini per `(item_id, warehouse_id)`.
- **Stock Ledger (`inv_stock_ledger`):** Buku besar mutasi keluar/masuk barang (*append-only*) yang menghitung ulang `unit_cost_wma` menggunakan **Weighted Moving Average (WMA)**.
- **Internal Goods Issue (`inv_internal_goods_issues`):** Dokumen pengeluaran stok gudang untuk pemakaian internal/proyek yang otomatis menjurnal `Debit: Expense (cost_center_id, project_id) / Credit: Inventory`.
- **Inventory Adjustment (`inv_inventory_adjustments`):** Dokumen penyesuaian kuantitas/nilai stok (termasuk untuk input *Opening Stock* saat Go-Live).

## Procurement / P2P (`prc_`)
- **Vendor (`prc_vendors` / `vendor_id`):** Pemasok barang/jasa beserta atribut perpajakannya (NPWP & status PKP).
- **Purchase Order / PO (`prc_purchase_orders`):** Pesanan pembelian resmi ke `Vendor` untuk barang stok maupun jasa berkontrak.
- **Goods Receipt / GRN (`prc_goods_receipts`):** Penerimaan fisik barang stok di `Warehouse` berdasarkan `Purchase Order`, menambah stok WMA dan menjurnal `Debit: Inventory / Credit: GRIR_CLEARING`.
- **AP Bill (`prc_ap_bills`):** Tagihan resmi dari `Vendor` (berasal dari `Goods Receipt`, `Purchase Order` jasa, atau *Direct AP Bill* tanpa PO). Saat `POSTED`, langsung memotong dan menjurnal `PPH23_PAYABLE` sehingga hutang ke vendor tercatat *net*.
- **Vendor Payment (`prc_vendor_payments`):** Pembayaran pelunasan `AP Bill` dari akun kas/bank.

## Sales / O2C (`sls_`)
- **Customer (`sls_customers` / `customer_id`):** Klien B2B penerima layanan/barang beserta profil NPWP dan syarat pembayaran (*payment terms*).
- **Sales Order / SO (`sls_sales_orders`):** Kontrak/pesanan penjualan resmi dari `Customer`.
- **Delivery Order / DO (`sls_delivery_orders`):** Surat jalan pengiriman barang khusus item `TRADE_GOOD` dari `Sales Order` yang memotong stok gudang dan menjurnal `Debit: COGS / Credit: Inventory`.
- **Sales Invoice (`sls_sales_invoices`):** Tagihan resmi ke `Customer` (mendukung *partial/milestone invoicing* dari `Sales Order`). Dijurnal 100% *gross* (`DPP + PPN_OUT`) saat `POSTED`.
- **Customer Payment (`sls_customer_payments`):** Penerimaan pelunasan `Sales Invoice`. Jika `Customer` memotong PPh 23 saat bayar, selisihnya dijurnal ke `PPH23_PREPAID` dan dicatat pada `Withholding Certificate`.
