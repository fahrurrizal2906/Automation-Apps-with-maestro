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
maestro test flows/ \
  --format junit \
  --output hasil/TEST-maestro.xml \
  --debug-output artefak/debug
KODE=$?
echo "::endgroup::"

echo "::group::Diagnostik: potret layar Swipe"
# SEMENTARA. Maestro 2.8.0 tidak menulis tangkapan layar sendiri di CI —
# artefak debugnya hanya berisi info sistem. Tanpa gambar, kegagalan selektor
# di layar Swipe hanya menyisakan satu baris pesan, dan perbaikannya jadi
# tebak-tebakan. Flow ini dijalankan TERPISAH dari suite, jadi tidak
# memengaruhi hitungan lulus/gagal. Dihapus begitu selektornya benar.
maestro test diagnostik/lihat-swipe.yaml || echo "diagnostik gagal (tidak fatal)"

# PENGUKURAN, bukan tebakan.
#
# Uji pembeda run 10 menyingkirkan seluruh hipotesis soal gestur dan cara
# menunggu: tangkapan layar diagnostik MENAMPILKAN "You found me!!!", tapi
# asersi terhadap teks itu tetap gagal. Jadi elemennya ada di layar namun tidak
# bisa dicocokkan Maestro.
#
# Flow diagnostik meninggalkan aplikasi pada posisi tergulir di dasar layar
# Swipe, jadi dump hierarchy DI SINI menangkap pohon view pada keadaan itu —
# lengkap dengan nama teks, label aksesibilitas, dan bounds yang sebenarnya.
# Itu satu-satunya yang belum pernah dilihat sepanjang sepuluh run.
maestro hierarchy > artefak/hierarchy-layar-swipe.txt 2>&1   || echo "dump hierarchy layar swipe gagal (tidak fatal)"
grep -o "found me[^\"]*" artefak/hierarchy-layar-swipe.txt | sort -u | head -5   || echo "tidak ada teks yang memuat \"found me\" di pohon view"
ls -la artefak/*.png 2>/dev/null || echo "tidak ada tangkapan layar"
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

echo "Maestro keluar dengan kode $KODE"
echo "$KODE" > hasil/kode-keluar.txt

# Selalu 0 di sini: kegagalan dilaporkan di step terpisah SETELAH laporan
# Allure dibangun dan artefaknya diunggah.
exit 0
