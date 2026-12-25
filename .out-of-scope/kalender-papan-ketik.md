# Menjelajahi kalender isian tanggal lewat papan ketik

Kalender pada isian tanggal dibuka dan dipilih dengan tetikus. Aplikasi tidak menambahkan tombol untuk membukanya atau menjelajahi harinya lewat papan ketik.

## Mengapa di luar cakupan

Pengguna papan ketik mengisi tanggal dengan mengetiknya: `1/12`, `011226`, atau `22 jan`. Cara itu lebih cepat daripada menelusuri hari satu per satu, dan semua tanggal bisa diisi dengannya. Kalender hanyalah jalan kedua ke nilai yang sama.

Enter di isian tanggal sudah punya arti: menerima ketikan, lalu pindah ke isian berikutnya. Memakainya untuk membuka kalender merusak kebiasaan mengisi form tanpa tetikus.

Kalender Ant Design tidak punya penjelajahan hari dengan tombol panah. Menambahkannya berarti memelihara perilaku fokus sendiri di dalam komponen pustaka.

Keputusan ini layak dibuka lagi bila staf yang mencoba aplikasi, atau uji pembaca layar, menunjukkan bahwa mengetik tidak cukup.

## Permintaan sebelumnya

- #302: "Kalender isian tanggal tidak bisa dibuka atau dijelajahi lewat papan ketik"
