# ADR 0001: Modular Monolith Tech Stack & Monorepo

## Konteks
Pembangunan MVP ERP B2B (Core, Finance, Procurement, Sales, Inventory) bersama Claude Code membutuhkan batas domain ketat, transaksi database atomik lintas modul, dan kontrak tipe ujung-ke-ujung tanpa risiko penggunaan API usang.

## Keputusan
Gunakan struktur Monorepo (`/backend`, `/frontend`, `docker-compose.yml`) dengan arsitektur Modular Monolith:
- **Backend:** `Go 1.27` (`golang:1.27-alpine`), `PostgreSQL 19` (`postgres:19-alpine`), `chi/v5`, `pgx/v5`, `sqlc` (terisolasi per modul di `internal/modules/<module>/store`), `goose/v3` (migrasi terpusat di `/backend/db/migrations` dengan prefix `core_`, `fin_`, `prc_`, `sls_`, `inv_`), dan `shopspring/decimal`.
- **Frontend:** `Node.js 26 LTS` (`node:26-alpine`), `React 19`, `Vite 8`, `Ant Design v6` (pure CSS Variables), `Zod v4`, `@tanstack/react-query` v5+, `@tanstack/react-table` v8+, `@tanstack/react-router` (search params bertipe & tervalidasi Zod), `react-hook-form`, dan `TypeScript` terbaru (`6.x/7.x`).
- **Kontrak API Spec-First:** `openapi.yaml` ditulis tangan sebagai sumber kebenaran tunggal. Server Go di-generate dengan `oapi-codegen` (strict server untuk chi), client frontend dengan `openapi-typescript` + `openapi-fetch`. CI gagal bila hasil generate (OpenAPI maupun sqlc) tidak sinkron dengan yang di-commit.
- **Aturan Dependensi:** Seluruh paket baru wajib diinstal via `@latest` dan diverifikasi terhadap dokumentasi terbaru melalui MCP `context7`.

## Alternatif yang ditolak
- **Microservices:** Menambah kompleksitas transaksi terdistribusi (Saga/2PC) yang membahayakan konsistensi jurnal akuntansi pada MVP.
- **ORM Berat (GORM):** Menyembunyikan query SQL, menyulitkan kontrol locking `SELECT ... FOR UPDATE`, dan mengaburkan batas tabel antar modul.
- **OpenAPI Code-First (misal `huma`):** Spec jadi turunan kode Go, sehingga perubahan kontrak bisa lolos tanpa disadari; spec-first memaksa kontrak direview sebagai artefak tersendiri.
- **React Router:** Search params tidak bertipe secara bawaan, bertentangan dengan aturan *No Magic Search Params*.
- **Next.js / SSR:** Kompleksitas server-rendering dan runtime Node.js tambahan di produksi tidak diperlukan untuk aplikasi internal ERP berbasis SPA.

## Konsekuensi
Seluruh mutasi lintas modul dieksekusi dalam satu `pgx.Tx` lokal yang atomik, tipe data tervalidasi dari SQL hingga UI, dan isolasi antar modul dipaksa secara deterministik melalui `golangci-lint` (`depguard`).
