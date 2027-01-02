# ERP-JSM — Modular Monolith (Go 1.27 + Postgres 19 + React 19 + Vite 8 + AntD v6)
Aplikasi ERP B2B Single-Tenant Config-Driven dengan modul `core`, `finance`, `procurement`, `sales`, dan `inventory`. Seluruh transaksi akuntansi (Double-Entry) dan mutasi stok (Perpetual WMA) dieksekusi secara atomik di dalam satu `pgx.Tx`.

## Guardrails & References
- **Architecture & Domain:** Baca `GLOSSARY.md` dan ADR di `docs/adr/` yang menyentuh area kerja (`ls docs/adr`) sebelum menulis kode; sesi `/grill-with-docs` untuk Slice baru membaca seluruh ADR.
- **Coding Standards:** Patuhi `coding-standards.md` (Zero-float untuk uang/stok, isolasi package modul, tanpa `any`/`as`/raw `useEffect`).
- **Baseline Desember 2026:** Selalu gunakan MCP `context7` untuk mengecek API terbaru (`Vite 8`, `Ant Design v6`, `Zod v4`) dan instal paket baru via `@latest`.

## Deterministic Verification (Wajib Hijau Sebelum Selesai)
- Sebelum PR, di cloud maupun laptop: `scripts/verify.sh static` dan tes terkait saja. Semua tes dijalankan CI pada PR (`.github/workflows/`, lewat skrip yang sama). Status CI sebuah PR: `scripts/ci-status.sh <N>`.
- Thread cloud: jalankan `scripts/cloud-setup.sh` sekali di awal (ulangi kalau Docker mati) sebelum `verify.sh` atau tes.

## Agent skills

### Workflow (wajib)
Fitur, tiket, bug, pesan "lanjutkan", atau `/nama-skill` yang diketik pengguna: baca `docs/agents/workflow.md` dulu.

### Pengguna
Sebelum balasan pertama di Project: baca `docs/agents/user.md` (cara melapor, yang diputuskan sendiri, yang ditanyakan).

### Issue tracker
Issues are tracked in GitHub Issues on `ekoyuliawan/ERP-JSM`, via `gh api` (REST; `gh issue` gagal di cloud). See `docs/agents/issue-tracker.md`.

### Triage labels
Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs
Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
