# Panduan Maestro: dari Nol sampai Laporan Allure

Panduan lengkap membangun automation mobile Android dengan **Maestro**, dijalankan di **GitHub Actions**, dengan laporan **Allure** berisi langkah, tangkapan layar, dan rekaman video.

Ditulis dari pengalaman membangun repo ini — termasuk **dua belas run CI** sebelum hijau. Setiap jebakan yang memakan waktu dicatat apa adanya, karena itu bagian yang tidak ada di dokumentasi resmi.

**Hasil akhirnya:** laporan seperti ini, terbit otomatis tiap push.

```
LULUS  Login dengan kredensial valid           11 langkah   23,6s
  passed  Buka aplikasi com.wdiodemoapp (state dibersihkan)   988ms
  passed  Ketuk text=Login                                   3638ms
  passed  Isi teks "..."                                     1931ms
  ...
  lampiran: rekaman-login.mp4, maestro.log, device-logcat.txt
```

---

## 1. Prasyarat

| Kebutuhan | Versi | Catatan |
|---|---|---|
| Java | 17 | Maestro berjalan di JVM |
| Node.js | 20+ | hanya untuk `allure-commandline` & konverter |
| Android SDK | — | `adb` wajib ada di PATH |
| Emulator atau perangkat | API 30 (Android 11) | atau sesuaikan flow-nya |

Periksa `adb` melihat perangkatmu sebelum melanjutkan:

```bash
adb devices
# List of devices attached
# emulator-5554   device
```

Kalau kolom kedua bukan `device` (misalnya `offline` atau `unauthorized`), selesaikan itu dulu — Maestro tidak akan bisa apa-apa.

### Catatan penting untuk pengguna Windows

Maestro 2.8.0 di sebagian mesin Windows melaporkan **`0 devices connected`** walaupun `adb devices` jelas melihat emulatornya. Penyebabnya ada di dalam Maestro: probe per-perangkat gagal dan galatnya ditelan, sehingga tidak ada pesan yang bisa dibaca.

Yang **tidak** menyelesaikannya (sudah dicoba): mengisi `ANDROID_HOME`, `--device`/`--udid`, `adb connect 127.0.0.1:5555`, memaksa IPv4.

Jalan keluarnya **WSL2** atau **menjalankannya di CI Linux** — yang justru pendekatan panduan ini.

> `maestro list-devices` **menyesatkan**: ia menampilkan katalog perangkat yang bisa *dibuat*, bukan yang tersambung.

---

## 2. Pasang Maestro

```bash
curl -fsSL "https://get.maestro.mobile.dev" | bash
# lalu tambahkan ke PATH
export PATH="$HOME/.maestro/bin:$PATH"

maestro --version
```

Di Windows, zip resminya berisi `maestro.bat` — **tidak butuh WSL** hanya untuk memasangnya.

---

## 3. Struktur proyek

```
.
├── flows/
│   ├── config.yaml        # konfigurasi workspace
│   ├── login.yaml
│   ├── form.yaml
│   └── swipe.yaml
├── scripts/
│   ├── jalankan.sh              # dijalankan di dalam emulator CI
│   └── maestro-ke-allure.mjs    # commands.json -> hasil Allure
├── .github/workflows/maestro.yml
├── apps/                  # APK (di-gitignore)
└── package.json
```

### `flows/config.yaml` — dan jebakan pertamanya

```yaml
appId: com.wdiodemoapp

flows:
  - login.yaml
  - form.yaml
  - swipe.yaml
```

**`config.yaml` WAJIB berada di dalam direktori yang kamu berikan ke `maestro test`.** Ditaruh di akar repo, ia diabaikan diam-diam dan Maestro menolak dengan:

```
Top-level directories do not contain any Flows
```

Pesan itu menyesatkan — flow-nya jelas ada, cuma konfigurasinya di tempat yang salah.

---

## 4. Flow pertama

Flow Maestro adalah YAML dua dokumen: header konfigurasi, `---`, lalu daftar langkah.

```yaml
appId: com.wdiodemoapp
name: Login dengan kredensial valid
tags:
  - login
  - smoke
---
- launchApp:
    clearState: true

- tapOn: "Login"

- tapOn: "input-email"
- inputText: "pengguna@contoh.test"
- hideKeyboard

- tapOn: "input-password"
- inputText: "Password"
- hideKeyboard

- tapOn: "button-LOGIN"

- extendedWaitUntil:
    visible: "You are logged in!"
    timeout: 15000
```

Bandingkan dengan Appium/WebdriverIO untuk perilaku yang sama — bukan untuk menobatkan Maestro, tapi supaya jelas apa yang ditukar:

```ts
// WebdriverIO + Appium: satu gestur swipe
const lokasi = await kartu.getLocation()
const ukuran = await kartu.getSize()
await driver.performActions([{
  type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' },
  actions: [
    { type: 'pointerMove', duration: 100, x: lokasi.x + ukuran.width * 0.8, y: ... },
    { type: 'pointerDown', button: 0 },
    { type: 'pause', duration: 800 },
    { type: 'pointerMove', duration: 1000, x: lokasi.x + ukuran.width * 0.2, y: ... },
    { type: 'pointerUp', button: 0 },
  ],
}])
await driver.releaseActions()
```

```yaml
# Maestro: perilaku yang sama
- swipe:
    direction: LEFT
```

Appium memberi kendali penuh atas gestur dan akses ke seluruh protokol WebDriver. Maestro menukar kendali itu dengan keringkasan dan toleransi flakiness bawaan.

---

## 5. Aturan selektor — baca ini sebelum menulis flow kedua

**Selektor teks Maestro adalah regex yang DICOCOKKAN PENUH, bukan substring.**

Ini satu aturan yang, kalau tidak diketahui, bisa menghabiskan tujuh run CI. Persis yang terjadi saat membangun repo ini.

```yaml
# Elemennya bertekskan "You found me!!!"

- assertVisible: "You found me"      # GAGAL — potongan, tidak cocok penuh
- assertVisible: "You Found me!!!"   # GAGAL — huruf F kapital
- assertVisible: "You found me!!!"   # BERHASIL
```

Pencocokannya **tidak peka huruf besar-kecil**, tapi harus utuh. Konsekuensi kedua yang mudah menjebak:

```yaml
# Layar punya tab bertekskan "Login" DAN tombol submit bertekskan "LOGIN".
- tapOn: "LOGIN"          # mengenai TAB, karena cocok penuh case-insensitive
- tapOn: "button-LOGIN"   # mengenai tombolnya (content-desc)
```

Maestro **juga** mencocokkan `content-desc` (label aksesibilitas) lewat selektor teks yang sama. Jadi `tapOn: "text-input"` bekerja untuk elemen dengan `content-desc="text-input"`.

Untuk `resource-id`, pakai `id`:

```yaml
- tapOn:
    id: "text_input"
```

### Cara memastikan nama elemen yang sebenarnya

Jangan menebak. Ambil pohon view-nya:

```bash
# aplikasi harus sudah berada DI LAYAR yang mau diperiksa
maestro hierarchy > hierarchy.json
```

Lalu cari elemennya:

```bash
grep -oE '"(text|accessibilityText)" : "[^"]*kata-kunci[^"]*"' hierarchy.json
```

Isinya berbentuk seperti ini — perhatikan `text` dan `accessibilityText` bisa **berbeda**, dan `bounds` memberitahu posisinya:

```json
{
  "text": "You found me!!!",
  "accessibilityText": "",
  "bounds": "[35,531][285,550]"
}
```

> **Jebakan yang paling mahal di repo ini:** dump hierarchy harus diambil **pada layar yang diuji**. Dump di layar home, tepat setelah aplikasi diluncurkan, tidak menjawab apa pun tentang layar lain — tapi keberadaannya memberi rasa berbukti yang keliru. Sepuluh run berlalu sebelum ini disadari.

Untuk layar yang butuh navigasi: jalankan flow yang menavigasi ke sana, lalu `maestro hierarchy` **setelahnya** — aplikasi tetap di posisi terakhir.

---

## 6. Perintah yang sering dipakai, dan jebakannya

| Perintah | Catatan |
|---|---|
| `launchApp: { clearState: true }` | mulai bersih tiap flow |
| `tapOn` | teks, `id`, atau content-desc |
| `inputText` | mengisi field yang sedang fokus |
| `hideKeyboard` | perlu sebelum menekan tombol yang tertutup papan tombol |
| `swipe: { direction: LEFT }` | gestur horizontal/vertikal |
| `scroll` | gulir vertikal lewat gestur layar |
| `assertVisible` | **memeriksa sekali**, tidak menunggu |
| `extendedWaitUntil` | menunggu & mengulang sampai timeout |
| `takeScreenshot` | menyimpan PNG, berguna untuk diagnosis |

### `assertVisible` versus `extendedWaitUntil`

```yaml
- assertVisible: "Selesai"              # sekali tembak
- assertVisible:
    text: "Selesai"
    timeout: 5000                       # DITOLAK: "Unknown Property: timeout"

- extendedWaitUntil:                    # yang benar bila perlu menunggu
    visible: "Selesai"
    timeout: 15000
```

Setelah gestur yang masih mengendap, pemeriksaan sekali-tembak bisa jatuh di jendela yang salah — elemennya tiba sesaat kemudian, tapi asersinya sudah gagal.

### `scrollUntilVisible` tidak selalu alat yang benar

```yaml
- scrollUntilVisible:
    element: "Teks Tujuan"
    direction: DOWN
    visibilityPercentage: 30     # bawaannya 100 — elemen harus UTUH di viewport
```

Dua hal yang membuatnya gagal padahal elemennya ada:

1. **`visibilityPercentage` bawaannya 100.** Elemen di tepi layar (mis. tepat di atas bilah tab) bisa terhitung belum sepenuhnya terlihat.
2. **Ia menggulir kontainer scrollable yang ditemukannya lebih dulu.** Di layar dengan carousel horizontal *dan* pembungkus vertikal, ia bisa memilih yang horizontal — dan menggulir `DOWN` di dalam pager horizontal tidak memindahkan apa pun, sebanyak apa pun diulang.

`scroll` biasa memakai gestur layar, bukan kontainer. Di layar semacam itu, `scroll` yang bekerja.

### Validasi tanpa perangkat

```bash
maestro check-syntax flows/login.yaml
# OK
```

Jalan **tanpa emulator** — kesalahan tulis YAML tidak perlu satu run CI untuk ketahuan. Hanya menerima **satu berkas**; folder akan menghasilkan `Access is denied`.

---

## 7. Menjalankan di lokal

```bash
# terminal terpisah tidak diperlukan — Maestro bicara langsung ke adb
maestro test flows/login.yaml
```

Untuk seluruh suite:

```bash
maestro test flows/
```

**Tapi untuk laporan Allure berisi langkah, jalankan PER BERKAS** — alasannya di bagian berikut.

---

## 8. Laporan Allure — jalur minimal

Maestro **tidak punya** reporter Allure. `--format` hanya menerima `JUNIT`, `HTML`, `HTML-DETAILED`, dan `NOOP`.

Kabar baiknya: `allure generate` membaca JUnit XML **secara langsung**.

```bash
maestro test flows/ --format junit --output hasil/TEST-maestro.xml
allure generate hasil --clean -o allure-report
allure open allure-report
```

Nama flow, status, dan pesan kegagalan semuanya terbawa. **Nol kode tambahan.**

**Batasnya:** badan tiap test **kosong** — `steps: []`, tanpa lampiran. Membuka sebuah test tidak memberi tahu apa yang dijalankan, dan saat merah tidak memberi tahu di langkah mana ia berhenti. Justru di situ laporan paling dibutuhkan.

Kalau itu cukup untuk kebutuhanmu, berhenti di sini. Kalau tidak, lanjut.

---

## 9. Laporan Allure berisi langkah, tangkapan layar, dan video

Maestro menulis rincian per perintah ke `commands.json` di folder debugnya:

```
~/.maestro/tests/<stempel-waktu>/<nama-flow>/
├── commands.json          # rincian per perintah + status + durasi
├── manifest.json
├── logs/
│   ├── maestro.log
│   └── device-logcat.txt
└── step-018-assertCondition-....png    # potret pada langkah GAGAL
```

Bentuk tiap entri `commands.json`:

```json
{
  "command": { "tapOnElement": { "selector": { "textRegex": "Login" } } },
  "metadata": { "status": "COMPLETED", "timestamp": 1787201537, "duration": 3638 }
}
```

> Perhatikan `textRegex` — inilah bukti langsung bahwa selektor teks adalah regex.

### Syarat mutlak: jalankan PER BERKAS

**`maestro test flows/` (seluruh folder) TIDAK menulis `commands.json`.** Folder debugnya hanya berisi `maestro.log`. Tanpa `commands.json`, tidak ada bahan untuk membangun langkah.

```bash
for berkas in flows/*.yaml; do
  [ "$(basename "$berkas")" = "config.yaml" ] && continue
  nama=$(basename "$berkas" .yaml)
  maestro test "$berkas" --format junit --output "hasil/TEST-$nama.xml" || GAGAL=1
done
```

### Konverter

Lihat [`scripts/maestro-ke-allure.mjs`](../scripts/maestro-ke-allure.mjs). Ia membaca setiap folder flow dan menulis satu berkas hasil Allure berisi langkah + lampiran.

Dua hal yang **wajib** benar, dan keduanya sempat menggagalkannya:

**1. `metadata.error` adalah OBJEK, bukan string.**

```json
"error": {
  "message": "Assertion is false: \"You found me\" is visible",
  "debugMessage": "Assertion failed. Check the UI hierarchy..."
}
```

Menaruhnya apa adanya di `statusDetails.trace` membuat Allure **menolak seluruh berkas hasil**:

```
Cannot deserialize value of type `java.lang.String` from Object value
```

Dan laporannya terbangun dengan **NOL test** — tanpa keluhan yang terlihat di ringkasan. Kegagalan paling berbahaya adalah yang sunyi. Ratakan jadi teks, dan **pertahankan `debugMessage`**: ia memuat dugaan sebab dari Maestro sendiri.

**2. `FlowStatus` punya lebih dari dua nilai.**

`COMPLETED`, `FAILED`, `RUNNING`, `PENDING`, `SKIPPED`, `WARNED`, … Pemetaan naif *"bukan FAILED berarti lulus"* diam-diam menghijaukan langkah yang tidak pernah selesai.

```js
function statusAllure(s) {
  switch ((s ?? '').toUpperCase()) {
    case 'COMPLETED': return 'passed'
    case 'FAILED':    return 'failed'
    case 'SKIPPED':
    case 'PENDING':   return 'skipped'
    default:          return 'broken'   // BUKAN 'passed'
  }
}
```

### Rekaman video

Maestro tidak merekam video di jalur ini. Pakai `adb shell screenrecord` — bagian dari Android, jadi nol dependensi tambahan:

```bash
adb shell "screenrecord --bit-rate 2000000 /sdcard/rekaman.mp4" &
PID_REKAM=$!
sleep 1

maestro test "$berkas" --format junit --output "hasil/TEST-$nama.xml" || GAGAL=1

adb shell pkill -SIGINT screenrecord || true    # SIGINT, BUKAN kill paksa
wait "$PID_REKAM" 2>/dev/null || true
sleep 2                                          # beri waktu berkas ditutup rapi

adb pull /sdcard/rekaman.mp4 "artefak/video/$nama.mp4"
```

Tiga hal yang menentukan:

- **Batas 180 detik** per rekaman. Flow yang lebih panjang harus dipecah.
- **Hentikan dengan SIGINT.** Kill paksa meninggalkan MP4 **tanpa moov atom** — berkasnya ada, ukurannya wajar, tapi tidak bisa diputar sama sekali. Jenis kerusakan yang lolos dari pemeriksaan "berkasnya ada".
- **Buat tidak fatal.** Video itu alat bantu membaca laporan; gagal merekam tidak boleh menggagalkan pengujiannya.

Lampirkan dengan tipe `video/mp4` dan Allure merendernya sebagai pemutar.

Cara memastikan videonya sah, bukan sekadar ada:

```bash
head -c 12 rekaman.mp4 | grep -ao 'ftyp'   # penanda berkas MP4
grep -ac 'moov' rekaman.mp4                # penanda MP4 ditutup rapi
```

---

## 10. CI: GitHub Actions dengan emulator Android

Lihat [`.github/workflows/maestro.yml`](../.github/workflows/maestro.yml). Yang menentukan berhasil-tidaknya:

### Runner wajib `ubuntu`

Emulator butuh akselerasi **KVM**. Runner Windows tidak punya; runner macOS memakai pengali menit **10×**. Dan izin KVM harus diberikan sebelum emulator dinyalakan:

```yaml
- name: Beri izin akses KVM
  run: |
    echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' \
      | sudo tee /etc/udev/rules.d/99-kvm4all.rules
    sudo udevadm control --reload-rules
    sudo udevadm trigger --name-match=kvm
```

### Cache AVD — dan jebakan yang menaikkan durasi run tiga kali

```yaml
- uses: actions/cache/restore@v4
  id: cache-avd
  with:
    path: |
      ~/.android/avd/*
      ~/.android/adb*
    key: avd-30

# ... buat AVD bila cache kosong ...

- name: Simpan cache AVD
  if: always() && steps.cache-avd.outputs.cache-hit != 'true'
  uses: actions/cache/save@v4
  with:
    path: |
      ~/.android/avd/*
      ~/.android/adb*
    key: avd-30
```

**Jangan pakai `actions/cache` biasa.** Langkah penyimpanannya adalah post-step yang **dilewati ketika job gagal**. Selama suite masih merah — yaitu justru saat kamu paling sering menjalankannya — cache tidak pernah tersimpan, dan setiap run membangun emulator dari nol.

Terlihat di log sebagai `Post Cache AVD ... skipped`. Setelah dipisah `restore`/`save` dengan `if: always()`, satu run di repo ini turun dari belasan menit menjadi **219 detik**.

### Patok versi APK

```yaml
env:
  APK_URL: https://github.com/.../download/v2.0.0/android.wdio.native.app.v2.0.0.apk
```

Bukan `latest`. Rilis baru bisa mengubah teks maupun `content-desc`, dan suite yang merah karena aplikasinya berubah di luar kendali kita adalah kegagalan yang tidak mengajarkan apa pun.

> APK di atas 100 MB **tidak bisa** di-commit — GitHub menolaknya, dan repo yang memuatnya gagal di-push. Biarkan CI mengunduhnya.

### Gagalkan job PALING AKHIR

```yaml
- name: Gagalkan job bila ada flow yang merah
  if: always()
  run: |
    KODE=$(cat hasil/kode-keluar.txt 2>/dev/null || echo 1)
    exit "$KODE"
```

Urutannya: jalankan → konversi → bangun laporan → unggah artefak → **baru** gagalkan. Menggagalkan job lebih awal berarti kehilangan tepat bukti yang dibutuhkan untuk memahami kegagalannya.

---

## 11. Terbitkan laporan ke GitHub Pages

```yaml
- name: Terbitkan laporan ke GitHub Pages
  if: always() && github.ref == 'refs/heads/main'
  uses: peaceiris/actions-gh-pages@v4
  with:
    github_token: ${{ secrets.GITHUB_TOKEN }}
    publish_dir: ./allure-report
```

Lalu nyalakan Pages: **Settings → Pages → Source: Deploy from a branch → `gh-pages` / `(root)`**.

Laporannya tayang di `https://<pengguna>.github.io/<repo>/`.

### Dua jebakan seputar push & verifikasi

**Berkas `.github/workflows/` butuh scope `workflow`.** Token tanpa scope itu ditolak:

```
refusing to allow an OAuth App to create or update workflow
`.github/workflows/maestro.yml` without `workflow` scope
```

Kalau kamu menyaring output push (misalnya untuk menyembunyikan token), pesan 403-nya bisa ikut tertelan dan push yang gagal terlihat seperti berhasil. **Selalu verifikasi remote-nya menerima:**

```bash
gh api "repos/<pemilik>/<repo>/commits?per_page=1" -q '.[0].sha[0:8]'
git rev-parse --short HEAD
```

**Setelah Pages dinyalakan, GitHub menambahkan workflow `pages build and deployment` sendiri.** `gh run list --limit 1` akan mengambil run *itu*, bukan suite-mu. Sebut nama workflow-nya:

```bash
gh run list --workflow="Maestro Android + Allure" --limit 1
```

---

## 12. Membaca laporannya

Klik sebuah test dan kamu mendapat: langkah per perintah dengan durasi, pemutar video, log Maestro, logcat perangkat, dan — bila merah — pesan galat asli plus potret pada langkah yang gagal.

**Kalau halaman Suites menulis "There are no items" padahal penghitung status menunjukkan angka**, itu **filter Marks** yang aktif. Ia tersimpan di localStorage peramban, jadi bertahan antar-kunjungan dan antar-laporan. Klik ikon di baris *Marks* untuk mematikannya, atau buka **Overview**/**Behaviors** yang tidak terpengaruh.

---

## 13. Daftar jebakan — referensi cepat

| Gejala | Sebab | Perbaikan |
|---|---|---|
| `Top-level directories do not contain any Flows` | `config.yaml` di akar, bukan di dalam folder flow | pindahkan ke `flows/` |
| Selektor tidak pernah cocok | teks dicocokkan **penuh**, bukan substring | pakai teks utuh, cek `maestro hierarchy` |
| Ketukan mengenai elemen yang salah | cocok penuh **case-insensitive** | pakai `content-desc` yang unik |
| `Unknown Property: timeout` | `assertVisible` tidak menerima `timeout` | pakai `extendedWaitUntil` |
| `scrollUntilVisible` tak menemukan yang jelas terlihat | `visibilityPercentage` 100, atau menggulir kontainer horizontal | turunkan nilainya, atau pakai `scroll` |
| Badan test Allure kosong | `maestro test <folder>` tak menulis `commands.json` | jalankan per berkas + konverter |
| Laporan Allure 0 test tanpa keluhan | `metadata.error` objek ditaruh di `trace` | ratakan jadi teks |
| MP4 tidak bisa diputar | perekaman di-kill paksa, tanpa moov atom | hentikan dengan SIGINT |
| Setiap run CI 5–8 menit lebih lambat | `actions/cache` tak menyimpan saat job gagal | pisah `restore`/`save` + `if: always()` |
| Push "berhasil" tapi tak ada perubahan | token tanpa scope `workflow` | cek SHA remote vs lokal |
| `0 devices connected` di Windows | probe perangkat Maestro menelan galatnya | WSL2 atau CI Linux |

---

## 14. Checklist sebelum menyebutnya selesai

- [ ] `maestro check-syntax` lolos untuk setiap flow
- [ ] Setiap asersi memakai teks **utuh**, diverifikasi dari `maestro hierarchy` pada layar yang benar
- [ ] Flow dijalankan **per berkas** kalau laporannya perlu berisi langkah
- [ ] Status non-`COMPLETED` **tidak** dipetakan ke `passed`
- [ ] Video terverifikasi punya `ftyp` **dan** `moov`
- [ ] Cache AVD tersimpan walau job gagal
- [ ] Job digagalkan **setelah** artefak terunggah
- [ ] Commit terverifikasi sampai di remote (bandingkan SHA)
- [ ] Laporan live diperiksa dari **isinya**, bukan dari log CI

---

## Penutup: apa yang sebenarnya memakan waktu

Repo ini butuh dua belas run CI. Login dan Form beres di run kedua; satu flow menghabiskan sepuluh sisanya.

Yang membuatnya mahal bukan sulitnya masalah, melainkan **satu diagnosis yang benar dengan alasan yang salah**. Sebuah perbaikan berhasil, jadi asumsi di belakangnya dianggap terbukti — padahal keliru. Asumsi keliru itu lalu mengarahkan pencarian ke gestur dan waktu tunggu selama tujuh run, padahal soalnya selalu selektor.

Ditambah satu kesalahan proses: ada dump hierarchy sejak awal, dan itu disebut "bukti". Dump itu diambil di layar yang salah. Rasa berbukti yang keliru justru menunda pengukuran yang benar.

Kalau ada satu hal yang layak dibawa dari panduan ini: **ukur di tempat yang tepat sebelum menebak, dan periksa hasilnya — bukan perintahnya.**
