# ADR 0003: Integritas Double-Entry Atomik, Fiscal Lock, & Skema Multi-Currency

_Status: berlaku. Dokumen tidak memanggil `PostJournal` sendiri: pemanggilnya siklus Source Document (ADR 0015), dan Posting Engine tidak lagi berada di interface publik `finance` (diputuskan di spec "Fondasi sebelum Slice berikutnya")._

## Konteks
Transaksi dari modul Sales, Procurement, dan Inventory harus selalu sinkron 100% dengan General Ledger (GL), patuh audit, siap mendukung multi-mata uang tanpa bongkar skema, serta mampu menerima saldo awal (*Go-Live*).

## Keputusan
- **Presisi & Multi-Currency Ready:** Gunakan `shopspring/decimal` di Go, `NUMERIC(20,4)` untuk nilai uang/kuantitas, dan `NUMERIC(20,6)` untuk `exchange_rate` serta rasio pajak di PostgreSQL. Tabel transaksi dan baris jurnal wajib menyimpan `currency_code`, `exchange_rate`, `amount_tx`, dan `amount_base` (IDR).
- **Synchronous Atomic Posting:** Setiap dokumen berstatus `POSTED` yang berdampak akuntansi wajib menjurnal lewat Posting Engine di dalam `pgx.Tx` yang sama; jalannya siklus Source Document (ADR 0015). Transaksi wajib rollback penuh jika `SUM(debit_base) != SUM(credit_base)`, akun bukan leaf (`is_postable = false`), atau `fin_account_mappings` belum lengkap.
- **Fiscal Period Lock & Immutable Ledgers:** `PostingEngine` wajib menolak posting maupun void pada tanggal di dalam `fin_fiscal_periods` berstatus `CLOSED`. Dilarang mengeksekusi SQL `DELETE` pada tabel buku besar (`fin_journal_*`, `inv_stock_ledger`) dan dokumen berstatus `SUBMITTED`/`APPROVED`/`POSTED` (penghapusan `*_lines` hanya boleh saat `DRAFT`; pembatalan setelah `POSTED` wajib melalui `VOIDED` + *Reversing Journal Entry*).
- **Go-Live Opening Balance:** Saldo awal dimasukkan melalui *Manual General Journal*, `Inventory Adjustment` (stok & WMA awal), serta *Open AR/AP* terhadap akun *Opening Balance Equity/Clearing*.

## Alternatif yang ditolak
- **Asynchronous/Event-Driven GL Posting:** Berisiko menimbulkan selisih antara sub-ledger (AR/AP/Inventory) dan GL jika worker gagal.
- **Otomatisasi Forex Revaluation & Fixed Asset Depreciation di MVP:** Ditunda ke Fase 2; di MVP ditangani lewat akun COA terkait dan *Manual General Journal*.

## Konsekuensi
Sub-ledger dan General Ledger dijamin selalu seimbang secara atomik, tidak ada mutasi keuangan yang bisa dihapus diam-diam, dan skema sudah siap untuk ekspansi valas penuh di Fase 2.
