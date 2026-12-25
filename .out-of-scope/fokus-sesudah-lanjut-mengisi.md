# Mengembalikan fokus ke tempat semula sesudah "Lanjut mengisi"

Saat pengguna mengikuti tautan di menu atas dari form yang sudah diubah, lalu memilih **Lanjut mengisi**, fokus berada di awal isi halaman. Aplikasi tidak mengembalikannya ke tombol menu atau ke isian terakhir.

## Mengapa di luar cakupan

Tautan yang diklik sudah hilang bersama panel menunya, jadi tidak ada elemen asal yang bisa menerima fokus. Untuk keadaan seperti itu aplikasi punya satu aturan (`useKeepFocusInPage`): fokus pergi ke isi halaman, bukan ke awal dokumen. Pengguna tidak perlu menyusuri menu lagi, dan isiannya tetap utuh.

Mengingat isian terakhir hanya untuk kasus ini menambah perilaku fokus kedua yang harus dijaga di setiap form.

Keputusan ini layak dibuka lagi bila uji pembaca layar menunjukkan pengguna kehilangan tempatnya.

## Permintaan sebelumnya

- #299: "Menu atas: fokus setelah Lanjut mengisi berada di awal isi"
