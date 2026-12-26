# ADR 0022: DPP, PPN, dan PPh 23 Dibulatkan ke Rupiah Penuh per Baris

_Status: diputuskan `ekoyuliawan` 26 Desember 2026 (#437) dan diterapkan. Mengubah bagian pembulatan di ADR 0011; pecahan DPP Nilai Lain tetap._

PER-11/PJ/2025 Pasal 129 membulatkan DPP, PPN, dan PPh di Faktur Pajak dan Bukti Potong ke rupiah penuh, 0,50 ke atas (dibaca lewat sumber sekunder, `docs/research/pajak-pembelian.md`). Karena itu DPP, PPN, dan **Estimated PPh 23** tiap baris dibulatkan ke rupiah penuh bila mata uangnya IDR, dan PPN dihitung dari DPP yang sudah dibulatkan. Mata uang lain tetap memakai minor unit-nya. Nilai baris tetap dua desimal, sehingga Total faktur dapat memuat sen dari nilai barisnya, bukan dari pajaknya.

Apakah Pasal 129 berlaku per baris atau pada total Faktur Pajak **belum terkonfirmasi**. Per baris dipilih, sama dengan rancangan Pembelian, sehingga total dokumen tetap jumlah barisnya.

**Credit Note** yang membatalkan sisa terakhir sebuah baris faktur mengambil seluruh sisa DPP dan PPN baris itu, dan yang membatalkan sebagian tidak melebihinya. Tanpa aturan ini, dua pembatalan separuh dapat membalik PPN satu rupiah lebih banyak daripada yang dibukukan faktur, atau menyisakan sen pada faktur lama. Karena sisa itu berubah oleh Nota Kredit lain, Posting menghitungnya ulang dengan faktur terkunci.

Faktur dan Nota Kredit yang sudah diposting tidak diubah. Draf atau pengajuan faktur yang masih menyimpan sen pajak ditolak saat Ajukan dan Posting sampai disimpan ulang, sedangkan Draf Nota Kredit dihitung ulang sendiri saat Posting. Penerimaan lama dapat memotong PPh 23 dengan sen di atas perkiraan baru, sehingga **Koreksi PPh 23** mengabaikan kelebihan di bawah satu rupiah.

## Considered Options
- **Dua desimal per baris (ADR 0011 semula):** Ditolak; berselisih sen sampai rupiah dengan Faktur Pajak.
- **Membulatkan total dokumen saja:** Ditolak. Total baris tidak lagi sama dengan jumlah barisnya, dan Nota Kredit per baris kehilangan angka yang bisa dibalik.
