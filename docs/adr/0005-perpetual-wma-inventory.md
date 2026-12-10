# ADR 0005: Perpetual WMA Inventory & Siklus Dokumen P2P / O2C

## Konteks
Sistem harus mendukung penjualan jasa B2B (retainer/milestone), manajemen perangkat kerja operasional internal JSM, sekaligus perdagangan barang (`Trade Goods`) untuk komersialisasi ERP ke klien B2B umum.

## Keputusan
- **Tipe Item & Valuasi WMA:** Master `core_items` memiliki 3 `item_type`: `SERVICE` (`is_stockable = false`), `CONSUMABLE_ASSET` (`is_stockable = true`), dan `TRADE_GOOD` (`is_stockable = true`). Seluruh item `is_stockable = true` memakai **Perpetual Inventory** dengan valuasi **Weighted Moving Average (WMA)** per `(item_id, warehouse_id)` pada `inv_warehouse_stocks` (dikunci dengan `SELECT ... FOR UPDATE`) dan dicatat *append-only* ke `inv_stock_ledger`. Stok minus (`qty_on_hand < 0`) dilarang keras di service dan DB constraint.
- **3 Jalur Procure-to-Pay (P2P):**
  1. Item `is_stockable = true`: Wajib `Purchase Order -> Goods Receipt (via akun GRIR_CLEARING) -> AP Bill -> Vendor Payment` (selisih harga antara `Goods Receipt` dan `AP Bill` diselesaikan saat posting `AP Bill` agar `GRIR_CLEARING` bersaldo nol).
  2. Jasa berkontrak (`SERVICE` dengan PO): Melewati `Purchase Order -> AP Bill -> Vendor Payment` tanpa `Goods Receipt`.
  3. Biaya utilitas/overhead rutin: Mengizinkan `Direct AP Bill` tanpa `Purchase Order`.
- **Alur Order-to-Cash (O2C) & Pemakaian Internal:** Baris `Sales Order` bertipe `TRADE_GOOD` wajib melewati `Delivery Order` untuk memotong stok dan menjurnal COGS. Baris `SERVICE` langsung ke `Sales Invoice` tanpa `Delivery Order` (mendukung partial/milestone billing, serta item `SERVICE` khusus *Unearned Revenue* dengan baris pengurang pada invoice pelunasan). Pengeluaran stok gudang untuk kebutuhan operasional/proyek memakai `Internal Goods Issue` (`inv_internal_goods_issues`).

## Alternatif yang ditolak
- **Valuasi FIFO di MVP:** Membutuhkan pelacakan layer stok yang rentan anomali saat terjadi retur, koreksi harga tagihan, atau void dokumen.
- **Mengizinkan Stok Minus:** Merusak pembagi kuantitas pada rumus rata-rata `unit_cost_wma`.

## Konsekuensi
Nilai persediaan di Neraca (`fin_accounts`) dan beban HPP/Proyek selalu sinkron secara atomik dengan kuantitas fisik pada `inv_warehouse_stocks` di setiap gudang.
