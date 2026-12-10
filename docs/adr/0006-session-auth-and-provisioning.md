# ADR 0006: Session Buram di Cookie, Tanpa Self-Registration, & Provisioning via CLI

Login memakai email + password (argon2id). Setelah login, server menerbitkan token Session acak di cookie `HttpOnly` + `SameSite=Strict`, dan hanya hash SHA-256 token itu yang disimpan di `core_sessions`. Batasnya idle 8 jam (sliding) dan absolut 7 hari. Aplikasi ini satu origin per **Instance**, dan logout maupun penonaktifan User harus berlaku seketika, sesuatu yang tidak bisa dijamin oleh token stateless. Tidak ada pendaftaran mandiri. Setiap Instance dibuat sekali lewat `api provision`, yang dalam satu transaksi menetapkan Company Settings, Base Currency, Role `ADMINISTRATOR` beserta katalog permission, dan administrator pertama.

## Considered Options
- **JWT stateless (header atau cookie):** Ditolak. Pencabutan butuh denylist (jadi tetap stateful), dan tidak ada konsumen lintas-origin yang membutuhkannya.
- **Seed migrasi dengan password admin default:** Ditolak karena berisiko tertinggal di produksi klien.
- **Wizard setup di UI saat DB kosong:** Ditolak. Endpoint publik yang bisa menetapkan Base Currency dan admin adalah permukaan serangan pada Instance yang baru di-deploy.

## Consequences
Setiap request terautentikasi membaca `core_sessions`. Ini dapat diterima untuk skala satu Instance per klien. Bila kelak ada integrasi machine-to-machine, mekanismenya (misal API key) diputuskan terpisah dan tidak memakai Session.
