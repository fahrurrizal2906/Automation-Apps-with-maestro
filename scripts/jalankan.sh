#!/usr/bin/env bash
#
# Dijalankan DI DALAM emulator-runner: emulator sudah menyala dan adb siap.
#
# Sengaja TIDAK memakai `set -e`. Flow yang gagal harus tetap menghasilkan
# laporan — laporan justru paling dibutuhkan ketika test merah. Kode keluar
# Maestro disimpan, dipakai di akhir, sehadi job tetap merah kalau ada yang
# gagal tapi artefaknya tetap terbit.
set -uo pipefail

mkdir -p hasil artefak

echo "::group::Pasang APK"
adb install -r apps/app.apk
echo "::endgroup::"

echo "::group::Matikan animasi sistem"
# Animasi membuat elemen dianggap "belum stabil" dan memperlambat setiap
# ketukan. Mematikannya membuat run lebih cepat DAN lebih tidak rapuh.
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
echo "::endgroup::"

echo "::group::Dump hierarchy untuk debug selektor"
# Nilainya besar saat run pertama. Kalau ada selektor yang tidak ketemu, pohon
# view inilah yang menunjukkan nama sebenarnya — tanpa ini, kegagalan selektor
# hanya menyisakan "element not found" tanpa petunjuk apa pun.
adb shell monkey -p com.wdiodemoapp -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 6
maestro hierarchy > artefak/hierarchy.txt 2>&1 || echo "hierarchy gagal diambil (tidak fatal)"
echo "::endgroup::"

echo "::group::Jalankan flow Maestro"
# Tiap flow dijalankan PER BERKAS, bukan `maestro test flows/`.
#
# Bukan soal selera: `maestro test <folder>` TIDAK menulis `commands.json` per
# flow — folder debugnya hanya berisi `maestro.log`. Tanpa commands.json, badan
# tiap test di laporan Allure kosong (`steps: []`), dan laporan yang tidak bisa
# memberi tahu langkah mana yang gagal kehilangan gunanya justru saat merah.
#
# Dijalankan per berkas, tiap flow mendapat folder debugnya sendiri lengkap
# dengan commands.json — bahan untuk scripts/maestro-ke-allure.mjs.
#
# `config.yaml` dilewati: ia konfigurasi workspace, bukan flow.
GAGAL=0
for berkas in flows/*.yaml; do
  [ "$(basename "$berkas")" = "config.yaml" ] && continue
  nama=$(basename "$berkas" .yaml)
  echo "--- $nama ---"
  maestro test "$berkas" --format junit --output "hasil/TEST-$nama.xml" || GAGAL=1
done
echo "::endgroup::"

echo "::group::Kumpulkan artefak debug Maestro"
# `--debug-output` di run pertama tidak menghasilkan apa pun — artefaknya hanya
# 3,5 KB, isinya cuma dump hierarchy yang kita ambil sendiri. Maestro menulis
# tangkapan layar dan hierarchy saat gagal ke ~/.maestro/tests/<timestamp>/,
# jadi folder itulah yang harus disalin. Tanpa ini, kegagalan selektor hanya
# menyisakan satu baris pesan tanpa gambaran layarnya.
if [ -d "$HOME/.maestro/tests" ]; then
  cp -r "$HOME/.maestro/tests" artefak/maestro-tests || true
  echo "disalin: $(find artefak/maestro-tests -type f | wc -l) berkas"
else
  echo "~/.maestro/tests tidak ada"
fi
echo "::endgroup::"

echo "Maestro keluar dengan kode $GAGAL"
echo "$GAGAL" > hasil/kode-keluar.txt

# Selalu 0 di sini: kegagalan dilaporkan di step terpisah SETELAH laporan
# Allure dibangun dan artefaknya diunggah.
exit 0
