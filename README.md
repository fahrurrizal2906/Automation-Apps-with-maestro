# Automation Apps with Maestro

Mobile automation testing untuk Android dengan **Maestro**, dijalankan otomatis di **GitHub Actions** dengan laporan **Allure** yang terbit ke GitHub Pages.

Aplikasi yang diuji adalah **WebdriverIO Demo App** (`com.wdiodemoapp`) — aplikasi demo terbuka, jadi siapa pun bisa menjalankan suite ini dan memverifikasi hasilnya sendiri.

> **Baru mulai dengan Maestro?** [`docs/PANDUAN.md`](docs/PANDUAN.md) memuat
> panduan lengkap dari pemasangan sampai laporan Allure terbit — termasuk setiap
> jebakan yang memakan waktu saat membangun repo ini.

## Kenapa repo ini ada di samping repo WDIO

Skenarionya **sengaja sama** dengan [Automation-apps-with-WDIO-cucumber](https://github.com/fahrurrizal2906/Automation-apps-with-WDIO-cucumber): aplikasi yang sama, perilaku yang sama, alat yang berbeda. Yang bisa dibandingkan langsung adalah biaya menuliskannya.

Contoh paling tajam — gestur swipe. Di repo WDIO:

```ts
const location = await card.getLocation()
const size = await card.getSize()
await driver.performActions([{
  type: 'pointer', id: 'finger1', parameters: { pointerType: 'touch' },
  actions: [
    { type: 'pointerMove', duration: 100, x: location.x + size.width * 0.8, y: ... },
    { type: 'pointerDown', button: 0 },
    { type: 'pause', duration: 800 },
    { type: 'pointerMove', duration: 1000, x: location.x + size.width * 0.2, y: ... },
    { type: 'pointerUp', button: 0 },
  ],
}])
await driver.releaseActions()
```

Di sini:

```yaml
- swipe:
    direction: LEFT
```

Itu bukan berarti Maestro selalu lebih baik. Appium memberi kendali penuh atas
gestur dan akses ke seluruh protokol WebDriver; Maestro menukar kendali itu
dengan keringkasan dan toleransi flakiness bawaan. Repo ini menunjukkan
keduanya, bukan menobatkan salah satu.

## Flow

| Flow | Yang diuji | Asersi |
|---|---|---|
| `login.yaml` | Login dengan kredensial valid | teks `You are logged in!` |
| `form.yaml` | Input teks, switch, dropdown, tombol | teks `This button is active` |
| `swipe.yaml` | Swipe kiri/kanan + gulir ke konten tersembunyi | teks `You found me!!!` |

Semua asersi memakai **teks tampak**, bukan `resource-id`. Itu pilihan sadar: teks adalah yang benar-benar dilihat pengguna, dan pencocokan teks Maestro juga membaca label aksesibilitas — jadi satu selektor menjangkau keduanya.

Tapi teksnya harus **utuh**: selektor Maestro dicocokkan penuh, bukan substring. Perhatikan tanda seru pada tabel di atas — menghilangkannya membuat selektornya tidak pernah cocok. Alasannya di bagian jebakan di bawah.

## Menjalankan di CI

Sudah berjalan sendiri: tiap push ke `main` memicu workflow, dan laporan Allure-nya terbit ke GitHub Pages.

Yang menentukan berhasil-tidaknya emulator di runner:

- **Runner harus `ubuntu`.** Emulator butuh akselerasi KVM; runner Windows tidak punya, dan runner macOS memakai pengali menit 10×.
- **Izin KVM** diberikan lewat aturan udev sebelum emulator dinyalakan.
- **AVD di-cache.** Tanpa cache, tiap run membuang 5–8 menit hanya untuk boot dingin.
- **Versi APK dipatok.** Rilis baru aplikasi demo bisa mengubah teks maupun `content-desc`; suite yang merah karena aplikasinya berubah di luar kendali kita adalah kegagalan yang tidak mengajarkan apa pun.

## Menjalankan di lokal

```bash
npm ci

# Unduh APK-nya (tidak disertakan di repo: 104 MB, di atas batas GitHub)
mkdir -p apps
curl -fsSL -o apps/app.apk \
  https://github.com/webdriverio/native-demo-app/releases/download/v2.0.0/android.wdio.native.app.v2.0.0.apk

# Pasang di emulator yang sudah berjalan
adb install -r apps/app.apk

npm test        # jalankan flow, hasilkan JUnit XML
npm run report  # bangun laporan Allure
```

**Catatan untuk pengguna Windows:** Maestro 2.8.0 di sebagian mesin Windows melaporkan `0 devices connected` walau `adb` melihat emulatornya. Penyebabnya ada di probe per-device Maestro, yang menelan galatnya sehingga tidak ada pesan yang bisa dibaca. Jalan keluarnya WSL2 atau — seperti repo ini — menjalankannya di CI Linux.

## Jebakan Maestro yang dibayar di repo ini

Suite ini butuh **dua belas run CI** sampai hijau. Sebelas yang pertama bukan
kesialan — masing-masing mengajarkan satu hal, dan semuanya dicatat di sini
supaya orang berikutnya tidak membayar ulang.

**Selektor teks dicocokkan PENUH, bukan substring.** Ini akar tujuh run yang
gagal. `"You found me"` tidak pernah cocok dengan elemen bertekskan
`"You found me!!!"`. Selektornya regex dan tidak peka huruf besar-kecil, tapi
harus cocok seutuhnya. Perhatikan polanya: setiap selektor yang berhasil di repo
ini cocok utuh — `"Swipe"`, `"button-LOGIN"`, `"This button is active"`.

**Pencocokan penuh yang case-insensitive bisa mengenai elemen yang salah.**
`tapOn: "LOGIN"` mengenai tab `"Login"`, bukan tombol submit — keduanya cocok
penuh kalau huruf besar-kecil diabaikan. Untuk tombol, pakai `content-desc`-nya
(`button-LOGIN`); aplikasi ini menamainya `button-<Label>`.

**`assertVisible` memeriksa sekali; `extendedWaitUntil` menunggu.** Setelah
gestur yang masih mengendap, pemeriksaan sekali-tembak bisa jatuh di jendela
yang salah. Dan `assertVisible` **tidak menerima** properti `timeout` — ia
menolak dengan "Unknown Property".

**`scrollUntilVisible` menggulir kontainer scrollable yang ditemukannya lebih
dulu.** Di layar dengan carousel horizontal DAN pembungkus vertikal, ia bisa
memilih yang horizontal — dan menggulir `DOWN` di dalam pager horizontal tidak
memindahkan apa pun, sebanyak apa pun diulang. `scroll` biasa memakai gestur
layar, bukan kontainer.

**`config.yaml` wajib di dalam direktori workspace** yang di-pass ke
`maestro test`. Di akar repo ia diabaikan, dan Maestro menolak dengan
"Top-level directories do not contain any Flows" — pesan yang menyesatkan,
karena flow-nya jelas ada.

**`maestro check-syntax` jalan tanpa perangkat.** Kesalahan tulis YAML tidak
perlu satu run CI untuk ketahuan. Berguna khusus di Windows, tempat Maestro
2.8.0 melaporkan `0 devices connected` walau `adb` melihat emulatornya.

### Dua jebakan yang bukan soal Maestro

**`actions/cache` tidak menyimpan saat job gagal.** Langkah penyimpanannya
adalah post-step yang dilewati. Karena suite ini merah selama flow-nya belum
benar, cache AVD tidak pernah tersimpan sekali pun — setiap run membangun
emulator dari nol, 5-8 menit terbuang tiap kali. Terlihat di log sebagai
"Post Cache AVD ... skipped". Perbaikannya `actions/cache/restore` +
`actions/cache/save` terpisah dengan `if: always()`. Sesudahnya satu run turun
dari belasan menit menjadi **219 detik**.

**Alat ukur bisa mengubah yang diukur.** Flow diagnostik dengan potret di antara
tiap guliran BERHASIL menemukan elemennya, sementara flow yang sama tanpa potret
gagal — karena memotret memakan beberapa ratus milidetik, dan jeda itulah yang
dibutuhkan. Kesimpulan "tiga gulir cukup" tercemar oleh instrumennya sendiri.

**Dan yang paling mahal:** dump `maestro hierarchy` harus diambil **pada layar
yang diuji**. Dump di layar home, tepat setelah aplikasi diluncurkan, tidak
menjawab apa pun tentang layar lain — tapi keberadaannya memberi rasa berbukti
yang keliru selama sepuluh run.

## Bagaimana laporan Allure-nya dibuat

Maestro **tidak punya** reporter Allure; `--format` hanya menerima `JUNIT`,
`HTML`, `HTML-DETAILED`, dan `NOOP`.

`allure generate` sebenarnya bisa membaca JUnit XML Maestro **secara langsung**,
dan itu cukup untuk daftar lulus/gagal. Tapi badan tiap test-nya **kosong** —
`steps: []`, tanpa lampiran. Membuka sebuah test tidak memberi tahu apa yang
dijalankan, dan saat merah tidak memberi tahu di langkah mana ia berhenti.
Justru di situ laporan paling dibutuhkan.

Karena itu ada satu langkah konversi, `scripts/maestro-ke-allure.mjs`:

```bash
npm test           # tiap flow dijalankan PER BERKAS
npm run report     # konversi + bangun laporan
```

Hasilnya laporan berisi **langkah per perintah** (dengan status dan durasi
masing-masing), **rekaman video**, **tangkapan layar**, dan pesan galat Maestro
yang sebenarnya — termasuk `debugMessage`-nya, yang memuat dugaan sebab dari
Maestro sendiri.

### Rekaman video

Tiap flow direkam dengan `adb shell screenrecord` dan dilampirkan sebagai
`video/mp4`, yang dirender Allure sebagai pemutar di dalam badan test.

Dipakai `screenrecord`, bukan fasilitas Maestro, karena ia bagian dari Android
sendiri — tidak menambah dependensi apa pun. Tiga hal yang perlu diketahui:

- Batas **180 detik** per rekaman. Flow di sini sekitar 25 detik, jadi aman;
  flow yang lebih panjang harus dipecah.
- Penghentiannya memakai **SIGINT**, bukan kill paksa. Kill paksa meninggalkan
  MP4 tanpa moov atom — berkasnya ada, ukurannya wajar, tapi tidak bisa
  diputar sama sekali.
- Seluruh langkah perekaman dibuat **tidak fatal**. Video itu alat bantu
  membaca laporan; gagal merekam tidak boleh menggagalkan pengujiannya.

Maestro juga menyimpan tangkapan layar pada langkah yang GAGAL (mis.
`step-018-assertCondition-You_found_me.png`), dan itu ikut terlampir. Jadi
kegagalan punya dua bukti visual sekaligus: rekaman jalannya, dan potret
tepat pada saat berhenti.

Tiga hal yang membuat konversi ini bekerja, dan ketiganya sempat menggagalkannya:

**Flow harus dijalankan PER BERKAS.** `maestro test flows/` tidak menulis
`commands.json` — folder debugnya hanya berisi `maestro.log`. Tanpa
`commands.json` tidak ada bahan untuk membangun langkah.

**Hanya `COMPLETED` yang boleh menjadi `passed`.** `FlowStatus` Maestro punya
lebih dari dua nilai (COMPLETED, FAILED, RUNNING, PENDING, SKIPPED, WARNED, …).
Pemetaan naif "bukan FAILED berarti lulus" diam-diam menghijaukan langkah yang
tidak pernah selesai. Nilai yang tak dikenal dipetakan ke `broken`, bukan
`passed`.

**`metadata.error` adalah OBJEK, bukan string.** Menaruhnya apa adanya di
`statusDetails.trace` membuat Allure **menolak seluruh berkas hasil** —
"Cannot deserialize value of type java.lang.String from Object value" — dan
laporannya terbangun dengan **nol test** tanpa keluhan yang terlihat di
ringkasan. Kegagalan paling berbahaya adalah yang sunyi; ini ditemukan dengan
menjalankan konverternya di lokal terhadap artefak run sungguhan, bukan dengan
mendorongnya ke CI dan berharap.

JUnit XML tetap dihasilkan di `hasil/` sebagai keluaran portabel, tapi bukan itu
yang dipakai membangun laporan.
