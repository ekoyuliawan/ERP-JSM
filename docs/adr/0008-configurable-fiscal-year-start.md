# ADR 0008: Bulan Awal Fiscal Year Dikonfigurasi & Dikunci setelah Periode Pertama

Fiscal Year tidak diasumsikan sama dengan tahun kalender. UU KUP membolehkan tahun buku non-kalender, dan ADR 0002 melarang hardcode aturan khusus satu klien. Bulan awalnya disimpan di **Company Settings** (default Januari), dan "Buat Tahun Fiskal" membuat 12 **Fiscal Period** bulanan mulai dari bulan tersebut. Bulan awal hanya dapat diubah selama belum ada satu pun Fiscal Period. Setelah itu, perubahan akan menggeser batas periode yang sudah dipakai untuk posting, tutup buku, dan laporan.
