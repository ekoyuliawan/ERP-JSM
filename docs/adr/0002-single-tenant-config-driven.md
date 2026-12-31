# ADR 0002: Single-Tenant Dedicated Instance, Config-Driven, & RBAC Lifecycle

## Konteks
ERP digunakan terlebih dahulu untuk operasional internal PT Jaring Synergi Mandiri (JSM), lalu dikomersialkan oleh divisi System Development ke klien B2B menengah/enterprise sebagai dedicated instance yang terisolasi.

## Keputusan
- **Single-Tenant Dedicated Instance:** 1 Klien = 1 Go Application Container + 1 Database PostgreSQL terpisah tanpa kolom `tenant_id`.
- **100% Config-Driven:** Identitas PT, NPWP, logo, `base_currency_code`, aturan pajak, format nomor dokumen (`core_document_sequences`), serta pemetaan COA otomatis (`fin_account_mappings`) wajib disimpan di database.
- **No-Gap Document Numbering:** Dokumen berstatus `DRAFT` memakai kode sementara (`DRAFT-xxxx`). Nomor resmi baru di-generate secara atomik (`SELECT ... FOR UPDATE` pada `core_document_sequences`) di dalam `pgx.Tx` saat status berubah menjadi `APPROVED` atau `POSTED`.
- **RBAC & Lifecycle MVP:** Gunakan RBAC berbasis permission granular (`create`, `read`, `update`, `submit`, `approve`, `post`, `void`; `update` khusus master data & konfigurasi, karena dokumen transaksi hanya boleh diedit saat `DRAFT`). Katalog permission ditetapkan oleh kode aplikasi, sedangkan Role dan penugasannya dikonfigurasi per instance. Siklus dokumen 1-tahap: `DRAFT -> SUBMITTED -> APPROVED` (dokumen komitmen PO/SO) atau `POSTED` (dokumen akuntansi/stok) `-> VOIDED`.

## Alternatif yang ditolak
- **Multi-Tenant SaaS (`tenant_id`):** Menambah overhead indeks/filter di setiap query dan risiko kebocoran data keuangan lintas perusahaan.
- **Generate Nomor Resmi saat `DRAFT`:** Menyebabkan nomor urut faktur/dokumen resmi bolong ketika draft dibatalkan.
- **Multi-Level Approval Matrix berdasarkan nominal Rupiah:** Menambah kompleksitas workflow di MVP (ditunda ke Fase 2). Persetujuan satu tingkat tanpa batas nominal kemudian ditambahkan di ADR 0026.

## Konsekuensi
Skema database bersih dan siap di-deploy ulang ke klien B2B baru cukup dengan mengganti seed konfigurasi, dengan syarat kode aplikasi dilarang keras melakukan hardcode atribut spesifik JSM.
