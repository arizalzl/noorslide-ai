// Jalankan: node build-data.mjs   (Node 18+)
// Prasyarat: unduh dari tanzil.net/download ke ./raw/ :
//   quran-uthmani.txt   (teks Arab Uthmani, format text with pause marks OFF, "|" separator)
//   id.indonesian.txt   (terjemahan Indonesia Kemenag)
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
const parse = t => t.split('\n').filter(l => /^\d+\|\d+\|/.test(l)).map(l => { const [s, a, ...x] = l.split('|'); return { s: +s, a: +a, t: x.join('|').trim() }; });

async function buildQuran() {
  const ar = parse(await fs.readFile('raw/quran-uthmani.txt', 'utf8'));
  const id = new Map(parse(await fs.readFile('raw/id.indonesian.txt', 'utf8')).map(v => [`${v.s}:${v.a}`, v.t]));
  const out = ar.map(v => ({ s: v.s, a: v.a, n: SURAH[v.s - 1], ar: v.t, id: id.get(`${v.s}:${v.a}`) || '' }));
  await fs.writeFile('data/quran.json', JSON.stringify(out));
  console.log('Quran:', out.length, 'ayat');
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = items[i++]; await fn(k); } }));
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
  await pool([...cats.keys()], 5, async id => {
    const [d, a] = await Promise.all([get(`${API}/hadeeths/one/?language=id&id=${id}`), get(`${API}/hadeeths/one/?language=ar&id=${id}`)]);
    // Simpan hanya yang derajatnya shahih/hasan (cek derajat Arab)
    if (!/صحيح|حسن/.test(a.grade || '')) return;
    out.push({ id: +id, ar: a.hadeeth, id_t: d.hadeeth, attr: d.attribution || '', grade: d.grade || '', cat: cats.get(id), ex: (d.explanation || '').slice(0, 1500) });
    if (out.length % 100 === 0) console.log('Hadis terambil:', out.length);
  });
  out.sort((x, y) => x.id - y.id);
  await fs.writeFile('data/hadith.json', JSON.stringify(out));
  console.log('Hadis:', out.length);
}

await fs.mkdir('data', { recursive: true });
await buildQuran();
await buildHadith();
console.log('Selesai. Atribusi: Tanzil (tanzil.net) & HadeethEnc (hadeethenc.com).');
