# ADR 0016: Customer Credit adalah Sisa Customer Payment atau Credit Note yang Belum Dialokasikan, Tetap di `AR_TRADE`

Pelanggan kadang membayar lebih dari faktur yang dilunasinya, dan **Credit Note** atas faktur yang sudah lunas menghasilkan kredit yang sama. **Customer Credit** tidak dibuat sebagai dokumen tersendiri dan tidak dijurnal ke akun liabilitas lain. Customer Credit adalah bagian **Customer Payment** atau Credit Note `POSTED` yang tidak dialokasikan ke faktur mana pun. Bagian itu tetap di Akun `AR_TRADE` sebagai pengurang piutang Customer tersebut (pola SAP *payment on account*), lalu dipakai oleh Customer Payment berikutnya sebagai komponen "Kredit dipakai" atau dicairkan lewat **Customer Refund**. Dengan cara ini saldo `AR_TRADE` selalu sama dengan piutang neto per Customer (ADR 0013). Lebih bayar dan Nota Kredit memakai satu pola, dan pemakaian kredit tidak butuh jenis dokumen kedua.

Penyajiannya diatur di laporan, bukan di jurnal. Umur Piutang menampilkan Customer Credit sebagai baris pengurang berlabel. **Balance Sheet** mereklasifikasi saldo kredit neto per Customer ke liabilitas, seperti dituntut SAK, tanpa jurnal reklasifikasi.

## Considered Options
- **Saldo kredit di `AR_TRADE` tanpa catatan alokasi (Accurate):** Ditolak. Kredit hanya terlihat sebagai baris jurnal, sehingga Umur Piutang menyesatkan dan Balance Sheet menetokan saldo lawan arah diam-diam.
- **Dokumen Customer Credit terpisah yang dibuat otomatis:** Ditolak. Satu kejadian ekonomi (satu penerimaan uang) memakai dua dokumen dan dua nomor, dan dokumen kedua tidak pernah diajukan oleh User.
- **Lebih bayar dijurnal ke akun liabilitas tersendiri:** Ditolak. Pemakaian kredit untuk melunasi faktur berikutnya akan membutuhkan jurnal antar-akun, dan piutang neto per Customer tidak lagi terbaca dari `AR_TRADE` saja.
