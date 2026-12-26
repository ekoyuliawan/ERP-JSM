# Riset: pajak di sisi pembelian

_Diriset 26 Desember 2026 untuk spec Pembelian. Halaman DDTC dan Ortax adalah sumber sekunder. Yang belum pasti ditandai **[belum terkonfirmasi]**._

| Aturan | Dipakai di ERP-JSM | Sumber |
| --- | --- | --- |
| PPh 23 atas jasa: 2% dari jumlah bruto, tidak termasuk PPN | Tarif dari Tax Code × nilai baris (bukan DPP Nilai Lain) | [PMK 141/PMK.03/2015 Pasal 1](https://jdih.kemenkeu.go.id/api/download/fulltext/2015/141~PMK.03~2015Per.pdf); tarif 2% juga di [materi DJP, 22 Juni 2026](https://pajak.go.id/sites/default/files/2026-07/Aspek%20Perpajakan%20Usaha%20Jasa%20Konstruksi.pdf) |
| Penerima tanpa NPWP dipotong 100% lebih tinggi (jasa: 4%) | Vendor tanpa NPWP: dua kali tarif | PMK 141/PMK.03/2015 Pasal 1 ayat (7) |
| Gaji tenaga kerja, material, dan penggantian biaya tidak termasuk jumlah bruto bila ada buktinya | Baris itu memakai Tax Code tanpa PPh 23 | PMK 141/PMK.03/2015 Pasal 1 ayat (3)–(5) |
| Dipotong pada yang terjadi lebih dulu: dibayar atau disediakan untuk dibayarkan | Dijurnal saat AP Bill `POSTED` (ADR 0004) | [Materi DJP, 22 Juni 2026](https://pajak.go.id/sites/default/files/2026-07/Aspek%20Perpajakan%20WP%20Baru%20Terdaftar%20%28Badan%20dan%20OP%29.pdf) |
| DPP, PPN, dan PPh di Faktur Pajak dan Bukti Potong dibulatkan ke rupiah penuh, 0,50 ke atas | PPN dan PPh 23 AP Bill dibulatkan per baris ke rupiah penuh, dan boleh diubah mengikuti Faktur Pajak atau Coretax | PER-11/PJ/2025 Pasal 129, dibaca lewat [DDTC](https://news.ddtc.co.id/berita/nasional/1811072/per-11pj2025-pertegas-ketentuan-pembulatan-pada-era-coretax-system) dan [Ortax](https://ortax.org/pahami-ketentuan-pembulatan-dalam-administrasi-pajak-era-coretax) |
| Pajak Masukan dapat dikreditkan paling lama 3 masa pajak berikutnya, selama belum dibebankan sebagai biaya | AP Bill boleh diposting sebelum Faktur Pajak tiba | [Keterangan DJP, 21 Februari 2025](https://pajak.go.id/id/siaran-pers/pengkreditan-pajak-masukan-pasca-implementasi-coretax) |

## Belum terkonfirmasi

- PMK 141/PMK.03/2015 masih menjadi rujukan artikel DDTC tahun 2026, tetapi status resminya di JDIH tidak terbaca. **[belum terkonfirmasi]**
- Apakah pembulatan Pasal 129 berlaku per baris atau pada total Faktur Pajak. **[belum terkonfirmasi]**
- ADR 0011 menyebut Coretax memakai dua desimal per baris. Itu berselisih dengan Pasal 129 dan menyangkut Faktur Penjualan yang sudah ada, sehingga dicatat sebagai issue tersendiri.
