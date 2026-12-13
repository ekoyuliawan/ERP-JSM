# ADR 0014: Identitas Item di `core`, Pengaturan Akun & Pajak Item Dimiliki Modul Pemakainya

Item dipakai lintas modul (`sales` sekarang, kelak `procurement` dan `inventory`), sehingga identitasnya (kode, nama, tipe, satuan, status aktif) tetap di `core_items`. Akun dan pajak yang melekat pada Item tidak disimpan di sana, karena `core` tidak dapat memeriksa Akun dan **Tax Code** milik `finance`: `finance` sudah mengimpor `core`, dan Go menolak impor melingkar. Setiap modul pemakai menyimpan pengaturan Item miliknya sendiri. `sales` menyimpan Akun Pendapatan dan Tax Code default per Item; kelak `procurement`/`inventory` menyimpan Akun Beban, Persediaan, dan HPP-nya. Pola ini mengikuti *view* per fungsi pada Material Master SAP. Pengguna tetap mengisi satu form Barang & Jasa seperti di Accurate: satu operasi `sales` membuat atau mengubah identitas Item lewat `core` dan pengaturan penjualannya di dalam `pgx.Tx` yang sama.

## Considered Options
- **Item dipindah ke modul `sales`:** Ditolak. `procurement` dan `inventory` nanti harus bergantung pada `sales` hanya untuk katalog barang.
- **Akun di `core_items`, diperiksa `core` lewat interface yang disuntikkan dari `finance`:** Ditolak. `finance.New` sudah membutuhkan `core`, sehingga konstruksinya melingkar, dan `core` jadi memuat aturan akuntansi milik modul lain.
