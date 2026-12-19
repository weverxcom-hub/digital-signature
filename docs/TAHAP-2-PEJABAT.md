# Tahap 2 — pejabat menandatangani sendiri (PIN + OTP Telegram)

Sejak tahap 1, admin tidak bisa lagi menandatangani atas nama pejabat. Di tahap ini, tanda tangan hanya bisa dibuat oleh pejabat yang bersangkutan, setelah ia membaca PDF-nya, memasukkan PIN, lalu memasukkan kode OTP yang dikirim ke Telegram miliknya.

## Peran
- `SUPER_ADMIN` / `ADMIN`: menyiapkan arsip (nomor, perihal, penandatangan wajib), mengunggah PDF, membuat akun pejabat, dan mencabut tanda tangan (khusus super admin). Tidak bisa menandatangani.
- `SIGNER` (baru): akun pejabat, tertaut ke satu `Signatory`. Hanya bisa membuka `/dashboard/pejabat`.

## Alur
1. Admin, di halaman Penandatangan: **Buat akun pejabat** (email) → mendapat tautan aktivasi sekali pakai (berlaku 72 jam) yang dikirim sendiri ke pejabat. Admin tidak pernah mengetahui kata sandi pejabat.
2. Pejabat membuka tautan aktivasi, membuat kata sandi, lalu masuk.
3. Pejabat menekan **Tautkan Telegram** → `t.me/<bot>?start=<kode>` (kode 12 karakter, berlaku 10 menit, sekali pakai) → webhook menyimpan chat ID.
4. Pejabat membuat **PIN** 6 angka. Ini butuh OTP ke Telegram, jadi orang yang hanya tahu kata sandi tidak bisa mengganti PIN.
5. Admin membuat arsip, memilih penandatangan wajib, dan mengunggah PDF (≤ 4 MB, disimpan di Postgres beserta SHA-256-nya). PDF terkunci setelah ada tanda tangan aktif. Mengganti PDF menghapus semua penolakan yang ada.
6. Pejabat membuka arsip, membaca PDF, lalu memilih:
   - **Tanda tangani** → PIN → OTP (6 angka, berlaku 5 menit, maksimal 3 percobaan, terikat pada arsip, pejabat, dan sidik PDF) → tanda tangan dibuat. Sidik PDF dicek ulang tepat sebelum disimpan.
   - **Tolak** dengan alasan → status arsip menjadi `DECLINED` sampai admin mengunggah PDF perbaikan.

## Keamanan
- PIN: scrypt + garam; PIN lemah ditolak. Salah 5 kali → terkunci 15 menit, dengan pemberitahuan ke Telegram.
- OTP dan kode tautan disimpan sebagai hash SHA-256, tidak pernah dalam bentuk teks biasa.
- Webhook Telegram wajib membawa header `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET`.
- Tanpa bot (`TELEGRAM_BOT_TOKEN` kosong), OTP tidak bisa dikirim dan tanda tangan ditolak. Tidak ada mode demo di produksi.
- Setiap peristiwa dicatat di audit log: akun dibuat, aktivasi, tautan Telegram, PIN diatur/salah/terkunci, OTP dikirim, tanda tangan, penolakan.

## Batas yang disadari
- Admin yang membuat tautan aktivasi secara teknis bisa membukanya sendiri sebelum pejabat. Peristiwa ini tercatat di audit log, dan setiap tautan Telegram atau penggantian PIN diberitahukan ke Telegram pejabat. Penutup tuntasnya adalah login Google kampus (tahap 4).
- Tanda keaslian masih HMAC (kunci rahasia server). Tahap 3 menggantinya dengan tanda tangan kunci publik dan QR v2.

## Env baru
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_API_BASE` (opsional, untuk uji dengan Telegram tiruan).
