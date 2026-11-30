// המצב של הלוז נשמר בריפו פרטי בגיטהאב (state.json), וכל שינוי הוא קומיט — כך יש היסטוריה מלאה וגיבוי.
// עד 30.11.2026 זה היה ב-Vercel Blob, שהושעה כשנגמרה המכסה החודשית של התוכנית החינמית.
// משתני סביבה: GH_STATE_TOKEN (טוקן עם הרשאת Contents לריפו בלבד), GH_STATE_REPO (לא חובה).
const REPO = process.env.GH_STATE_REPO || 'omerbhr129/moatza-2026-luz-state';
const API = `https://api.github.com/repos/${REPO}/contents/state.json`;
const PEOPLE = new Set(['omer', 'shaham']);
const EMPTY = () => ({ checks: {}, notes: {}, scores: {}, updated: 0 });

function gh(extra = {}) {
  if (!process.env.GH_STATE_TOKEN) throw new Error('חסר GH_STATE_TOKEN');
  return {
    Authorization: `Bearer ${process.env.GH_STATE_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'moatza-2026-luz',
    ...extra,
  };
}

async function readState() {
  const r = await fetch(`${API}?ref=main`, { headers: gh(), cache: 'no-store' });
  if (r.status === 404) return { s: EMPTY(), sha: null };
  if (!r.ok) throw new Error(`GitHub read ${r.status}`);
  const j = await r.json();
  let s = EMPTY();
  try { s = { ...EMPTY(), ...JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')) }; } catch {}
  return { s, sha: j.sha };
}

async function writeState(s, sha, message) {
  const body = { message, branch: 'main', content: Buffer.from(JSON.stringify(s, null, 1)).toString('base64') };
  if (sha) body.sha = sha;
  const r = await fetch(API, { method: 'PUT', headers: gh({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  if (r.status === 409 || r.status === 422) return false; // מישהו כתב באמצע — קוראים שוב ומנסים שוב
  if (!r.ok) throw new Error(`GitHub write ${r.status}`);
  return true;
}

const clip = (v, n) => String(v ?? '').slice(0, n);

function apply(s, op) {
  if (!op || typeof op !== 'object') return '';
  if (op.kind === 'check' && PEOPLE.has(op.who) && op.id) {
    const id = clip(op.id, 80);
    s.checks[id] = { ...(s.checks[id] || {}), [op.who]: !!op.value };
    return `${op.who} ${op.value ? 'סימן' : 'ביטל'} ${id}`;
  } else if (op.kind === 'note' && op.date) {
    s.notes[clip(op.date, 20)] = clip(op.text, 3000);
    return `הערה ${clip(op.date, 20)}`;
  } else if (op.kind === 'score' && PEOPLE.has(op.who) && op.sim && ['a', 'b'].includes(op.part)) {
    const sim = clip(op.sim, 20);
    s.scores[sim] = s.scores[sim] || {};
    s.scores[sim][op.who] = { ...(s.scores[sim][op.who] || {}), [op.part]: clip(op.value, 8) };
    return `${op.who} ציון ${sim}${op.part}`;
  }
  return '';
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json((await readState()).s);
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const ops = Array.isArray(body.ops) ? body.ops.slice(0, 50) : [];
      for (let attempt = 0; attempt < 5; attempt++) {
        if (attempt) await new Promise(r => setTimeout(r, 300 * attempt)); // שמירה של השותף באותו רגע — מחכים קצת וקוראים שוב
        const { s, sha } = await readState();
        const what = ops.map(op => apply(s, op)).filter(Boolean);
        s.updated = Date.now();
        if (await writeState(s, sha, what.join(' · ').slice(0, 200) || 'עדכון')) return res.status(200).json(s);
      }
      return res.status(409).json({ error: 'התנגשות בשמירה, לנסות שוב' });
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}
