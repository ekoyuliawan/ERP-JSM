# ADR 0020: User dan Role Hanya Dikelola Administrator, dengan Password Sementara Tanpa Email

_Status: diterapkan (spec #390)._

**User** dan **Role** dikelola lewat aplikasi, tetapi hanya oleh pemegang Role `ADMINISTRATOR`. Permission atas keduanya (`user.*`, `role.*`), dan atas **Approval Settings** (ADR 0026), ada di katalog seperti Permission lain, sehingga menu dan endpoint dijaga dengan cara yang sama. Server menolak memasukkannya ke Role lain. Siapa pun yang bisa menyusun Role atau me-reset password orang lain dapat memperoleh semua izin, jadi mendelegasikannya sama dengan memberi seluruh akses tanpa menyebutnya.

Aplikasi tidak mengirim email. Password User baru, User yang di-reset, dan User yang diaktifkan kembali adalah **Temporary Password** yang dibuat server dan tampil sekali di layar Administrator. Selama password itu belum diganti, server menolak setiap operation yang dijaga Permission. Administrator yang lupa password dan tidak punya rekan me-reset lewat perintah di server, karena akses ke server sudah setara dengan akses penuh.

Pada setiap saat minimal satu Administrator aktif. Administrator tidak bisa menonaktifkan dirinya atau melepas Role itu dari dirinya. Karena dua Administrator bisa saling menonaktifkan pada saat yang sama, pemeriksaannya dilakukan di bawah kunci, bukan hanya di layar.

## Considered Options
- **Permission User dan Role boleh diberikan ke Role lain:** Ditolak karena alasan di atas. Batas "hanya boleh memberi izin yang dimiliki sendiri" tidak menutup jalan reset password.
- **Undangan dan reset lewat tautan email:** Ditolak untuk sekarang. Setiap Instance jadi wajib punya layanan email, padahal staf dan Administrator bekerja di perusahaan yang sama.
- **Administrator mengetik password awal staf:** Ditolak. Password yang dipilih orang lain cenderung mudah ditebak dan dipakai untuk semua staf.
- **Melarang User yang sama mengajukan dan memposting:** Tidak diberlakukan bawaan, karena dokumen tertahan bila pemeriksanya hanya satu orang. Tersedia sebagai pengaturan yang awalnya mati, di **Approval Settings** (ADR 0007, #591).
- **Wajib ganti password berkala dan aturan campuran huruf, angka, simbol:** Ditolak, sejalan dengan NIST SP 800-63B. Gantinya, password yang umum dipakai ditolak.

## Consequences
Permission baru yang ditambahkan migrasi hanya masuk ke `ADMINISTRATOR`. Role lain tidak bertambah izinnya sampai Administrator mencentangnya. Pengecualiannya migrasi yang memang melengkapi Role bawaan, dan itu hanya menyentuh Role bawaan yang belum pernah diubah: namanya sama, tidak pernah disimpan User, dan izinnya persis seperti yang diberikan migrasi sebelumnya (issue #590).
