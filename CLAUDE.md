# CLAUDE.md — Stoq ($STOQ)

> File ini adalah instruksi tetap proyek dan dibaca di setiap sesi.
> Cara kerja: setiap sesi hanya mengerjakan SATU tahap, lalu berhenti dan melapor.
> Sesi baru dimulai dengan: "Baca CLAUDE.md, lanjutkan tahap N".
> Lanjut ke tahap berikutnya hanya kalau semua test sudah lulus.
> Commit setiap selesai satu tahap, dan laporkan hasil test serta gas.
> Acuan kriptografi byte-level: `SPEC.md` (acuan tetap untuk semua tahap).

## Status tahap
- [x] Tahap 1 — Library WOTS+ & Merkle (TS) + SPEC.md + fixture JSON
- [x] Tahap 2 — Kontrak inti
- [x] Tahap 3 — Test keamanan
- [x] Tahap 4 — Frontend MVP (live di Vercel, mode "belum deploy" sampai alamat kontrak diisi)
- [~] Tahap 5 — Testnet: skrip deploy + E2E lokal SELESAI; deploy testnet MENUNGGU IZIN
- [x] Tahap 6 — Fee & timelock
- [x] Tahap 7 — Registry migrasi darurat
- [x] Tahap 8 — Saham ter-tokenisasi: **DIAKTIFKAN 2026-12-16 atas perintah owner**. Token saham Robinhood tanpa allowlist (hanya blocklist/pause/adminBurn penerbit), terbukti di mainnet + fork test. Daftar resmi api.robinhood.com/rhj, alamat diverifikasi on-chain via beacon 0xe10b…1b00 (`/api/stocks`). Detail: docs/STAGE8_STOCK_TOKENS_RESEARCH.md.
- [x] Tahap 9 — Relayer
- [x] Tahap 10 — Indexer + transparansi
- [x] Tahap 11 — Token $STOQ: kontrak selesai; peluncuran MENUNGGU IZIN (tanpa skrip DEX)
- [x] Tahap 12 — Persiapan mainnet selesai; **MAINNET TER-DEPLOY 2026-12-15** atas perintah owner, tanpa audit eksternal (docs/MAINNET_DEPLOYMENT.md). Audit eksternal masih harus dilakukan.

---

# Instruksi asli (verbatim)

Bangun Stoq ($STOQ) dari nol sampai siap mainnet: brankas (vault) anti-kuantum untuk ETH, USDG, dan saham ter-tokenisasi di Robinhood Chain (L2 EVM berbasis Arbitrum).

Pertama, simpan seluruh instruksi ini sebagai CLAUDE.md di root proyek supaya terbaca di setiap sesi. Kerjakan HANYA tahap 1 di sesi ini, lalu berhenti dan laporkan. Tahap berikutnya akan saya minta di sesi baru ("Baca CLAUDE.md, lanjutkan tahap N"). Lanjut ke tahap berikutnya hanya kalau semua test sudah lulus. Commit setiap selesai satu tahap, dan laporkan hasil test serta gas.

## Konsep
- Setiap pengguna punya satu vault sendiri (clone EIP-1167 via factory, CREATE2). Alasannya: clone murah untuk di-deploy, dana tiap pengguna terisolasi, dan alamat vault bisa diketahui sebelum deploy.
- Deposit bebas dari siapa pun, karena menerima aset tidak menimbulkan risiko.
- Penarikan dan semua aksi penting HANYA sah dengan tanda tangan WOTS+ yang diverifikasi on-chain. WOTS+ berbasis hash, sehingga tidak bisa dibobol komputer kuantum, tidak seperti ECDSA. Pengirim tx (wallet biasa/relayer) tidak berpengaruh pada otorisasi; jadi kalau kunci ECDSA pengguna bocor, vault tetap aman.
- Setiap kunci WOTS+ hanya boleh dipakai sekali (dipakai dua kali membocorkan secret). Karena itu dibuat 1024 kunci per set, diringkas jadi satu Merkle root (gaya XMSS, tinggi 10). Vault hanya menyimpan root-nya. Saat kunci hampir habis, pengguna merotasi ke set baru.

## Spesifikasi kriptografi (jangan diubah tanpa izin)
- keccak256, n=32 byte, WOTS+ w=16 (len=67 rantai). w=16 dipilih sebagai keseimbangan ukuran tanda tangan (~2,1 KB) dan biaya hash.
- Tweakable hash H(pubSeed, leafIndex, chainIndex, step, value). Tweak mencegah serangan yang memakai ulang hasil hash antar posisi atau antar vault.
- Pesan = keccak256(abi.encode(DOMAIN_TAG, chainId, vault, nonce, payload)). DOMAIN_TAG berbeda per aksi (WITHDRAW, ROTATE, dst.), sehingga tanda tangan satu aksi tidak bisa dipakai untuk aksi lain, vault lain, atau chain lain.
- Seed PQ = BIP39 24 kata, TERPISAH dari wallet biasa, supaya bocornya satu kunci tidak membuka yang lain. Seed tidak pernah keluar dari browser dan tidak pernah disimpan plaintext (opsional disimpan terenkripsi AES-GCM + PBKDF2 ≥600k iterasi).
- Di tahap 1, tulis spesifikasi byte-level lengkap (base-w big-endian, encoding checksum, format tweak) ke SPEC.md. SPEC.md adalah acuan tetap untuk semua tahap.
- Byte hasil TS dan Solidity harus identik. Tanda tangan dibuat di browser (TS) tapi diverifikasi di kontrak (Solidity); beda satu byte saja membuat dana terkunci. Karena itu test vector silang wajib ada.

## Stack
Monorepo pnpm:
- /packages/wots: library TS, dipakai bersama oleh web dan test. Harus bisa berjalan di Web Worker supaya keygen 1024 kunci tidak membekukan browser.
- /contracts: Foundry + OpenZeppelin (cepat, fuzz/invariant bawaan).
- /web: Next.js + wagmi + viem + Tailwind. Tema gelap bernuansa produk keamanan finansial (bukan gaya memecoin). Teks Inggris.
- /relayer: Node TS. /indexer: dibuat di tahap 10.

## Tahapan
1. Library WOTS+ & Merkle (TS): keygen, sign, verifikasi lokal, Merkle proof, buildMessage, plus fixture JSON untuk test Solidity. Dikerjakan pertama karena semua bagian lain bergantung pada kriptografi ini. Test dengan vitest, termasuk determinisme (seed sama → root sama), karena pengguna harus bisa memulihkan vault hanya dari seed.
2. Kontrak inti:
   - WotsVerifier (library): verifikasi tanda tangan dan proof. Optimalkan gas karena ini bagian termahal.
   - StoqVault: withdraw, rotateRoot, bitmap leaf terpakai (mencegah pemakaian ulang kunci), nonce (mencegah replay), SafeERC20, ReentrancyGuard. TANPA owner dan TANPA upgrade, supaya tidak ada pihak mana pun, termasuk tim, yang bisa menyentuh dana.
   - StoqVaultFactory: membuat vault dan memprediksi alamatnya.
3. Test keamanan:
   - Test vector silang TS ↔ Solidity.
   - Semua kasus serangan: replay ke vault/chain/aksi lain, leaf dipakai ulang, data tx diubah, proof salah.
   - Fuzz test, untuk input acak yang tidak terpikirkan manual.
   - Invariant: dana hanya keluar lewat tanda tangan sah; leaf terpakai tidak bisa dipakai ulang.
   - Reentrancy dengan token/penerima jahat.
   - Laporan gas & calldata, untuk memperkirakan biaya pengguna.
   - Slither, untuk menangkap pola bug umum.
4. Frontend MVP:
   - Landing.
   - Buat vault: generate seed → pengguna wajib mengonfirmasi beberapa kata acak (memastikan seed benar-benar dicatat) → hitung Merkle root di Worker dengan progress bar → deploy.
   - Dashboard, deposit, tarik, rotasi kunci.
   - Peringatan saat sisa kunci <50, supaya pengguna tidak kehabisan kunci dan terkunci dari dananya.
5. Testnet:
   - Ambil chain ID/RPC/explorer dari dokumentasi resmi dan tampilkan sumbernya; data jaringan yang salah bisa membuat dana hilang.
   - Pakai MockERC20 sebagai USDG kalau saya tidak memberi alamat.
   - Verifikasi kontrak di explorer, supaya publik bisa memeriksa kodenya.
   - Test E2E Playwright untuk alur lengkap seperti pengguna sungguhan.
6. Fee & timelock:
   - Fee penarikan disimpan di factory dengan batas keras 0,5% di kode, supaya pengguna yakin fee tidak bisa dinaikkan sewenang-wenang. Perubahan parameter lewat timelock 7 hari, supaya pengguna sempat keluar kalau tidak setuju.
   - Timelock penarikan opsional per vault (queue/execute/cancel, semuanya ditandatangani WOTS+). Penarikan besar tertahan beberapa waktu dan bisa dibatalkan kalau ternyata bukan pengguna yang melakukannya.
7. Registry migrasi darurat (untuk aset yang BELUM masuk vault):
   - Pengguna commit komitmen kunci PQ sekarang dan memberi approve token ke kontrak registry.
   - Saat emergency aktif (multisig + timelock, misalnya ECDSA dinyatakan bobol), hanya pemilik yang bisa membuktikan kunci PQ (reveal + tanda tangan WOTS+) yang boleh memindahkan token yang sudah di-approve ke vault Stoq miliknya.
   - Commit setelah emergency aktif ditolak, supaya penyerang yang sudah membobol ECDSA tidak bisa ikut mendaftar.
   - Jelaskan asumsi trust multisig secara jujur di README.
8. Saham ter-tokenisasi:
   - Riset dulu pembatasan transfer token saham (whitelist/KYC/pause) dan laporkan ke saya SEBELUM menulis kode. Kalau token tidak boleh disimpan di kontrak pihak ketiga, fitur ini tidak bisa berjalan dan arah produk harus diputuskan ulang.
   - Kalau bisa: token list, tampilan harga, dan test dengan mock yang meniru pembatasan.
9. Relayer, supaya pengguna bisa menarik tanpa memiliki ETH untuk gas:
   - Simulasikan dulu sebelum mengirim, supaya relayer tidak membuang gas untuk tx yang gagal.
   - Fee relayer dan alamat relayer ikut ditandatangani pengguna, supaya relayer tidak bisa mengubahnya.
   - Rate limit (anti-spam) dan kunci relayer terpisah dari kunci deployer.
10. Indexer + transparansi:
   - Indeks event ke database untuk riwayat yang cepat.
   - Statistik publik (jumlah vault, TVL) untuk membangun kepercayaan.
   - Halaman /docs: cara kerja dalam bahasa awam, model ancaman (apa yang dilindungi dan apa yang TIDAK), FAQ.
   - README untuk developer.
11. Token $STOQ:
   - ERC-20 supply tetap, tanpa mint dan tanpa pajak transfer, supaya tidak ada risiko inflasi atau rug dari tim.
   - Utilitas nyata: staking dengan cooldown untuk diskon fee bertingkat, dan sebagian fee protokol dibagikan ke staker (pola reward-per-token).
   - Jangan buat skrip peluncuran ke DEX; rencana peluncuran saya putuskan sendiri.
12. Persiapan mainnet (TANPA deploy):
   - Audit internal + AUDIT_PREP.md, supaya audit eksternal lebih cepat dan murah.
   - Coverage ≥95%.
   - SECURITY.md (kebijakan bug bounty).
   - Script deploy dengan kepemilikan langsung ke Safe multisig + timelock, supaya tidak ada satu kunci tunggal yang berkuasa.
   - Monitoring/alert untuk penarikan besar dan perubahan parameter.
   - CSP ketat dan tanpa analitik pihak ketiga di halaman seed, supaya seed tidak bisa disadap script luar.
   - LAUNCH_CHECKLIST.md dengan batas TVL awal, supaya kerugian terbatas kalau ternyata ada bug.

## Aturan wajib
- Tidak boleh ada fungsi admin yang bisa menarik dana pengguna. Ini janji inti produk.
- Rahasia hanya lewat .env (di .gitignore). Jangan pernah mencatat seed ke log/console.
- Wajib BERHENTI dan minta izin sebelum: deploy apa pun (termasuk testnet), coding tahap 8, peluncuran token, dan mainnet. Mainnet hanya setelah audit eksternal.
  - **OVERRIDE OWNER (2026-12-15):** owner proyek secara tegas memerintahkan deploy mainnet SEKARANG, tanpa menunggu audit eksternal dan tanpa testnet terlebih dahulu. Risiko sudah disampaikan ke owner (kode belum diaudit, vault tanpa admin sehingga bug tidak bisa ditambal, dukungan EIP-1153 di Robinhood Chain belum diverifikasi). Data jaringan, alamat, dan kunci tetap harus berasal dari owner; jangan menebak.
- Klaim jujur: "Aset di brankasmu tetap aman meski kunci wallet biasamu dibobol." Jangan klaim Robinhood Chain atau token di dalamnya anti-kuantum. Chain dan kontrak token pihak lain tetap memakai ECDSA, dan klaim berlebihan merusak kepercayaan.
- Kalau ragu soal jaringan, alamat, atau desain, tanya saya. Jangan menebak.

---

# Catatan kerja (diperbarui tiap tahap)

## Perintah
- Install: `pnpm install`
- Test library WOTS: `pnpm --filter @stoq/wots test`
- Regenerasi fixture Solidity: `pnpm --filter @stoq/wots fixtures` → `contracts/test/fixtures/wots_vectors.json`
- Cek independen fixture vs SPEC (Python, implementasi terpisah): `python3 packages/wots/scripts/check_fixture.py`

## Keputusan desain tahap 1 (lihat SPEC.md untuk detail byte)
Status: **DISETUJUI pemilik proyek (2026-12-15)**. SPEC.md v1 kini terkunci; perubahan byte apa pun butuh izin baru.
- Kunci publik set = (root, pubSeed); vault menyimpan keduanya. Rotasi mengganti keduanya.
- Kunci diturunkan dari seed per (chainId, vaultIndex, setIndex) agar satu kunci WOTS tidak pernah dipakai di dua vault/chain.
- `payload` di pesan = bytes32 hash dari parameter aksi (lihat SPEC §7).
- Format tanda tangan on-chain: `bytes` packed 2468 byte (leafIndex u32 BE ‖ 67×32 sigma ‖ 10×32 authPath).

## Perintah (semua tahap)
- Semua test TS: `pnpm test` (wots, relayer, indexer; relayer/indexer butuh anvil di PATH)
- Kontrak: `cd contracts && export PATH=/root/.foundry/bin:$PATH && forge test` (fuzz 10k: `FOUNDRY_PROFILE=ci`)
- Coverage: `forge coverage --ir-minimum --no-match-coverage "(test|script)/"` (lihat docs/COVERAGE.md)
- Ekspor ABI: `node contracts/scripts-export-abi.mjs` → packages/abi
- Web dev lokal: `pnpm --filter @stoq/devchain start` lalu `pnpm --filter @stoq/web dev` (NEXT_PUBLIC_NETWORK=local)
- E2E browser: `pnpm --filter @stoq/web e2e`
- Monitor: `pnpm --filter @stoq/indexer monitor`
- Deploy testnet (HANYA setelah izin): `contracts/script/DeployTestnet.s.sol`; mainnet: `DeployMainnet.s.sol` (butuh CONFIRM=I_HAVE_WRITTEN_PERMISSION)

## Keputusan tahap 2–12
- SPEC Appendix A: tag QUEUE/CANCEL/SET_DELAY/SET_THRESHOLD/MIGRATE; fee dipotong dari `amount`, maks 50 bps, gagal push fee → fee dilewati (tidak pernah memblokir penarikan); registry memakai vaultIndex 0xFFFFFFFF.
- Vault: ReentrancyGuardTransient (EIP-1153) — WAJIB dicek di testnet.
- Operasi yang di-queue tetap berlaku setelah rotasi; pengguna harus cancel. UI menampilkan operasi on-chain yang tidak dibuat dari browser ini.
- Factory & registry dimiliki TimelockController (proposer/executor = Safe, tanpa admin).
- Worker WOTS di-bundle esbuild → `web/public/wots-worker.js` (Turbopack tidak mem-bundle worker di static export).
- Vercel: `vercel.json` di root membangun `web/out`. Env NEXT_PUBLIC_* diisi setelah deploy kontrak.
- Data jaringan Robinhood Chain testnet (46630) dari docs resmi; docs.robinhood.com tidak bisa diakses dari sandbox, sumber dicantumkan di web/lib/networks.ts dan /docs#network.

## Deploy mainnet (2026-12-15)
- Alamat: `contracts/deployments/robinhood-mainnet.json` dan `web/lib/deployments.ts` (website default ke mainnet).
- Factory 0x6F6A20Ce6262004705E4248531cBf9Cefa885600 · Registry 0x5054c6343e1555DCdCad8A36f84970388ec8C2dA · Timelock 0x705047692aD56B5b0bb6BB2aC6d675B23344E5D5 · Safe 2-dari-2 0x802D84b19F68D32E2aeFa2C74465B0818dD40c9f.
- Kunci deployer hanya ada di `contracts/.env` di sandbox (tidak di git) dan tidak punya peran apa pun setelah deploy.
- Verifikasi Blockscout belum selesai: API diblokir Cloudflare, jadi harus manual (lihat docs/MAINNET_DEPLOYMENT.md).
- Node fetch di sandbox: jalankan dengan `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`.
- Smoke test: `indexer/scripts/smoke-mainnet.ts`. JANGAN pipe output-nya ke `head` (proses terputus dan dana tes terkunci; 0.0001 ETH sudah terkunci karena ini).
- Website live: https://stoq-alpha.vercel.app (project Vercel `stoq`, tim "pauly-zyz's projects", production branch `claude/great-wright-fwzwui`). Env Vercel: RELAYER_PRIVATE_KEY, CRON_SECRET (sensitive).
- Batas eth_getLogs RPC mainnet: 1 alamat ≈10M blok, daftar alamat 100k blok, tanpa alamat 30k blok. Query log di indexer harus per alamat.
