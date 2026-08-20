/**
 * Mengubah keluaran debug Maestro menjadi hasil Allure BERISI LANGKAH.
 *
 * KENAPA INI ADA. `allure generate` bisa membaca JUnit XML Maestro secara
 * langsung, dan itu cukup untuk daftar lulus/gagal. Tapi badan tiap test-nya
 * KOSONG — `steps: []`, tanpa lampiran. Membuka sebuah test di laporan tidak
 * memberi tahu apa pun tentang apa yang dijalankan, dan saat merah tidak
 * memberi tahu di langkah mana ia berhenti. Justru di situ laporan paling
 * dibutuhkan.
 *
 * Maestro menulis rincian per perintah ke `commands.json` di folder debugnya,
 * TAPI hanya ketika dijalankan per berkas. `maestro test flows/` (seluruh
 * folder) cuma menghasilkan `maestro.log`. Karena itu `jalankan.sh` memanggil
 * tiap flow satu per satu.
 *
 * SOAL STATUS — ini bagian yang paling gampang salah dan paling berbahaya.
 * `FlowStatus` Maestro punya lebih dari dua nilai: COMPLETED, FAILED, RUNNING,
 * PENDING, SKIPPED, WARNED, dan lain-lain. Pemetaan yang naif ("bukan FAILED
 * berarti lulus") diam-diam menghijaukan langkah yang tidak pernah selesai.
 * Di sini HANYA `COMPLETED` yang menjadi `passed`; sisanya dipetakan eksplisit,
 * dan nilai yang tak dikenal menjadi `broken` — bukan `passed`.
 */
import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, extname, basename } from 'node:path'

const DIR_DEBUG = process.argv[2] ?? 'artefak/maestro-tests'
const DIR_HASIL = process.argv[3] ?? 'allure-results'

/** Status Maestro -> status Allure. Konservatif: hanya COMPLETED yang lulus. */
function statusAllure(s) {
  switch ((s ?? '').toUpperCase()) {
    case 'COMPLETED':
      return 'passed'
    case 'FAILED':
      return 'failed'
    case 'SKIPPED':
    case 'PENDING':
      return 'skipped'
    // RUNNING, CANCELED, WARNED, dan apa pun yang belum dikenal: JANGAN
    // dianggap lulus. `broken` membuatnya terlihat di laporan alih-alih hilang.
    default:
      return 'broken'
  }
}

/** Ringkasan selektor supaya nama langkah bisa dibaca manusia. */
function ringkasSelektor(sel) {
  if (!sel || typeof sel !== 'object') return ''
  const bagian = []
  for (const [k, v] of Object.entries(sel)) {
    if (v === false || v === null || v === undefined) continue
    if (k === 'optional') continue
    if (typeof v === 'object') continue
    bagian.push(`${k.replace(/Regex$/, '')}=${v}`)
  }
  return bagian.join(', ')
}

/** Nama langkah yang menjelaskan diri sendiri, per jenis perintah Maestro. */
function namaLangkah(command) {
  const jenis = Object.keys(command)[0]
  const c = command[jenis] ?? {}
  switch (jenis) {
    case 'launchAppCommand':
      return `Buka aplikasi ${c.appId ?? ''}${c.clearState ? ' (state dibersihkan)' : ''}`
    case 'tapOnElement':
      return `Ketuk ${ringkasSelektor(c.selector)}`
    case 'tapOnPointV2Command':
      return `Ketuk titik ${c.point ?? ''}`
    case 'inputTextCommand':
      return `Isi teks "${c.text ?? ''}"`
    case 'hideKeyboardCommand':
      return 'Sembunyikan papan tombol'
    case 'swipeCommand':
      return `Geser ${c.direction ?? ''}`
    case 'scrollCommand':
      return 'Gulir vertikal'
    case 'scrollUntilVisible':
    case 'scrollUntilVisibleCommand':
      return `Gulir sampai terlihat: ${ringkasSelektor(c.selector ?? c.element)}`
    case 'assertConditionCommand':
      return `Pastikan ${ringkasKondisi(c.condition)}`
    case 'extendedWaitUntilCommand':
      return `Tunggu sampai ${ringkasKondisi(c.condition)} (maks ${c.timeoutMs ?? c.timeout ?? '?'} ms)`
    case 'takeScreenshotCommand':
      return `Tangkapan layar ${c.path ?? ''}`
    case 'waitForAnimationToEndCommand':
      return 'Tunggu animasi selesai'
    case 'applyConfigurationCommand':
    case 'defineVariablesCommand':
      return null // derau, bukan langkah yang berarti
    default:
      return jenis.replace(/Command$/, '')
  }
}

/**
 * Merata-kan galat Maestro menjadi teks.
 *
 * `metadata.error` adalah OBJEK `{message, debugMessage}`, bukan string.
 * Menaruhnya apa adanya di `statusDetails.trace` membuat Allure MENOLAK
 * seluruh berkas hasil — "Cannot deserialize value of type java.lang.String
 * from Object value" — dan laporannya terbangun dengan NOL test tanpa keluhan
 * yang terlihat di ringkasan. Kegagalan paling berbahaya: sunyi.
 *
 * `debugMessage` sengaja dipertahankan; ia memuat petunjuk diagnostik Maestro
 * sendiri (dugaan sebab, saran memeriksa hierarchy) yang justru paling berguna
 * saat membaca laporan yang merah.
 */
function galatKeTeks(e) {
  if (!e) return null
  if (typeof e === 'string') return e
  const bagian = [e.message, e.debugMessage].filter((x) => typeof x === 'string' && x.length)
  return bagian.length ? bagian.join('\n\n') : JSON.stringify(e)
}

function ringkasKondisi(k) {
  if (!k || typeof k !== 'object') return ''
  if (k.visible) return `terlihat: ${ringkasSelektor(k.visible)}`
  if (k.notVisible) return `tidak terlihat: ${ringkasSelektor(k.notVisible)}`
  return JSON.stringify(k).slice(0, 80)
}

function cariFolderFlow(akar) {
  const hasil = []
  if (!existsSync(akar)) return hasil
  for (const stempel of readdirSync(akar)) {
    const p = join(akar, stempel)
    if (!statSync(p).isDirectory()) continue
    for (const flow of readdirSync(p)) {
      const q = join(p, flow)
      if (statSync(q).isDirectory() && existsSync(join(q, 'commands.json'))) {
        hasil.push({ nama: flow, dir: q })
      }
    }
  }
  return hasil
}

/** Kumpulkan berkas yang layak dilampirkan (tangkapan layar & log). */
function cariLampiran(dir, keluar = []) {
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama)
    if (statSync(p).isDirectory()) cariLampiran(p, keluar)
    else if (['.png', '.jpg', '.mp4', '.log', '.txt'].includes(extname(nama).toLowerCase())) {
      keluar.push(p)
    }
  }
  return keluar
}

function tipeMime(p) {
  const e = extname(p).toLowerCase()
  if (e === '.png') return 'image/png'
  if (e === '.jpg') return 'image/jpeg'
  // Allure merender video/mp4 sebagai pemutar di dalam badan test.
  if (e === '.mp4') return 'video/mp4'
  return 'text/plain'
}

mkdirSync(DIR_HASIL, { recursive: true })
const flows = cariFolderFlow(DIR_DEBUG)

if (flows.length === 0) {
  console.error(
    `Tidak ada commands.json di bawah ${DIR_DEBUG}. ` +
      'Pastikan tiap flow dijalankan PER BERKAS — `maestro test <folder>` tidak menulisnya.',
  )
  process.exit(1)
}

let total = 0
for (const { nama, dir } of flows) {
  const perintah = JSON.parse(readFileSync(join(dir, 'commands.json'), 'utf8'))

  const langkah = []
  let gagalPertama = null

  for (const p of perintah) {
    const label = namaLangkah(p.command ?? {})
    if (label === null) continue

    const st = statusAllure(p.metadata?.status)
    const mulai = p.metadata?.timestamp ?? Date.now()
    const durasi = p.metadata?.duration ?? 0

    langkah.push({
      name: label,
      status: st,
      stage: 'finished',
      start: mulai,
      stop: mulai + durasi,
      steps: [],
      attachments: [],
      parameters: [],
    })

    if (st !== 'passed' && gagalPertama === null) {
      gagalPertama = {
        label,
        status: st,
        pesan: galatKeTeks(p.metadata?.error) ?? galatKeTeks(p.metadata?.insight?.message),
      }
    }
  }

  const mulai = langkah.length ? Math.min(...langkah.map((l) => l.start)) : Date.now()
  const selesai = langkah.length ? Math.max(...langkah.map((l) => l.stop)) : mulai

  // Lampiran: tangkapan layar dan log dari folder debug flow ini.
  const lampiran = []
  for (const berkas of cariLampiran(dir)) {
    const sumber = `${randomUUID()}-attachment${extname(berkas)}`
    copyFileSync(berkas, join(DIR_HASIL, sumber))
    lampiran.push({ name: basename(berkas), source: sumber, type: tipeMime(berkas) })
  }

  const hasil = {
    uuid: randomUUID(),
    // historyId stabil per nama flow, supaya Allure bisa merangkai riwayat
    // antar-run alih-alih menganggapnya test baru setiap kali.
    historyId: createHash('sha256').update(nama).digest('hex'),
    name: nama,
    fullName: `flows/${nama}`,
    status: gagalPertama ? gagalPertama.status : 'passed',
    stage: 'finished',
    start: mulai,
    stop: selesai,
    steps: langkah,
    attachments: lampiran,
    parameters: [],
    labels: [
      { name: 'suite', value: 'Maestro Android' },
      { name: 'framework', value: 'Maestro' },
      { name: 'host', value: process.env.RUNNER_NAME ?? 'lokal' },
    ],
  }

  if (gagalPertama) {
    // Pesan Maestro sendiri ditaruh di depan — itu yang paling informatif di
    // daftar kegagalan. Nama langkahnya masuk ke trace, bukan sebaliknya.
    const pesanUtama = (gagalPertama.pesan ?? '').split('\n')[0]
    hasil.statusDetails = {
      message: pesanUtama || `Gagal di langkah: ${gagalPertama.label}`,
      trace: [
        `Langkah: ${gagalPertama.label}`,
        gagalPertama.pesan ?? '(Maestro tidak menyertakan rincian galat di commands.json)',
      ].join('\n\n'),
    }
  }

  writeFileSync(join(DIR_HASIL, `${hasil.uuid}-result.json`), JSON.stringify(hasil, null, 2))
  total++
  console.log(
    `${hasil.status === 'passed' ? 'LULUS' : 'GAGAL'}  ${nama}  ` +
      `(${langkah.length} langkah, ${lampiran.length} lampiran)`,
  )
}

console.log(`${total} hasil ditulis ke ${DIR_HASIL}`)
