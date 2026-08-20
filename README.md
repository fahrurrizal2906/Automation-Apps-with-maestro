# Automation Apps with Maestro

Mobile automation testing untuk Android dengan **Maestro**, dijalankan otomatis di **GitHub Actions** dengan laporan **Allure** yang terbit ke GitHub Pages.

Aplikasi yang diuji adalah **WebdriverIO Demo App** (`com.wdiodemoapp`) — aplikasi demo terbuka, jadi siapa pun bisa menjalankan suite ini dan memverifikasi hasilnya sendiri.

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
| `swipe.yaml` | Swipe kiri/kanan + gulir ke konten tersembunyi | teks `You Found me!!!` |

Semua asersi memakai **teks tampak**, bukan `resource-id`. Itu pilihan sadar: teks adalah yang benar-benar dilihat pengguna, dan pencocokan teks Maestro juga membaca label aksesibilitas — jadi satu selektor menjangkau keduanya.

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

npm test        # jalankan flow, hasilkan JUnit XML + artefak debug
npm run report  # bangun laporan Allure
```

**Catatan untuk pengguna Windows:** Maestro 2.8.0 di sebagian mesin Windows melaporkan `0 devices connected` walau `adb` melihat emulatornya. Penyebabnya ada di probe per-device Maestro, yang menelan galatnya sehingga tidak ada pesan yang bisa dibaca. Jalan keluarnya WSL2 atau — seperti repo ini — menjalankannya di CI Linux.

## Bagaimana laporan Allure-nya dibuat

Maestro **tidak punya** reporter Allure; `--format` hanya menerima `JUNIT`, `HTML`, `HTML-DETAILED`, dan `NOOP`.

Tapi Allure membaca JUnit XML secara langsung, jadi tidak ada konverter di repo ini:

```bash
maestro test flows/ --format junit --output hasil/TEST-maestro.xml
allure generate hasil --clean -o allure-report
```

Nama flow, status, dan pesan kegagalan semuanya terbawa.

**Batasnya jujur:** laporannya setingkat **flow**, bukan setingkat langkah. Tangkapan layar dan rincian per perintah ada di artefak `--debug-output`, terpisah dari laporan Allure. Kalau suatu saat perlu langkah-per-langkah di dalam Allure, di situlah konverter khusus mulai berbayar — sebelum itu, tidak.
