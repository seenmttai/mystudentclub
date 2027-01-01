// Events page: the MSC Industrial Training Program banner, exactly as the home page shows it. Same row of public."Banners"
// (same image, same link), so it changes and switches off with the home banner: when registrations close, the row's Type
// is no longer 'Industrial' and nothing shows here either. Home rules kept: a visible_to_unenrolled banner is for students
// with no course yet, and web_only banners stay out of the phone apps (data-msc-program-banner="app").
// A signed-out visitor costs one small request and no library. If anything fails, the page simply has no banner.

const PROGRAM_PATH = '/ca-industrial-training-program';
const TIMEOUT_MS = 6000;

const trimSlash = (path) => path.replace(/\/+$/, '');

function parseUrl(value) {
  try {
    const url = new URL(value, 'https://www.mystudentclub.com');
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** The program's row among the home page's Industrial banners, or null. */
export function pickBanner(rows, { app = false, enrolled = false } = {}) {
  if (!Array.isArray(rows)) return null;
  return (
    rows.find((row) => {
      if (!row || !(row.Type === 'Industrial' || row.Type === 'All')) return false;
      if (app && row.web_only === true) return false;
      if (row.visible_to_unenrolled === true && enrolled) return false;
      if (row.visible_to_unenrolled === false && !enrolled) return false;
      const link = parseUrl(row.Hyperlink);
      return Boolean(link && parseUrl(row.Image) && trimSlash(link.pathname) === PROGRAM_PATH);
    }) || null
  );
}

/** The banner element. The link is a path, so www stays on www and the app site stays in the app. */
export function bannerElement(doc, row) {
  const link = parseUrl(row.Hyperlink);
  const a = doc.createElement('a');
  a.className = 'program-banner';
  a.href = `${trimSlash(link.pathname)}/${link.search}${link.hash}`;
  const img = doc.createElement('img');
  img.src = parseUrl(row.Image).href;
  img.alt = 'MSC CA Industrial Training Program';
  img.width = 1600;
  img.height = 500;
  a.appendChild(img);
  return a;
}

async function fetchBanners(win) {
  const base = win.__MSC_SUPABASE_URL;
  const key = win.__MSC_SUPABASE_KEY;
  if (!base || !key) return [];
  const controller = new win.AbortController();
  const timer = win.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await win.fetch(`${base}/rest/v1/Banners?select=Image,Hyperlink,Type,visible_to_unenrolled,web_only&order=id.asc`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    return res.ok ? await res.json() : [];
  } finally {
    win.clearTimeout(timer);
  }
}

/** Same question the home page asks: does this signed-in student have any course? Signed out = no, and loads nothing. */
async function hasAnyCourse(win, doc) {
  const client = await win.MSCProgramEnrolled?.getClient(doc);
  if (!client) return false;
  const { data } = await client.auth.getSession();
  const user = data?.session?.user;
  if (!user) return false;
  const { data: rows, error } = await client.from('enrollment').select('course').eq('uuid', user.id).limit(1);
  return !error && Array.isArray(rows) && rows.length > 0;
}

export async function init(win = globalThis.window, doc = globalThis.document) {
  const slot = doc.querySelector('[data-msc-program-banner]');
  if (!slot) return null;
  try {
    const [rows, enrolled] = await Promise.all([fetchBanners(win), hasAnyCourse(win, doc).catch(() => false)]);
    const row = pickBanner(rows, { app: slot.getAttribute('data-msc-program-banner') === 'app', enrolled });
    if (!row) return null;
    const banner = bannerElement(doc, row);
    banner.querySelector('img').addEventListener('error', () => banner.remove());
    slot.prepend(banner);
    return banner;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') init();
