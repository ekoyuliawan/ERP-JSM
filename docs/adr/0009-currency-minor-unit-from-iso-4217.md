# ADR 0009: Minor Unit Mata Uang dari Data ISO 4217, Bukan CLDR

Jumlah desimal yang boleh dipakai nominal dokumen (*minor unit*) diambil dari data ISO 4217 (paket Go `github.com/moov-io/iso4217`) berdasarkan kode **Base Currency**, tidak di-hardcode. Spec Slice 1 semula menyebut `golang.org/x/text/currency`, tetapi paket itu memakai data CLDR yang membulatkan IDR ke 0 desimal untuk tampilan. Buku besar membutuhkan minor unit resmi ISO 4217 (IDR: 2). Browser (`Intl`) juga mengikuti CLDR, sehingga server mengirim minor unit ke frontend bersama mata uangnya dan frontend tidak menghitungnya sendiri.

## Considered Options

- `golang.org/x/text/currency` (CLDR): ditolak karena memberi IDR 0 desimal untuk Standard, Cash, maupun Accounting rounding.
- Tabel minor unit buatan sendiri: ditolak karena menjadi hardcode yang harus dirawat tangan.
