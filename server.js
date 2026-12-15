const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_COOKIE = 'niagix_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const DEFAULT_CATALOG = [
  // Playbook
  {
    id: 'pb-antigravity',
    category: 'playbook',
    title: 'Antigravity Playbook',
    url: 'https://g2pmtgedola.github.io/antigravity-playbook/',
    description: 'Panduan lengkap dan strategi penggunaan Antigravity.'
  },
  {
    id: 'pb-appsheet',
    category: 'playbook',
    title: 'Kelas AppSheet',
    url: 'https://niagixecommerce-dotcom.github.io/kelas-appsheet/',
    description: 'Modul pembelajaran membina aplikasi tanpa kod menggunakan AppSheet.'
  },
  {
    id: 'pb-powerbi',
    category: 'playbook',
    title: 'Playbook Microsoft Power BI',
    url: 'https://niagixecommerce-dotcom.github.io/playbook-microsoft-powerbi/',
    description: 'Panduan visualisasi data dan papan pemuka interaktif Power BI.'
  },
  {
    id: 'pb-gworkspace',
    category: 'playbook',
    title: 'Google Workspace',
    url: 'https://niagixecommerce-dotcom.github.io/google-workspace/',
    description: 'Playbook produktiviti dan automasi ekosistem Google Workspace.'
  },
  {
    id: 'pb-gemini',
    category: 'playbook',
    title: 'Gemini Notebook',
    url: 'https://niagixecommerce-dotcom.github.io/gemini-notebook/',
    description: 'Panduan praktikal menggunakan Gemini & NotebookLM.'
  },
  // Sistem
  {
    id: 'sys-surau',
    category: 'sistem',
    title: 'Sistem Kewangan Surau & Masjid',
    url: 'https://niagixecommerce-dotcom.github.io/sistem-kewangan-surau-dan-masjid/',
    description: 'Sistem pengurusan rekod kewangan, kutipan dan perbelanjaan surau/masjid.'
  },
  {
    id: 'sys-niagix-dok',
    category: 'sistem',
    title: 'NIAGIX Dokumen Kewangan',
    url: 'https://niagixecommerce-dotcom.github.io/NIAGIX-Dokumen-kewangan/',
    description: 'Sistem penjanaan invois, sebut harga dan dokumen kewangan perniagaan.'
  },
  {
    id: 'sys-niagix',
    category: 'sistem',
    title: 'NIAGIX',
    url: 'https://niagixecommerce-dotcom.github.io/NIAGIX/',
    description: 'Platform utama ekosistem sistem perniagaan NIAGIX.'
  },
  // Nota
  {
    id: 'nota-masteracademiq',
    category: 'nota',
    title: 'MasterAcademiq.ai',
    url: 'https://g2pmtgedola.github.io/masteracademiq.ai/',
    description: 'Koleksi nota dan rujukan MasterAcademiq.ai.'
  },
  {
    id: 'nota-rajatiktok',
    category: 'nota',
    title: 'Raja TikTok',
    url: 'https://g2pmtgedola.github.io/raja-tiktok/',
    description: 'Nota strategi kandungan, pemasaran dan jualan TikTok.'
  },
  {
    id: 'nota-masterazrul',
    category: 'nota',
    title: 'Koleksi Nota MasterAzrul',
    url: 'https://g2pmtgedola.github.io/koleksi-nota-masterazrul/',
    description: 'Himpunan nota eksklusif dan rujukan MasterAzrul.'
  }
];

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const adminCreds = hashPassword('Admin123!');
    const initialDb = {
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      users: [
        {
          id: 'admin-1',
          role: 'admin',
          name: 'Pentadbir Utama',
          email: 'admin@niagix.com',
          passwordSalt: adminCreds.salt,
          passwordHash: adminCreds.hash,
          active: true,
          accessIds: [],
          note: 'Akaun pentadbir lalai',
          createdAt: new Date().toISOString()
        }
      ],
      catalog: DEFAULT_CATALOG
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(initialDb, null, 2), 'utf8');
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

function writeDb(db) {
  ensureDb();
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function signToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function getAuthUser(req, db) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const payload = verifyToken(token, db.sessionSecret);
  if (!payload) return null;
  const user = db.users.find((u) => u.id === payload.userId);
  if (!user || !user.active) return null;
  return user;
}

function sanitizeUser(user) {
  return {
    id: user.id,
    role: user.role,
    name: user.name || '',
    email: user.email,
    active: user.active,
    accessIds: Array.isArray(user.accessIds) ? user.accessIds : [],
    note: user.note || '',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt || null
  };
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, filePath);
  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(fullPath).pipe(res);
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const method = req.method;

  if (!pathname.startsWith('/api/')) {
    return serveStatic(req, res, pathname);
  }

  try {
    const db = readDb();

    // POST /api/auth/login
    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!email || !password) {
        return sendJson(res, 400, { error: 'Sila masukkan emel dan kata laluan.' });
      }
      const user = db.users.find((u) => u.email.toLowerCase() === email);
      if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Emel atau kata laluan tidak sah.' });
      }
      if (!user.active) {
        return sendJson(res, 403, { error: 'Akaun anda telah digantung. Sila hubungi pentadbir.' });
      }
      const token = signToken({ userId: user.id, exp: Date.now() + SESSION_TTL_MS }, db.sessionSecret);
      const cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
      return sendJson(res, 200, { user: sanitizeUser(user) }, { 'Set-Cookie': cookie });
    }

    // POST /api/auth/logout
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookie = `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookie });
    }

    const authUser = getAuthUser(req, db);
    if (!authUser) {
      return sendJson(res, 401, { error: 'Sesi tamat atau tidak log masuk.' });
    }

    // GET /api/auth/me
    if (pathname === '/api/auth/me' && method === 'GET') {
      return sendJson(res, 200, { user: sanitizeUser(authUser) });
    }

    // POST /api/auth/change-password
    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const body = await readBody(req);
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');
      if (!verifyPassword(currentPassword, authUser.passwordSalt, authUser.passwordHash)) {
        return sendJson(res, 400, { error: 'Kata laluan semasa tidak tepat.' });
      }
      if (newPassword.length < 6) {
        return sendJson(res, 400, { error: 'Kata laluan baharu mestilah sekurang-kurangnya 6 aksara.' });
      }
      const creds = hashPassword(newPassword);
      authUser.passwordSalt = creds.salt;
      authUser.passwordHash = creds.hash;
      authUser.updatedAt = new Date().toISOString();
      writeDb(db);
      return sendJson(res, 200, { ok: true, message: 'Kata laluan berjaya dikemas kini.' });
    }

    // GET /api/catalog
    if (pathname === '/api/catalog' && method === 'GET') {
      if (authUser.role === 'admin') {
        return sendJson(res, 200, { items: db.catalog });
      }
      const allowedSet = new Set(authUser.accessIds || []);
      const grantedItems = db.catalog.filter((item) => allowedSet.has(item.id));
      return sendJson(res, 200, { items: grantedItems });
    }

    // Admin-only routes below
    if (authUser.role !== 'admin') {
      return sendJson(res, 403, { error: 'Akses terhad kepada pentadbir sahaja.' });
    }

    // POST /api/catalog
    if (pathname === '/api/catalog' && method === 'POST') {
      const body = await readBody(req);
      const title = String(body.title || '').trim();
      const category = String(body.category || '').trim().toLowerCase();
      const url = String(body.url || '').trim();
      const description = String(body.description || '').trim();
      if (!title || !['playbook', 'sistem', 'nota'].includes(category) || !isValidUrl(url)) {
        return sendJson(res, 400, { error: 'Maklumat item katalog tidak lengkap atau URL tidak sah.' });
      }
      const item = {
        id: `${category}-${crypto.randomBytes(4).toString('hex')}`,
        category,
        title,
        url,
        description
      };
      db.catalog.push(item);
      writeDb(db);
      return sendJson(res, 201, { item });
    }

    // PUT /api/catalog/:id
    const catalogMatch = pathname.match(/^\/api\/catalog\/([^/]+)$/);
    if (catalogMatch && method === 'PUT') {
      const id = decodeURIComponent(catalogMatch[1]);
      const item = db.catalog.find((c) => c.id === id);
      if (!item) return sendJson(res, 404, { error: 'Item tidak ditemui.' });
      const body = await readBody(req);
      if (body.title !== undefined) item.title = String(body.title).trim();
      if (body.category !== undefined && ['playbook', 'sistem', 'nota'].includes(String(body.category).toLowerCase())) {
        item.category = String(body.category).toLowerCase();
      }
      if (body.url !== undefined) {
        const u = String(body.url).trim();
        if (!isValidUrl(u)) return sendJson(res, 400, { error: 'URL tidak sah.' });
        item.url = u;
      }
      if (body.description !== undefined) item.description = String(body.description).trim();
      writeDb(db);
      return sendJson(res, 200, { item });
    }

    // DELETE /api/catalog/:id
    if (catalogMatch && method === 'DELETE') {
      const id = decodeURIComponent(catalogMatch[1]);
      const before = db.catalog.length;
      db.catalog = db.catalog.filter((c) => c.id !== id);
      if (db.catalog.length === before) return sendJson(res, 404, { error: 'Item tidak ditemui.' });
      for (const u of db.users) {
        if (Array.isArray(u.accessIds)) {
          u.accessIds = u.accessIds.filter((aid) => aid !== id);
        }
      }
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // GET /api/buyers
    if (pathname === '/api/buyers' && method === 'GET') {
      const buyers = db.users
        .filter((u) => u.role === 'buyer')
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .map(sanitizeUser);
      return sendJson(res, 200, { buyers });
    }

    // POST /api/buyers
    if (pathname === '/api/buyers' && method === 'POST') {
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      const password = String(body.password || '');
      const note = String(body.note || '').trim();
      const active = body.active !== false;
      const validCatalogIds = new Set(db.catalog.map((c) => c.id));
      const accessIds = Array.isArray(body.accessIds)
        ? [...new Set(body.accessIds.filter((id) => validCatalogIds.has(id)))]
        : [];

      if (!isValidEmail(email)) {
        return sendJson(res, 400, { error: 'Format emel pembeli tidak sah.' });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { error: 'Kata laluan mestilah sekurang-kurangnya 6 aksara.' });
      }
      if (db.users.some((u) => u.email.toLowerCase() === email)) {
        return sendJson(res, 409, { error: 'Emel ini sudah didaftarkan.' });
      }

      const creds = hashPassword(password);
      const buyer = {
        id: `buyer-${crypto.randomBytes(6).toString('hex')}`,
        role: 'buyer',
        name,
        email,
        passwordSalt: creds.salt,
        passwordHash: creds.hash,
        active,
        accessIds,
        note,
        createdAt: new Date().toISOString()
      };
      db.users.push(buyer);
      writeDb(db);
      return sendJson(res, 201, { buyer: sanitizeUser(buyer) });
    }

    // GET /api/buyers/:id/granted-links
    const buyerLinksMatch = pathname.match(/^\/api\/buyers\/([^/]+)\/granted-links$/);
    if (buyerLinksMatch && method === 'GET') {
      const id = decodeURIComponent(buyerLinksMatch[1]);
      const buyer = db.users.find((u) => u.id === id && u.role === 'buyer');
      if (!buyer) return sendJson(res, 404, { error: 'Pembeli tidak ditemui.' });
      const allowedSet = new Set(buyer.accessIds || []);
      const grantedItems = db.catalog.filter((c) => allowedSet.has(c.id));
      return sendJson(res, 200, {
        buyer: sanitizeUser(buyer),
        items: grantedItems
      });
    }

    // PUT /api/buyers/:id
    const buyerMatch = pathname.match(/^\/api\/buyers\/([^/]+)$/);
    if (buyerMatch && method === 'PUT') {
      const id = decodeURIComponent(buyerMatch[1]);
      const buyer = db.users.find((u) => u.id === id && u.role === 'buyer');
      if (!buyer) return sendJson(res, 404, { error: 'Pembeli tidak ditemui.' });

      const body = await readBody(req);
      if (body.email !== undefined) {
        const email = String(body.email).trim().toLowerCase();
        if (!isValidEmail(email)) return sendJson(res, 400, { error: 'Format emel tidak sah.' });
        if (db.users.some((u) => u.id !== id && u.email.toLowerCase() === email)) {
          return sendJson(res, 409, { error: 'Emel ini sudah digunakan oleh akaun lain.' });
        }
        buyer.email = email;
      }
      if (body.name !== undefined) buyer.name = String(body.name).trim();
      if (body.note !== undefined) buyer.note = String(body.note).trim();
      if (body.active !== undefined) buyer.active = Boolean(body.active);
      if (body.password !== undefined && String(body.password).length > 0) {
        const pw = String(body.password);
        if (pw.length < 6) {
          return sendJson(res, 400, { error: 'Kata laluan mestilah sekurang-kurangnya 6 aksara.' });
        }
        const creds = hashPassword(pw);
        buyer.passwordSalt = creds.salt;
        buyer.passwordHash = creds.hash;
      }
      if (Array.isArray(body.accessIds)) {
        const validCatalogIds = new Set(db.catalog.map((c) => c.id));
        buyer.accessIds = [...new Set(body.accessIds.filter((aid) => validCatalogIds.has(aid)))];
      }
      buyer.updatedAt = new Date().toISOString();
      writeDb(db);
      return sendJson(res, 200, { buyer: sanitizeUser(buyer) });
    }

    // DELETE /api/buyers/:id
    if (buyerMatch && method === 'DELETE') {
      const id = decodeURIComponent(buyerMatch[1]);
      const before = db.users.length;
      db.users = db.users.filter((u) => !(u.id === id && u.role === 'buyer'));
      if (db.users.length === before) return sendJson(res, 404, { error: 'Pembeli tidak ditemui.' });
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Endpoint tidak ditemui.' });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Ralat pelayan dalaman.' });
  }
});

ensureDb();
server.listen(PORT, () => {
  console.log(`Platform Penawaran Sistem & Playbook berjalan di http://localhost:${PORT}`);
});
