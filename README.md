# Sugar Check! — Versi User v55 (Upgrade Otak Percakapan Gulu AI + Parser Markdown Bersih)

Perubahan pada paket `v55-user`:
- **Upgrade Otak Percakapan Gulu AI (`api/gulu.js` & `server.js`):** Jawaban kini proporsional, terstruktur 3 bagian (Inti/Hitungan -> Rincian Poin -> Catatan Penting/Saran Praktis), tetap on-point, bebas emoji, dengan kapasitas `maxOutputTokens` dinaikkan dari `700` ke `1400`.
- **Seluruh Batasan (Guardrails) Gulu AI Tetap Ketat:** Medical disclaimer (bukan dokter), batasan topik ketat beserta kalimat penolakan baku di luar domain Sugar Check!, dan aturan anti-halusinasi tetap dijaga penuh.
- **Parser Markdown Chat Dirapikan (`app.js`):** Baris heading `##`/`###`, bullet `-`/`*`/`•`, daftar bernomor `1.`, serta pemisah `---` kini dirender rapi tanpa menampilkan tanda pagar mentah di layar.
