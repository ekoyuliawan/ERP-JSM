# Coding Standards (Deterministic Guardrails)

## 1. Prinsip Umum, Arsitektur & Testing
- **Anti-Comment Bloat:** Dilarang menulis komentar yang hanya mengulang nama fungsi/variabel. Tulis komentar HANYA untuk menjelaskan alasan (*why*) dari invariant bisnis, aturan pajak/akuntansi, atau query SQL kompleks.
- **Deep Modules:** Ekspos interface `Service` publik yang sempit pada setiap modul (`core`, `finance`, `procurement`, `sales`, `inventory`). Sembunyikan struct hasil generate SQLC dan detail validasi di dalam internal modul.
- **Behaviour-Driven Tests:** Tulis test terhadap interface publik modul dan invariant bisnis nyata (terutama keseimbangan jurnal Debit == Kredit dan valuasi stok WMA), bukan menguji detail implementasi internal.
- **Satu Bentuk, Satu Tempat:** Blok yang disalin antar dokumen atau halaman diekstrak ke satu bentuk bersama. Dijaga `dupl` (`.golangci.yml`) dan `jscpd` dengan baseline klon (`frontend/.jscpd.json`, perbarui lewat `npm run dup:baseline` setelah klon lama dihapus).
- **Tes Ikut Setiap Perubahan:** Kode produksi yang berubah membawa tesnya, dan tes yang ada tidak dihapus atau di-skip. Dijaga `scripts/check-tests.mjs` di CI; pengecualian lewat label `tests-reviewed` dari reviewer. Melonggarkan assertion tidak terdeteksi gerbang ini dan menjadi tanggung jawab `/code-review`. Gerbang mengenal tiga kelas: tes (`*_test.go`, `*.test.ts(x)`, `frontend/e2e/*.spec.ts`), **pendukung tes**, dan kode produksi. Pendukung tes adalah file Go non-tes yang mengimpor `testing` (mis. `internal/platform/testdb`) dan setiap file di bawah `frontend/src/test/`. Mengubahnya tidak butuh tes, tetapi tidak dihitung sebagai tes yang disentuh bagi kode produksi yang berubah di PR yang sama. Lint menjaga klasifikasi itu. Di backend, `depguard` melarang file non-tes mengimpor paket pendukung tes, dan `testing` hanya boleh diimpor file `_test.go` serta paket pendukung tes yang terdaftar di `.golangci.yml` (paket pendukung tes baru didaftarkan di kedua aturannya). Di frontend, ESLint (`no-restricted-imports`) melarang file `src/` selain tes dan pendukung tes mengimpor `src/test/`.
- **Latest API Verification:** Sebelum menggunakan API `Vite 8`, `Ant Design v6`, atau `Zod v4`, wajib verifikasi dokumentasi terbaru via MCP `context7`.

## 2. Go Backend (`Go 1.27` + `SQLC` + `pgx/v5`)
- **Zero Float for Money, Tax, Rate & Qty:** DILARANG KERAS menggunakan `float32` atau `float64` untuk uang, kurs, pajak, atau kuantitas stok. Wajib gunakan `shopspring/decimal` di Go, `NUMERIC(20,4)` untuk nominal uang/kuantitas, dan `NUMERIC(20,6)` untuk `exchange_rate` / tarif pajak di PostgreSQL. Rasio DPP Nilai Lain disimpan sebagai pecahan bilangan bulat (ADR 0011).
- **Float Ban Enforcement (`forbidigo`):** `float32`, `float64`, dan `strconv.ParseFloat` dilarang di seluruh `backend/internal/**`. Pengecualian hanya lewat `//nolint:forbidigo // <alasan>`; `nolintlint` menolak `nolint` tanpa alasan.
- **Strict Module Isolation (`depguard`):** Package di dalam `internal/modules/<module_A>` hanya boleh mengimpor root package (interface `Service`) `internal/modules/<module_B>`, DILARANG mengimpor sub-package-nya (`store`, `httpapi`, dll.). Modul juga DILARANG mengimpor `internal/platform/httpserver`. Operasi lintas modul wajib memanggil Go interface modul tujuan dengan meneruskan `pgx.Tx` yang sama.
- **Baca Lewat Tx yang Dipegang:** Selama memegang `pgx.Tx`, setiap bacaan memakai tx itu (`q.WithTx(tx)`, atau `tx` diteruskan ke `Service` modul lain), bukan pool: bacaan lewat pool memakai koneksi kedua dan tidak melihat tulisan tx yang belum di-commit.

## 2a. Kontrak API (`api/openapi.yaml`)
- **Spec-First:** Ubah `api/openapi.yaml` dulu, lalu generate ulang server Go dan tipe frontend. Hasil generate tidak boleh diedit tangan.
- **Decimal sebagai String:** Uang, kuantitas, kurs, dan rasio pajak dikirim sebagai `string` (`$ref: Decimal4` / `Decimal6`), tidak pernah `number`.
- **Setiap Operation Dijaga:** Tiap operation wajib punya tepat satu penanda akses: `x-public: true`, `x-authenticated: true`, atau `x-required-permission: <resource>.<action>`. Test Go gagal bila ada operation tanpa penanda atau dengan lebih dari satu.
- **Error RFC 9457:** Respons error memakai `application/problem+json` dengan field `code` stabil (misal `PERMISSION_DENIED`, `VALIDATION_FAILED`).
- **Optimistic Locking:** Update master data & konfigurasi wajib mengirim `version`; ketidakcocokan menghasilkan 409.
- **Immutable Posted Records & Ledgers:** DILARANG mengeksekusi SQL `DELETE` pada tabel buku besar (`fin_journal_*`, `inv_stock_ledger`) maupun dokumen bisnis yang sudah berstatus `SUBMITTED`/`APPROVED`/`POSTED`. Gunakan transisi status `VOIDED` atau jurnal pembalik (*reversing entry*). Penghapusan baris item (`*_lines`) hanya diizinkan saat dokumen induk masih berstatus `DRAFT`.
- **Row-Level Locking:** Setiap mutasi saldo stok (`inv_warehouse_stocks`) dan penomoran resmi dokumen (`core_document_sequences`) di dalam `pgx.Tx` wajib mengunci baris dengan `SELECT ... FOR UPDATE`.
- **Explicit Error Wrapping:** Bungkus error dengan konteks menggunakan `fmt.Errorf("...: %w", err)` dan petakan domain error secara eksplisit ke HTTP status code standar.

## 3. React TypeScript Frontend (`React 19` + `Vite 8` + `AntD v6` + `Zod v4`)
- **Strict Typing:** DILARANG menggunakan `any` (`@typescript-eslint/no-explicit-any: error`).
- **No Unsafe Type Assertions:** DILARANG menggunakan type assertion (`as SomeType`) atau non-null assertion (`!`) di `src/pages/` dan `src/components/` (pengecualian hanya untuk `as const` dan shared utilities di `src/lib/`). Validasi data eksternal wajib lewat `Zod v4` atau tipe OpenAPI.
- **Interface Extends:** Utamakan `interface X extends Y` untuk komposisi objek; hindari type intersection (`&`) berlapis.
- **No Raw Fetch & Magic Search Params:** DILARANG memanggil `fetch`/`axios` langsung di komponen (wajib lewat typed OpenAPI client + custom hook `@tanstack/react-query`). Gunakan typed helper/schema untuk URL search params pada filter tabel, bukan magic string `useSearchParams` mentah.
- **No Direct `useEffect` in UI:** DILARANG memanggil `useEffect` di dalam `src/pages/` atau `src/components/`. Isolasi sinkronisasi eksternal di dalam custom hook di `src/hooks/`.
- **AntD v6 Pure CSS Variables:** Gunakan token `ConfigProvider` Ant Design v6 berbasis CSS Variables; dilarang mengimpor CSS legacy v4/v5.
