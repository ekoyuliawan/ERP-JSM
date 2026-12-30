# ADR 0025: PPN yang Dipungut Pelanggan Tidak Masuk Piutang

_Status: diputuskan 29 Desember 2026 (spec #547); diterapkan bertahap: Faktur Penjualan (#548), Uang Muka Pelanggan (#549), Nota Kredit (#550), cetakan dan Kuitansi (#551), Laporan PPN dan pemeriksaan kode Faktur Pajak (#552)._

**Customer** yang menjadi **VAT Collector** (instansi pemerintah, BUMN, atau pemungut lain) memungut dan menyetor sendiri PPN atas faktur JSM, sehingga yang ditransfer hanya nilai jasanya. Faktur seperti itu menyimpan pilihan *PPN dipungut Pelanggan*, dan PPN-nya tidak pernah menjadi piutang: jurnalnya Debit `AR_TRADE` sebesar **Tagihan bersih**, Debit `PPN_OUT` sebesar PPN dipungut, Kredit Pendapatan, dan Kredit `PPN_OUT`. Total faktur tetap termasuk PPN, sama dengan Faktur Pajaknya. Akibatnya faktur lunas saat jasanya dibayar, dan Umur Piutang, diskon pelunasan, batas alokasi, serta Tanda Terima ikut benar tanpa aturan sendiri, karena semuanya membaca Tagihan bersih.

Kedua baris `PPN_OUT` sengaja ditampilkan: PPN-nya tetap tercatat di buku besar sebagai PPN atas penyerahan itu, sekaligus terlihat tidak dipungut JSM.

Pilihannya disimpan per faktur, bukan hanya dibaca dari Pelanggan, karena ada pengecualian yang tidak diketahui aplikasi (nilai di bawah batas, pecahan transaksi yang lebih besar, kartu kredit pemerintah). Form mengisinya dari batas nilai, dan server tidak menghitungnya. Jenis pemungut Pelanggan dibekukan pada faktur saat diajukan.

**Customer Deposit** memakai pilihan, batas, dan jurnal yang sama. Faktur hanya boleh memotong uang muka ber-PPN yang PPN-nya dipungut pihak yang sama dengan PPN faktur, karena uang muka adalah pecahan transaksi yang sama.

**Credit Note** mengikuti pilihan faktur asalnya. PPN-nya dibalik di kedua sisi `PPN_OUT`, dan hanya nilai jasanya (`net_total`) yang mengurangi piutang atau menjadi Kredit Pelanggan, sehingga Kredit Pelanggan tidak pernah memuat PPN yang tidak pernah dibayar Pelanggan.

## Considered Options
- **Piutang tetap sebesar Total, PPN dikurangkan saat penerimaan:** Ditolak. Sampai dibayar, Umur Piutang memuat uang yang tidak akan pernah ditagih, dan staf harus mengingatnya di setiap penerimaan. Berbeda dari PPh 23 yang baru diketahui saat dibayar (ADR 0004), pemungut PPN sudah pasti saat faktur dibuat karena menentukan kode Faktur Pajaknya.
