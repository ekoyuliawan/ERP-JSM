# ADR 0011: Rasio DPP Nilai Lain Disimpan sebagai Pecahan Bilangan Bulat

**Tax Code** menyimpan rasio **DPP Nilai Lain** sebagai pembilang dan penyebut bilangan bulat (misal 11 dan 12), bukan sebagai desimal `NUMERIC(20,6)` seperti yang semula ditulis di ADR 0004. 11/12 tidak punya bentuk desimal yang eksak. Dengan 0,916667, DPP atas harga Rp 1.000.000.000 menjadi 916.667.000, bukan 916.666.666,67, sehingga PPN meleset sekitar Rp 40 dari angka Coretax. Dengan pecahan, DPP baris = nilai baris × pembilang ÷ penyebut dihitung eksak lalu dibulatkan sekali ke minor unit Base Currency (*half-up*), dan PPN baris = DPP × tarif PPN juga dibulatkan sekali. Coretax memakai dua desimal dengan pembulatan komersial per baris, jadi hasilnya sama. Tarif PPN dan PPh 23 tetap desimal (`NUMERIC(20,6)`), karena persentase seperti 12% atau 2% memang eksak.

## Considered Options
- **Desimal `NUMERIC(20,6)` (ADR 0004 semula):** Ditolak karena selisihnya membesar seiring nilai faktur, dan Faktur Pajak di Coretax tidak akan cocok dengan buku besar.
- **Menaikkan presisi (misal `NUMERIC(30,20)`):** Ditolak. Selisihnya hanya mengecil, tidak hilang, dan pembaca kode tetap harus tahu bahwa angka itu "kira-kira 11/12".
