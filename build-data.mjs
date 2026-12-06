// Jalankan: node build-data.mjs   (Node 18+)
// Sumber: API quranenc.com (Al-Qur'an) dan hadeethenc.com (hadis).
// Hasil: ./data/quran.json dan ./data/hadith.json
import fs from 'node:fs/promises';

const API = 'https://hadeethenc.com/api/v1';
const SURAH = 'Al-Fatihah,Al-Baqarah,Ali Imran,An-Nisa,Al-Ma\'idah,Al-An\'am,Al-A\'raf,Al-Anfal,At-Taubah,Yunus,Hud,Yusuf,Ar-Ra\'d,Ibrahim,Al-Hijr,An-Nahl,Al-Isra,Al-Kahf,Maryam,Taha,Al-Anbiya,Al-Hajj,Al-Mu\'minun,An-Nur,Al-Furqan,Asy-Syu\'ara,An-Naml,Al-Qasas,Al-\'Ankabut,Ar-Rum,Luqman,As-Sajdah,Al-Ahzab,Saba,Fatir,Yasin,As-Saffat,Sad,Az-Zumar,Gafir,Fussilat,Asy-Syura,Az-Zukhruf,Ad-Dukhan,Al-Jasiyah,Al-Ahqaf,Muhammad,Al-Fath,Al-Hujurat,Qaf,Az-Zariyat,At-Tur,An-Najm,Al-Qamar,Ar-Rahman,Al-Waqi\'ah,Al-Hadid,Al-Mujadalah,Al-Hasyr,Al-Mumtahanah,As-Saff,Al-Jumu\'ah,Al-Munafiqun,At-Tagabun,At-Talaq,At-Tahrim,Al-Mulk,Al-Qalam,Al-Haqqah,Al-Ma\'arij,Nuh,Al-Jinn,Al-Muzzammil,Al-Muddassir,Al-Qiyamah,Al-Insan,Al-Mursalat,An-Naba,An-Nazi\'at,\'Abasa,At-Takwir,Al-Infitar,Al-Mutaffifin,Al-Insyiqaq,Al-Buruj,At-Tariq,Al-A\'la,Al-Gasyiyah,Al-Fajr,Al-Balad,Asy-Syams,Al-Lail,Ad-Duha,Asy-Syarh,At-Tin,Al-\'Alaq,Al-Qadr,Al-Bayyinah,Az-Zalzalah,Al-\'Adiyat,Al-Qari\'ah,At-Takasur,Al-\'Asr,Al-Humazah,Al-Fil,Quraisy,Al-Ma\'un,Al-Kausar,Al-Kafirun,An-Nasr,Al-Masad,Al-Ikhlas,Al-Falaq,An-Nas'.split(',');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await sleep(800 * (i + 1));
  }
  throw new Error('Gagal: ' + url);
}
const QURAN_API = 'https://quranenc.com/api/v1';
const QURAN_KEY = 'indonesian_affairs';

async function buildQuran() {
  const list = await get(`${QURAN_API}/translations/list/id`);
  const ver = (list.translations || []).find(t => t.key === QURAN_KEY)?.version;
  if (!ver) throw new Error('Nomor versi terjemahan tidak ditemukan');
  const out = [];
  for (let s = 1; s <= 114; s++) {
    const r = await get(`${QURAN_API}/translation/sura/${QURAN_KEY}/${s}`);
    for (const v of r.result || []) {
      out.push({ s: +v.sura, a: +v.aya, n: SURAH[s - 1], ar: v.arabic_text, id: v.translation, fn: v.footnotes || '', ver });
    }
    await sleep(150);
  }
  if (out.length !== 6236 || out.some(v => !v.ar || !v.id)) throw new Error('Data Quran tidak lengkap: ' + out.length);
  await fs.writeFile('data/quran.json', JSON.stringify(out));
  console.log('Quran:', out.length, 'ayat, versi', ver);
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = items[i++]; await fn(k); } }));
}

// Deteksi kata mutlak pada terjemahan (mis. "tidak pernah", "selalu") yang bisa terbaca lebih luas dari maksud hadis.
// Hasilnya disimpan sebagai `rk` (hanya bila ada). HARUS sama dengan RISK_PATTERNS/hadithRisk di index.html.
const RISK_PATTERNS = [
  /\btidak\s+(?:akan\s+)?(?:pernah|sekali\s?pun|sedikit\s?pun)\b/g,
  /\bbelum\s+pernah\b/g,
  /\bsama\s+sekali\b/g,
  /\b(?:selalu|senantiasa)\b/g,
  /\btidak\s+(?:ada\s+)?seorang\s?pun\b/g
];
function hadithRisk(text) {
  const t = String(text || '').toLowerCase(), out = new Set();
  RISK_PATTERNS.forEach(re => (t.match(re) || []).forEach(m => out.add(m.replace(/\s+/g, ' ').trim())));
  return [...out].slice(0, 4);
}

// Normalisasi derajat (teks Arab dari HadeethEnc) menjadi kunci terstruktur.
// Mengembalikan null jika derajat bukan shahih/hasan, atau mengandung kata pelemah/negasi.
function classifyGrade(g) {
  g = (g || '').trim();
  if (/ضعيف|ضعفه|موضوع|منكر|باطل|ليس\s+بصحيح|لا\s+يصح/.test(g)) return null;
  if (/صحيح\s+لغيره/.test(g)) return 'sahih-lighairih';
  if (/حسن\s+لغيره/.test(g)) return 'hasan-lighairih';
  if (/حسن\s+صحيح|صحيح\s+حسن/.test(g)) return 'hasan-sahih';
  if (/صحيح/.test(g)) return 'sahih';
  if (/حسن/.test(g)) return 'hasan';
  return null;
}

async function buildHadith() {
  const roots = await get(`${API}/categories/roots/?language=id`);
  const cats = new Map(); // id hadis -> nama kategori
  for (const c of roots) {
    for (let p = 1; ; p++) {
      const r = await get(`${API}/hadeeths/list/?language=id&category_id=${c.id}&page=${p}&per_page=50`);
      (r.data || []).forEach(h => { if (!cats.has(h.id)) cats.set(h.id, c.title); });
      if (p >= +(r.meta?.last_page || 1)) break;
      await sleep(150);
    }
    console.log('Kategori', c.title, '→ total', cats.size);
  }
  const out = [];
  const skipped = new Map(); // derajat yang dibuang -> jumlah
  await pool([...cats.keys()], 5, async id => {
    const [d, a] = await Promise.all([get(`${API}/hadeeths/one/?language=id&id=${id}`), get(`${API}/hadeeths/one/?language=ar&id=${id}`)]);
    // Simpan hanya yang derajatnya shahih/hasan (cek derajat Arab), lengkap dengan kunci derajat terstruktur
    const gradeKey = classifyGrade(a.grade);
    if (!gradeKey) { skipped.set(a.grade || '(kosong)', (skipped.get(a.grade || '(kosong)') || 0) + 1); return; }
    out.push({ id: +id, ar: a.hadeeth, id_t: d.hadeeth, attr: d.attribution || '', ref: (d.reference || a.reference || '').trim(), grade: d.grade || '', gradeKey, gradeAr: a.grade || '', cat: cats.get(id), ex: (d.explanation || '').slice(0, 1500), ...(hadithRisk(d.hadeeth).length ? { rk: hadithRisk(d.hadeeth) } : {}) });
    if (out.length % 100 === 0) console.log('Hadis terambil:', out.length);
  });
  const dist = {}; out.forEach(h => { dist[h.gradeKey] = (dist[h.gradeKey] || 0) + 1; });
  console.log('Distribusi derajat tersimpan:', dist);
  const rkc = {}; out.forEach(h => (h.rk || []).forEach(k => { rkc[k] = (rkc[k] || 0) + 1; }));
  console.log('Hadis berkata mutlak (rk):', out.filter(h => h.rk).length, 'dari', out.length, rkc);
  console.log('Derajat yang dibuang:', Object.fromEntries(skipped));
  console.log('Hadis dengan field rujukan (reference):', out.filter(h => h.ref).length, 'dari', out.length);
  out.sort((x, y) => x.id - y.id);
  await fs.writeFile('data/hadith.json', JSON.stringify(out));
  console.log('Hadis:', out.length);
}

await fs.mkdir('data', { recursive: true });
await buildQuran();
await buildHadith();
// HadeethEnc tidak punya nomor versi, jadi catat tanggal pengambilan data (WIB-agnostik, format YYYY-MM-DD, UTC)
await fs.writeFile('data/meta.json', JSON.stringify({ hadithFetched: new Date().toISOString().slice(0, 10) }));
console.log('Selesai. Atribusi: QuranEnc (quranenc.com) & HadeethEnc (hadeethenc.com).');
