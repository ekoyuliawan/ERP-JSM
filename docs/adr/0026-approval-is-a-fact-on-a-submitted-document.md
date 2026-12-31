# ADR 0026: Persetujuan adalah Fakta pada Dokumen Diajukan, Bukan Status Baru

_Status: diputuskan `ekoyuliawan` 31 Desember 2026 (spec #675). Mengakhiri penundaan pemisahan pembuat dan pemeriksa menurut User di ADR 0007, untuk langkah persetujuan._

Di perusahaan pemakai pertama, staf mengajukan, pimpinan menyetujui atau menolak, lalu Finance memposting. Jenis **Source Document** yang dicentang di **Approval Settings** karena itu membutuhkan **Approval** sebelum Posting. Persetujuan disimpan sebagai siapa dan kapan pada dokumen `SUBMITTED`; **Document Status** tetap `DRAFT → SUBMITTED → POSTED → VOIDED`. Layar menamainya Disetujui, tetapi setiap aturan yang membaca `SUBMITTED` (menahan tutup periode, No. tagihan Vendor ganda, pratinjau jurnal, constraint nomor dan jurnal) tetap benar tanpa diubah. Pengaturan yang dimatikan juga tidak meninggalkan dokumen di status tanpa jalan keluar. `APPROVED` tetap milik dokumen komitmen (ADR 0002).

Aturannya milik siklus (ADR 0015), sama untuk setiap jenis:

- Penyetuju tidak boleh pengajunya (`submitted_by`), juga bila ia Administrator. Tanpa itu, persetujuan bisa dilewati sendirian. Instance yang hanya punya satu User tidak terkunci, karena persetujuan harus dinyalakan lebih dulu.
- Posting membaca pengaturan di bawah kunci, di transaksinya sendiri, dan menolak dokumen yang belum disetujui.
- Kembalikan ke Draf menghapus persetujuan. Isi hanya bisa diubah di `DRAFT`, sehingga yang diposting selalu yang disetujui.
- Disetujui satu per satu, dengan alasan yang sama seperti Posting (ADR 0019). Void tidak membutuhkan persetujuan.

**Approval Settings** hanya diubah Administrator. Izinnya (`approval_settings.*`) tidak bisa diberikan ke Role lain, seperti `user.*` dan `role.*` (ADR 0020), dan terpisah dari `company_settings.update`. Orang yang boleh mengganti logo tidak dengan sendirinya boleh mematikan persetujuan. Hak menyetujui (`<dokumen>.approve`) adalah izin biasa, karena pimpinan belum tentu Administrator.

## Considered Options
- **Status `APPROVED` untuk Source Document:** Ditolak. Constraint, index, dan query di sebelas tabel harus menerima status kelima, dan satu tempat yang terlewat membuat periode tertutup di atas dokumen yang menunggu. Pada bentuk yang dipilih, tempat yang terlewat hanya menampilkan "Diajukan".
- **Hanya mengandalkan izin `.post` (keadaan sebelumnya):** Ditolak. Pimpinan harus ikut memposting, atau persetujuannya terjadi di luar aplikasi tanpa jejak.
- **Batas nilai Rupiah dan pembatasan per divisi:** Belum. Semua nilai disetujui, oleh siapa pun yang berizin, supaya dokumen tidak tertahan saat satu orang tidak ada. Bila pimpinan kewalahan, batas nilai per jenis bisa ditambahkan tanpa mengubah bentuk ini.
- **Satu tabel persetujuan milik `finance` untuk semua jenis:** Ditolak. Versi dokumen tetap harus naik di tabelnya sendiri, dan daftar di modul lain harus membaca tabel `finance`.
