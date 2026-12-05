// Jalankan: node build-data.mjs   (Node 18+)
// Sumber: API quranenc.com (Al-Qur'an), hadeethenc.com (hadis), dan events.api.islamic.network (peristiwa, opsional).
// Hasil: ./data/quran.json, ./data/hadith.json, ./data/events.json (+ events-review.json untuk kurasi)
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
    out.push({ id: +id, ar: a.hadeeth, id_t: d.hadeeth, attr: d.attribution || '', ref: (d.reference || a.reference || '').trim(), grade: d.grade || '', gradeKey, gradeAr: a.grade || '', cat: cats.get(id), ex: (d.explanation || '').slice(0, 1500) });
    if (out.length % 100 === 0) console.log('Hadis terambil:', out.length);
  });
  const dist = {}; out.forEach(h => { dist[h.gradeKey] = (dist[h.gradeKey] || 0) + 1; });
  console.log('Distribusi derajat tersimpan:', dist);
  console.log('Derajat yang dibuang:', Object.fromEntries(skipped));
  console.log('Hadis dengan field rujukan (reference):', out.filter(h => h.ref).length, 'dari', out.length);
  out.sort((x, y) => x.id - y.id);
  await fs.writeFile('data/hadith.json', JSON.stringify(out));
  console.log('Hadis:', out.length);
}

// ===== Peristiwa Islami (opsional): Events API Islamic Network =====
// Alur: ambil semua peristiwa -> tulis data/events-review.json (bahan kurasi) ->
// saring dengan events-allow.json (whitelist slug + kata kunci dalil `q`) -> tulis data/events.json.
// Kegagalan API TIDAK menggagalkan build Qur'an/hadis; events.json lama dipertahankan.
const EV_API = process.env.EVENTS_API || 'https://events.api.islamic.network/v1';
const EV_KIND = { observance: 'ibadah', birth: 'sirah', passing: 'sirah', historical: 'sejarah' };
const EV_KINDS_OK = new Set(['nabi', 'sirah', 'ibadah', 'puasa', 'sejarah', 'tema']);
const firstText = o => (o && (o.id || o.en || o['ar-Latn'] || Object.values(o)[0])) || '';

async function buildEvents() {
  const all = [];
  for (let p = 1; ; p++) {
    const r = await get(`${EV_API}/events?limit=200&page=${p}`);
    (r.data || []).forEach(e => all.push(e));
    if (p >= +(r.meta?.pages || 1)) break;
    await sleep(150);
  }
  if (!all.length) throw new Error('Events API mengembalikan 0 peristiwa');

  let allow = {};
  try { allow = JSON.parse(await fs.readFile('events-allow.json', 'utf8')); } catch { console.log('events-allow.json tidak ada: events.json akan kosong.'); }
  delete allow._petunjuk;

  const review = all
    .filter(e => e.slug && e.date && e.date.month >= 1 && e.date.month <= 12 && e.date.day >= 1 && e.date.day <= 30)
    .map(e => ({
      slug: e.slug, m: e.date.month, d: e.date.day, cat: e.category || '',
      en: e.title?.en || firstText(e.title), latin: e.title?.['ar-Latn'] || '', ar: e.title?.ar || '',
      yh: e.year?.hijri ?? null, yg: e.year?.gregorian ?? null, allowed: !!allow[e.slug]
    }))
    .sort((a, b) => a.m - b.m || a.d - b.d || a.slug.localeCompare(b.slug));
  await fs.writeFile('data/events-review.json', JSON.stringify(review, null, 1));
  const byCat = {}; review.forEach(e => { byCat[e.cat || '(tanpa kategori)'] = (byCat[e.cat || '(tanpa kategori)'] || 0) + 1; });
  console.log('Events API:', review.length, 'peristiwa. Per kategori:', byCat);

  const bySlug = new Map(all.map(e => [e.slug, e]));
  const out = [];
  for (const [slug, cfg] of Object.entries(allow)) {
    const e = bySlug.get(slug);
    if (!e) { console.warn('events-allow: slug tidak ditemukan di API ->', slug); continue; }
    if (!cfg || !String(cfg.q || '').trim()) { console.warn('events-allow: "q" wajib diisi, dilewati ->', slug); continue; }
    const yr = e.year ? ` (${[e.year.hijri != null ? e.year.hijri + ' H' : '', e.year.gregorian != null ? e.year.gregorian + ' M' : ''].filter(Boolean).join(' / ')})` : '';
    const title = cfg.t || ((e.title?.en || firstText(e.title)) + yr);
    const k = EV_KINDS_OK.has(cfg.k) ? cfg.k : (EV_KIND[e.category] || 'sejarah');
    const note = [cfg.n, 'Sumber: Islamic Network Events API. Tanggal bisa berbeda antar rujukan; verifikasi sebelum diposting.'].filter(Boolean).join(' ');
    out.push({ slug, m: e.date.month, d: e.date.day, k, t: title, q: String(cfg.q).trim(), n: note, force: !!cfg.force });
  }
  out.sort((a, b) => a.m - b.m || a.d - b.d);
  await fs.writeFile('data/events.json', JSON.stringify(out));
  console.log('Events terpakai (lolos whitelist):', out.length);
  return out.length;
}

await fs.mkdir('data', { recursive: true });
await buildQuran();
await buildHadith();
let eventsOk = false;
try { await buildEvents(); eventsOk = true; } catch (e) { console.warn('PERINGATAN: peristiwa islami dilewati (' + e.message + '). data/events.json lama dipertahankan.'); }
// HadeethEnc tidak punya nomor versi, jadi catat tanggal pengambilan data (WIB-agnostik, format YYYY-MM-DD, UTC)
const today = new Date().toISOString().slice(0, 10);
let prev = {}; try { prev = JSON.parse(await fs.readFile('data/meta.json', 'utf8')); } catch {}
await fs.writeFile('data/meta.json', JSON.stringify({ ...prev, hadithFetched: today, ...(eventsOk ? { eventsFetched: today } : {}) }));
console.log('Selesai. Atribusi: QuranEnc (quranenc.com), HadeethEnc (hadeethenc.com) & Islamic Network Events API (islamic.network).');
