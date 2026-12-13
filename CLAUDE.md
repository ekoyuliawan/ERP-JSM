# ERP-JSM — Modular Monolith (Go 1.27 + Postgres 19 + React 19 + Vite 8 + AntD v6)
Aplikasi ERP B2B Single-Tenant Config-Driven dengan modul `core`, `finance`, `procurement`, `sales`, dan `inventory`. Seluruh transaksi akuntansi (Double-Entry) dan mutasi stok (Perpetual WMA) dieksekusi secara atomik di dalam satu `pgx.Tx`.

## Guardrails & References
- **Architecture & Domain:** Baca seluruh file di `docs/adr/` dan `GLOSSARY.md` sebelum menulis spesifikasi atau kode.
- **Coding Standards:** Patuhi `coding-standards.md` (Zero-float untuk uang/stok, isolasi package modul, tanpa `any`/`as`/raw `useEffect`).
- **Baseline Desember 2026:** Selalu gunakan MCP `context7` untuk mengecek API terbaru (`Vite 8`, `Ant Design v6`, `Zod v4`) dan instal paket baru via `@latest`.

## Deterministic Verification (Wajib Hijau Sebelum Selesai)
- **Backend:** `cd backend && sqlc generate && golangci-lint run && go test -race ./...`
- **Frontend:** `cd frontend && npm run typecheck && npm run lint && npm run test -- --run`

## Agent skills

### Workflow (wajib)
Setiap fitur, tiket, atau bug berjalan lewat skill: `/grill-with-docs` → `/to-spec` → `/to-tickets` → per tiket `/implement` (seam disepakati user, `/tdd` red→green) → `/code-review` → `/pr`. Baca `docs/agents/workflow.md` sebelum mulai mengerjakan tiket apa pun.

### Issue tracker
Issues are tracked in GitHub Issues on `ekoyuliawan/ERP-JSM`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels
Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs
Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
