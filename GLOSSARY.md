# ERP Domain Glossary (Ubiquitous Language)

Satu konsep, satu nama di Database, Go Struct, OpenAPI, dan React UI. Dilarang membuat sinonim baru (misal: jangan gunakan *Bill* untuk pelanggan, jangan gunakan *Cancel/Delete* untuk *Void*).

Nama kanonik (judul tiap entri) dipakai di seluruh kode, termasuk kode React. Teks yang dibaca pengguna memakai **Label UI** berbahasa Indonesia yang tercatat di entrinya (`_Label UI_`); istilah tanpa Label UI ditampilkan dengan nama kanoniknya. Label UI juga hanya satu per konsep: terjemahan lain dilarang, dan label baru ditetapkan di glossary sebelum tampil di UI.

## Cross-Module Lifecycle
- **Document Status:** Siklus hidup baku seluruh dokumen transaksi:
  - `DRAFT`: Sedang diedit (memakai kode sementara `DRAFT-xxxx`, belum berdampak ke stok/jurnal).
  - `SUBMITTED`: Menunggu persetujuan (*Maker-Checker*).
  - `APPROVED`: Disetujui pada dokumen komitmen non-jurnal (`Purchase Order`, `Sales Order`) dan mendapat nomor resmi.
  - `POSTED`: Disahkan pada dokumen akuntansi/stok (`Goods Receipt`, `AP Bill`, `Delivery Order`, `Sales Invoice`, `Payment`, `Internal Goods Issue`, `Manual Journal`), mendapat nomor resmi, dan membentuk mutasi stok/jurnal atomik.
  - `VOIDED`: Dibatalkan setelah `APPROVED`/`POSTED` (otomatis membentuk jurnal/stok pembalik tanpa menghapus baris data).
  - _Label UI_: Draf (`DRAFT`), Diajukan (`SUBMITTED`), Disetujui (`APPROVED`), Diposting (`POSTED`), Dibatalkan (`VOIDED`).
  - _Label UI_ aksi: Ajukan (`DRAFT → SUBMITTED`), Kembalikan ke Draf (`SUBMITTED → DRAFT`, ditarik pengaju atau ditolak pemeriksa), Posting (`SUBMITTED → POSTED`, oleh pemeriksa), Void (`POSTED → VOIDED`, dengan tanggal void dan alasan).

## Deployment
- **Instance:** Satu deployment ERP khusus untuk satu klien B2B (satu aplikasi + satu database), dimiliki tepat satu **Company Settings**. _Hindari_: Tenant.
- **Provisioning:** Penyiapan awal satu **Instance** yang menetapkan **Company Settings**, **Base Currency**, Role `ADMINISTRATOR`, dan **User** administrator pertama sekaligus. Dilakukan tepat sekali per Instance.

## Core & Dimensions (`core_`)
- **Company Settings (`core_company_settings`):** Identitas PT tunggal pemilik instance (nama legal, NPWP, NITKU, alamat, logo, `base_currency_code`, bulan awal **Fiscal Year**). Tepat satu per instance. Pemetaan COA bukan bagian dari Company Settings, melainkan milik **Account Mapping**. _Label UI_: Pengaturan Perusahaan; bulan awal: Bulan awal Tahun Fiskal.
- **Base Currency (`base_currency_code`):** Mata uang dasar pembukuan perusahaan, ditetapkan saat provisioning dan tidak dapat diubah lewat aplikasi. _Label UI_: Mata uang dasar.
- **NPWP:** Nomor Pokok Wajib Pajak badan, format 16 digit.
- **NITKU:** Nomor Identitas Tempat Kegiatan Usaha, format 22 digit, identitas lokasi/cabang wajib pajak untuk e-Faktur.

## Access Control (`core_`)
- **User (`core_users`):** Orang yang login ke instance, diidentifikasi oleh email. Tidak pernah dihapus, hanya dinonaktifkan. _Hindari_: Account (bentrok dengan **Account / COA**), Member, Operator.
- **Role (`core_roles`):** Kumpulan **Permission** bernama yang dikonfigurasi per instance dan diberikan ke **User** (satu User bisa memiliki banyak Role). Role sistem `ADMINISTRATOR` selalu ada. _Hindari_: Group, Jabatan.
- **Permission (`core_permissions`):** Hak tunggal berbentuk `<resource>.<action>` (misal `company_settings.update`) dari katalog tetap yang didefinisikan aplikasi, bukan oleh klien. Aksi baku: `create`, `read`, `update`, `submit`, `approve`, `post`, `void`. `update` hanya berlaku untuk master data & konfigurasi; dokumen transaksi diedit hanya saat `DRAFT` di bawah `create`. _Hindari_: Privilege, Access Right. _Label UI_: Izin.
- **Session (`core_sessions`):** Bukti login aktif seorang **User** yang dapat dicabut server kapan saja (logout atau User dinonaktifkan). _Hindari_: Token (sebagai istilah domain).
- **Document Sequence (`core_document_sequences`):** Generator nomor urut dokumen resmi tanpa celah (*no-gap*) per jenis dokumen dan periode reset, yang dikunci dengan `SELECT ... FOR UPDATE` saat transisi ke `APPROVED` atau `POSTED`. Format dan aturan reset (`NEVER`, `YEARLY`, `MONTHLY`, menurut kalender) disimpan di database (token `{YYYY}`, `{MM}`, `{SEQ:n}`); nomor mengikuti tanggal dokumen, bukan waktu transisi.
- **Cost Center (`core_cost_centers` / `cost_center_id`):** Dimensi unit organisasi atau divisi internal (misal: BPO, SysDev, Telco, GA/Backoffice). Kodenya unik tanpa membedakan huruf besar/kecil dan tidak berubah setelah dibuat; namanya boleh diubah. Tidak pernah dihapus, hanya dinonaktifkan. _Label UI_: Pusat Biaya.
- **Project (`core_projects` / `project_id`):** Dimensi kontrak layanan atau proyek klien B2B (terhubung ke `customer_id`) untuk pelacakan Laba-Rugi per proyek.
- **Item (`core_items` / `item_type`):** Master katalog barang/jasa yang terbagi menjadi 3 tipe mutlak:
  - `SERVICE`: Jasa non-stok (`is_stockable = false`; BPO, Manpower, Telco, Milestone SysDev, atau item Unearned Revenue).
  - `CONSUMABLE_ASSET`: Barang/perangkat operasional internal yang disimpan di gudang (`is_stockable = true`).
  - `TRADE_GOOD`: Barang dagang untuk dijual ke pelanggan (`is_stockable = true`).

## Finance & Accounting (`fin_`)
- **Account / COA (`fin_accounts`):** Bagan akun hirarkis berkode bebas (tanpa aturan prefix); kode unik tanpa membedakan huruf besar/kecil. Setiap akun memiliki `account_type` (`ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`) yang sama dengan induknya dan menentukan saldo normal. Hanya akun leaf (`is_postable = true`) yang aktif yang boleh menerima jurnal; akun header boleh punya anak, akun leaf tidak. Akun aktif hanya boleh berada di bawah akun header yang aktif, sehingga header baru dapat dinonaktifkan setelah semua anaknya nonaktif. Akun tidak pernah dihapus, hanya dinonaktifkan. Memiliki flag validasi `is_cost_center_required` dan `is_project_required`. _Label UI_: Akun (satu akun), Bagan Akun (seluruh COA); jenis: Akun Header (`is_postable = false`), Akun Detail (leaf); induk: Akun Induk; tipe: Aset, Liabilitas, Ekuitas, Pendapatan, Beban.
- **Fiscal Year:** Tahun buku perusahaan: 12 **Fiscal Period** berurutan yang dimulai pada bulan awal yang tercatat di **Company Settings** (default Januari; boleh non-kalender). Bulan awal hanya dapat diubah selama belum ada Fiscal Period. Fiscal Year pertama bebas dipilih; berikutnya dibuat berurutan ke depan tanpa celah, dan tidak pernah dihapus. _Label UI_: Tahun Fiskal; nama: "TF 2026" (mulai Januari) atau "TF 2026/2027" (non-kalender).
- **Fiscal Period (`fin_fiscal_periods`):** Periode akuntansi bulanan berstatus `OPEN` atau `CLOSED`, dibuat 12 sekaligus per **Fiscal Year**. Periode `CLOSED` menolak keras segala aksi posting dan void; periode ditutup berurutan (semua periode sebelumnya harus sudah `CLOSED`), dan hanya periode `CLOSED` terakhir yang dapat dibuka kembali. Periode tidak dapat ditutup selama masih ada dokumen berstatus `SUBMITTED` (menunggu posting) bertanggal di dalamnya; Draf tidak menahan penutupan. Menutup Fiscal Period terakhir sebuah **Fiscal Year** sekaligus membuat **Closing Entry**; membukanya kembali tidak membatalkan Closing Entry yang sudah ada. Tanggal tanpa Fiscal Period juga tidak dapat menerima posting. _Label UI_: Periode Fiskal; status: Terbuka (`OPEN`), Ditutup (`CLOSED`); aksi: Tutup, Buka kembali.
- **Posting Engine (`finance.PostingEngine`):** Service domain tunggal pembuat **Journal Entry** yang dipanggil secara sinkron di dalam `pgx.Tx` milik dokumen sumber (misal **Manual Journal**, `Goods Receipt`, `Sales Invoice`).
- **Account Mapping (`fin_account_mappings`):** Tabel pemetaan kode kejadian bisnis (`RETAINED_EARNINGS`, `GRIR_CLEARING`, `AR_TRADE`, `AP_TRADE`, `PPN_IN`, `PPN_OUT`, `PPH23_PREPAID`, `PPH23_PAYABLE`) ke `account_id`. `RETAINED_EARNINGS` menunjuk Akun Detail Ekuitas penampung Laba Ditahan, yang dipakai **Balance Sheet** dan **Closing Entry**. _Label UI_: Pemetaan Akun.
- **Journal Entry (`fin_journal_entries` & `fin_journal_entry_lines`):** Catatan buku besar berpasangan (*double-entry*) yang hanya dibuat oleh **Posting Engine** dan sudah final sejak dibuat (tidak punya status `DRAFT`, tidak pernah diubah atau dihapus). Tiap baris memiliki `side` (`DEBIT`/`CREDIT`) dan nilai positif `amount_tx`/`amount_base`; total `amount_base` sisi debit wajib sama dengan sisi kredit. Merujuk dokumen sumbernya dan memakai nomor resmi dokumen itu, tanpa nomor sendiri. _Hindari_: Draft Journal. _Label UI_: Entri Jurnal.
- **Reversing Journal Entry:** **Journal Entry** yang membalik seluruh baris Journal Entry lain (sisi ditukar) pada tanggal void, dibuat oleh **Posting Engine** saat dokumen sumbernya menjadi `VOIDED`. Journal Entry asli tidak berubah; satu Journal Entry hanya dapat dibalik sekali, dan Reversing Journal Entry sendiri tidak dapat dibalik. Karena mencerminkan baris yang dulu sah, pembalikan tetap berlaku walau akun atau Cost Center-nya kini nonaktif; hanya Fiscal Period `OPEN` pada tanggal void yang tetap disyaratkan. _Label UI_: Jurnal Pembalik.
- **Closing Entry (`fin_closing_entries`):** Dokumen sistem yang langsung `POSTED` saat Fiscal Period terakhir sebuah **Fiscal Year** ditutup. Dokumen ini menolkan sisa saldo setiap Akun Pendapatan dan Beban per **Cost Center** ke Akun `RETAINED_EARNINGS` pada hari terakhir Fiscal Year. Bila periode itu dibuka lalu ditutup lagi, Closing Entry tambahan menutup sisa saldo yang baru muncul; tanpa sisa, tidak ada Closing Entry. Tidak dapat dibuat, diubah, atau di-void oleh User. _Hindari_: Jurnal Tutup Buku, Year-End Journal. _Label UI_: Jurnal Penutup.
- **Manual Journal (`fin_manual_journals` & `fin_manual_journal_lines`):** Dokumen sumber jurnal yang diinput langsung oleh User (koreksi, saldo awal *Go-Live*) dengan siklus `DRAFT → SUBMITTED → POSTED → VOIDED`; saat `POSTED` membentuk **Journal Entry** lewat **Posting Engine**. _Hindari_: Manual General Journal, Journal Voucher. _Label UI_: Jurnal Umum.
- **Amount Tx vs Amount Base (`amount_tx`, `amount_base`):** `amount_tx` adalah nilai dalam mata uang dokumen (`currency_code`); `amount_base` adalah nilai dalam mata uang dasar perusahaan (IDR) hasil konversi dengan `exchange_rate`. _Label UI_: Nominal (`amount_tx`), Kurs (`exchange_rate`).
- **Side (`side`):** Sisi sebuah baris jurnal, `DEBIT` atau `CREDIT`. _Label UI_: Sisi; Debit (`DEBIT`), Kredit (`CREDIT`).
- **General Ledger:** Laporan seluruh baris **Journal Entry** satu Akun Detail dalam rentang tanggal: saldo awal sebelum rentang, tiap baris dengan saldo berjalannya, lalu saldo akhir; bisa disaring per **Cost Center**. Akun Header tidak punya General Ledger sendiri. _Label UI_: Buku Besar.
- **Trial Balance:** Laporan saldo awal, mutasi Debit/Kredit, dan saldo akhir tiap Akun Detail yang punya saldo atau mutasi dalam rentang tanggal; total Debit selalu sama dengan total Kredit. Saldo Akun Pendapatan dan Beban terakumulasi sejak **Journal Entry** pertama sampai dinolkan oleh **Closing Entry**, yang tampil sebagai mutasi biasa. _Hindari_: Neraca (itu **Balance Sheet**). _Label UI_: Neraca Saldo.
- **Report Line:** Pos baris laporan keuangan dari katalog tetap yang ditetapkan aplikasi mengikuti SAK EP (misal Kas dan setara kas, Utang usaha, Beban pokok pendapatan). Tiap pos berada di satu kelompok laporan: Aset Lancar, Aset Tidak Lancar, Liabilitas Jangka Pendek, Liabilitas Jangka Panjang, Ekuitas, atau bagian **Profit and Loss**. Hanya Akun Detail yang dipetakan ke Report Line, dan pos itu harus sesuai `account_type`-nya (Akun kontra masuk pos induknya dan tampil neto). Klien memetakan, tidak menyusun pos sendiri. Akun Detail tanpa Report Line tampil sebagai "Belum dipetakan" di laporan. _Label UI_: Pos Laporan.
- **Profit and Loss:** Laporan kinerja satu rentang tanggal, disusun berdasarkan fungsi: Pendapatan dikurangi Beban Pokok Pendapatan menjadi Laba Bruto; dikurangi Beban Usaha menjadi Laba Usaha; ditambah/dikurangi Pendapatan dan Beban Lain-lain serta Beban Keuangan menjadi Laba Sebelum Pajak; lalu dikurangi Beban Pajak Penghasilan menjadi Laba (Rugi) Bersih. Tidak pernah memuat **Closing Entry**, sehingga rentangnya boleh melewati batas **Fiscal Year**. Dapat disaring per **Cost Center** dan dibandingkan dengan rentang yang sama tahun sebelumnya. _Label UI_: Laporan Laba Rugi.
- **Balance Sheet:** Laporan posisi Aset, Liabilitas, dan Ekuitas per satu tanggal, dikelompokkan lancar/tidak lancar menurut **Report Line** dan dibandingkan dengan akhir **Fiscal Year** sebelumnya. Ekuitasnya memuat Laba Tahun Berjalan, yaitu laba sejak awal Fiscal Year tanggal itu tanpa **Closing Entry**-nya. Laba tahun-tahun sebelumnya yang belum ditutup digabung ke Saldo laba, sehingga Balance Sheet akhir tahun bernilai sama sebelum dan sesudah tutup tahun. _Hindari_: Laporan Posisi Keuangan (di UI). _Label UI_: Neraca.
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
