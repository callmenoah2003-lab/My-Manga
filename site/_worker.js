const readers = (() => {
const json = (value, status = 200, headers = {}) => Response.json(value, {
  status, headers: { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', ...headers },
});
const problem = (error, status = 400) => json({error},status);
const enc = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2,'0')).join('');
const hash = async (v) => hex(await crypto.subtle.digest('SHA-256',enc.encode(v)));
async function codeHash(email, code, secret) {
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,enc.encode(email+'\n'+code)));
}
function emailOf(data) {
  const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
function sessionCookie(request, env, token, age) {
  const secure = new URL(request.url).protocol === 'https:' || env.SECURE_COOKIE === '1';
  return `manga_reader=${token}; Path=/api/reader; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
}
async function bodyOf(request) {
  const stream = request.body?.getReader();
  if (!stream) return {};
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  for (;;) {
    const {value,done} = await stream.read();
    if (done) break;
    size += value.length;
    if (size > 4096) { await stream.cancel(); return {}; }
    body += decoder.decode(value,{stream:true});
  }
  try { return JSON.parse(body + decoder.decode()) || {}; } catch { return {}; }
}
async function deliver(env, email, code) {
  if (env.sendReaderCode) return env.sendReaderCode(email,code);
  const response = await fetch('https://api.resend.com/emails',{
    method:'POST', headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({
      from:env.READER_FROM_EMAIL,
      to:[email],
      subject:'Mã đăng nhập Manga',
      text:`Mã đăng nhập của bạn là ${code}. Mã dùng một lần và hết hạn sau 10 phút.`,
    }),
  });
  if (!response.ok) throw new Error('Email provider returned ' + response.status);
}

async function readers(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) return problem('Yêu cầu không cùng địa chỉ website.',403);
  const sql = (q,...a) => env.DB.prepare(q).bind(...a);
  const now = Date.now();

  if (method === 'POST' && ['/api/reader/code','/api/reader/verify'].includes(path)) {
    if (!env.READER_AUTH_SECRET || env.READER_AUTH_SECRET.length < 24 || !env.sendReaderCode && !(env.RESEND_API_KEY && env.READER_FROM_EMAIL)) {
      return problem('Đăng nhập email chưa được bật trên môi trường này.',503);
    }
    const data = await bodyOf(request);
    const email = emailOf(data);
    if (!email) return problem('Nhập email hợp lệ.');
    if (path.endsWith('/code')) {
      const sender = request.headers.get('CF-Connecting-IP') || 'local';
      const span = 15*60*1000;
      await sql('DELETE FROM limits WHERE expires <= ?',now).run();
      for (const [name,value,max] of [['email',email,5],['ip',sender,25]]) {
        const id = `reader:${name}:${await hash(value)}:${Math.floor(now/span)}`;
        const entry = await sql('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET hits=hits+1 RETURNING hits',id,(Math.floor(now/span)+1)*span).first();
        if (entry.hits > max) return problem('Bạn đã yêu cầu nhiều mã. Vui lòng thử lại sau ít phút.',429);
      }
      const number = crypto.getRandomValues(new Uint32Array(1))[0] % 100000000;
      const code = String(number).padStart(8,'0');
      const digest = await codeHash(email,code,env.READER_AUTH_SECRET);
      await sql('DELETE FROM reader_codes WHERE expires<=?',now).run();
      await sql('INSERT INTO reader_codes VALUES(?,?,?,0) ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,attempts=0',email,digest,now+600000).run();
      try { await deliver(env,email,code); }
      catch (error) {
        await sql('DELETE FROM reader_codes WHERE email=? AND digest=?',email,digest).run();
        return problem('Chưa gửi được email. Vui lòng thử lại sau.',502);
      }
      return json({sent:true});
    }
    if (typeof data.code !== 'string' || !/^\d{8}$/.test(data.code)) return problem('Nhập đủ 8 chữ số.');
    const digest = await codeHash(email,data.code,env.READER_AUTH_SECRET);
    const used = await sql('DELETE FROM reader_codes WHERE email=? AND digest=? AND expires>? AND attempts<5 RETURNING email',email,digest,now).first();
    if (!used) {
      await sql('UPDATE reader_codes SET attempts=attempts+1 WHERE email=? AND expires>? AND attempts<5',email,now).run();
      return problem('Mã không đúng, đã hết hạn hoặc đã dùng. Bạn có thể yêu cầu mã mới.',401);
    }
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const age = 30*24*3600;
    await env.DB.batch([
      sql('INSERT OR IGNORE INTO readers(email) VALUES(?)',email),
      sql('DELETE FROM reader_sessions WHERE expires<=?',now),
      sql('INSERT INTO reader_sessions VALUES(?,?,?)',await hash(token),email,now+age*1000),
    ]);
    return json({authenticated:true},200,{'Set-Cookie':sessionCookie(request,env,token,age)});
  }

  const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)manga_reader=([a-f0-9]{64})(?:;|$)/)?.[1];
  const tokenHash = token && await hash(token);
  const user = tokenHash && await sql('SELECT readers.* FROM readers JOIN reader_sessions USING(email) WHERE token=? AND expires>?',tokenHash,now).first();
  if (!user) return problem('Bạn chưa đăng nhập.',401);

  if (method === 'POST' && path === '/api/reader/logout') {
    await sql('DELETE FROM reader_sessions WHERE token=?',tokenHash).run();
    return json({},200,{'Set-Cookie':sessionCookie(request,env,'',0)});
  }
  if (method === 'GET' && path === '/api/reader/account') {
    const following = (await sql('SELECT story FROM reader_follows WHERE email=?',user.email).all()).results.map(x=>x.story);
    const updates = (await sql(`SELECT c.id,c.story,c.number,c.title,s.title AS story_title
      FROM chapters c JOIN reader_follows f ON f.story=c.story JOIN stories s ON s.id=c.story
      WHERE f.email=? AND c.published=1 ORDER BY c.rowid DESC LIMIT 30`,user.email).all()).results;
    const upcoming = user.upcoming ? (await sql(`SELECT u.story,u.release,s.title
      FROM upcoming_releases u JOIN stories s ON s.id=u.story WHERE u.release>? ORDER BY u.release LIMIT 30`,now).all()).results : [];
    return json({ email:user.email, upcomingEnabled:Boolean(user.upcoming), following, updates, upcoming });
  }
  if (method === 'PATCH' && path === '/api/reader/account') {
    const data = await bodyOf(request);
    if (typeof data.upcoming !== 'boolean') return problem('Tùy chọn không hợp lệ.');
    await sql('UPDATE readers SET upcoming=? WHERE email=?',Number(data.upcoming),user.email).run();
    return json({upcoming:data.upcoming});
  }
  if (method === 'PUT' && path === '/api/reader/follows') {
    const data = await bodyOf(request);
    if (typeof data.story !== 'string' || data.story.length>64 || typeof data.follow !== 'boolean') return problem('Tùy chọn không hợp lệ.');
    if (!await sql('SELECT id FROM stories WHERE id=? AND EXISTS(SELECT 1 FROM chapters WHERE story=stories.id AND published=1)',data.story).first()) return problem('Không tìm thấy truyện.',404);
    if (data.follow) await sql('INSERT OR IGNORE INTO reader_follows VALUES(?,?)',user.email,data.story).run();
    else await sql('DELETE FROM reader_follows WHERE email=? AND story=?',user.email,data.story).run();
    return json({follow:data.follow});
  }
  return problem('Không tìm thấy.',404);
}

return readers;
})();
const encoder = new TextEncoder();
const sessionTTL = 8 * 60 * 60;
const json = (payload, status = 200, headers = {}) => Response.json(payload, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
});
const fail = (message, status = 400) => json({ error: message }, status);
const clean = (v, size) => typeof v === 'string' && v.trim().length <= size ? v.trim() : '';
const idPattern = /^[a-z0-9-]{1,64}$/;
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const sha = async (v) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(v)));
function same(a, b) {
  if (a.length !== b.length) return false;
  let delta = 0;
  for (let i = 0; i < a.length; i++) delta |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return delta === 0;
}
async function signature(message, secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}
async function authorized(request, env) {
  const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)manga_admin=([^;]+)/)?.[1] || '';
  const [expiry, nonce, sig] = token.split('.');
  return Boolean(env.ADMIN_PASSWORD?.length >= 12 && nonce && sig && /^\d+$/.test(expiry)
    && Number(expiry) > Date.now() / 1000 && same(sig, await signature(`${expiry}.${nonce}`, env.ADMIN_PASSWORD)));
}
function cookie(request, env, value, age) {
  const secure = new URL(request.url).protocol === 'https:' || env.SECURE_COOKIE === '1';
  return `manga_admin=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
}
async function limited(env, request, type, max, span) {
  const now = Date.now();
  const key = await sha(`${type}:${request.headers.get('CF-Connecting-IP') || 'local-preview'}`);
  await env.DB.prepare('DELETE FROM limits WHERE expires <= ?').bind(now).run();
  const row = await env.DB.prepare(`INSERT INTO limits VALUES (?,1,?) ON CONFLICT(id)
    DO UPDATE SET hits=hits+1, expires=excluded.expires RETURNING hits`).bind(key, now + span).first();
  return row.hits > max;
}
function detectedType(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes[0] === 137 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png';
  if (ascii(0,4) === 'RIFF' && ascii(8,12) === 'WEBP') return 'image/webp';
}
class TooLarge extends Error {}
async function boundedBody(request, max) {
  if (Number(request.headers.get('Content-Length')) > max) throw new TooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
  return bytes;
}
async function readJson(request) {
  return JSON.parse(new TextDecoder().decode(await boundedBody(request,16_384)));
}

async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD' && request.headers.get('Origin') !== url.origin) return fail('Yêu cầu không cùng địa chỉ website.', 403);
  const query = (sql, ...args) => env.DB.prepare(sql).bind(...args);
  const rows = async (sql, ...args) => (await query(sql, ...args).all()).results;

  try {
    if (path.startsWith('/api/reader/')) return await readers(request,env);
    if (method === 'PUT' && path === '/api/admin/upcoming') {
      if (!await authorized(request,env)) return fail('Cần đăng nhập quản trị.',401);
      const data = await readJson(request);
      if (!await query('SELECT id FROM stories WHERE id=?',clean(data.story,64)).first()) return fail('Không tìm thấy truyện.',404);
      if (data.release === null) await query('DELETE FROM upcoming_releases WHERE story=?',data.story).run();
      else {
        if (!Number.isSafeInteger(data.release) || data.release<=Date.now()) return fail('Chọn một thời điểm trong tương lai.');
        await query('INSERT INTO upcoming_releases VALUES (?,?) ON CONFLICT(story) DO UPDATE SET release=excluded.release',data.story,data.release).run();
      }
      return json({ saved:true });
    }
    if (method === 'GET' && path === '/api/catalog') {
      const stories = await rows('SELECT * FROM stories WHERE EXISTS (SELECT 1 FROM chapters WHERE story=stories.id AND published=1)');
      const chapters = await rows('SELECT id, story, number, title, pages FROM chapters WHERE published=1 ORDER BY number');
      return json({ stories, chapters });
    }
    const media = /^\/api\/page\/([a-z0-9-]+)\/(\d+)$/.exec(path);
    if (method === 'GET' && media) {
      const row = await query('SELECT path FROM images JOIN chapters ON chapter=chapters.id WHERE chapter=? AND page=? AND published=1', media[1], Number(media[2])).first();
      if (!row) return fail('Trang chưa được đăng.',404);
      const file = await env.MEDIA.get(row.path);
      if (!file) return fail('Không tìm thấy ảnh.',404);
      return new Response(file.body, { headers: {'Content-Type': file.httpMetadata.contentType, 'X-Content-Type-Options':'nosniff', 'Cache-Control':'public, max-age=3600'} });
    }

    if (path === '/api/comments') {
      if (method === 'GET') return json(await rows("SELECT id, author, body, created FROM comments WHERE story=? AND status='approved' ORDER BY created DESC LIMIT 100", url.searchParams.get('story')));
      if (method === 'POST') {
        if (await limited(env, request, 'comment', 8, 10*60*1000)) return fail('Bạn gửi hơi nhiều bình luận. Vui lòng thử lại sau.',429);
        const data = await readJson(request);
        const author = clean(data.author, 60);
        const body = clean(data.body, 1000);
        if (!author || !body) return fail('Cần tên và nội dung bình luận.');
        const story = await query('SELECT story FROM chapters WHERE story=? AND published=1 LIMIT 1', clean(data.story,64)).first();
        if (!story) return fail('Không tìm thấy truyện.',404);
        await query('INSERT INTO comments (id,story,author,body,created) VALUES (?,?,?,?,?)', crypto.randomUUID(),story.story,author,body,Date.now()).run();
        return json({ status:'pending' },201);
      }
    }

    if (method === 'POST' && path === '/api/admin/login') {
      if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return fail('Chưa cấu hình mật khẩu quản trị.',503);
      if (await limited(env, request, 'admin', 8, 15*60*1000)) return fail('Quá nhiều lần thử. Vui lòng thử lại sau.',429);
      const { password } = await readJson(request);
      if (typeof password !== 'string' || !same(await sha(password), await sha(env.ADMIN_PASSWORD))) return fail('Sai mật khẩu.',401);
      const message = `${Math.floor(Date.now()/1000)+sessionTTL}.${crypto.randomUUID()}`;
      return json({ authenticated:true },200,{'Set-Cookie':cookie(request,env,`${message}.${await signature(message,env.ADMIN_PASSWORD)}`,sessionTTL)});
    }
    if (!path.startsWith('/api/admin/')) return fail('Không tìm thấy.',404);
    if (!await authorized(request, env)) return fail('Cần đăng nhập quản trị.',401);
    if (method === 'GET' && path === '/api/admin/session') return json({ authenticated:true });
    if (method === 'POST' && path === '/api/admin/logout') return json({},200,{'Set-Cookie':cookie(request,env,'',0)});
    if (method === 'GET' && path === '/api/admin/catalog') {
      return json({
        stories: await rows('SELECT * FROM stories ORDER BY title'),
        chapters: await rows(`SELECT chapters.*, (SELECT COUNT(*) FROM images WHERE chapter=chapters.id) AS uploaded FROM chapters ORDER BY published,story,number`),
      });
    }
    if (method === 'POST' && path === '/api/admin/chapters') {
      const data = await readJson(request);
      const title = clean(data.title,120);
      const number = Number(data.number);
      const pages = Number(data.pages);
      if (!title || !Number.isInteger(number) || number < 1 || number > 9999 || !Number.isInteger(pages) || pages < 1 || pages > 250) return fail('Kiểm tra tên tập, số tập và số trang.');
      let story = clean(data.story,64);
      const statements = [];
      if (!story) {
        const storyTitle = clean(data.storyTitle,120);
        if (!storyTitle) return fail('Cần tên truyện mới.');
        story = crypto.randomUUID();
        statements.push(query('INSERT INTO stories VALUES (?,?,?)',story,storyTitle,clean(data.summary,700)));
      } else if (!idPattern.test(story) || !await query('SELECT id FROM stories WHERE id=?',story).first()) {
        return fail('Không tìm thấy truyện.',404);
      }
      if (await query('SELECT id FROM chapters WHERE story=? AND number=?',story,number).first()) return fail('Số tập này đã có trong truyện.',409);
      const id = crypto.randomUUID();
      statements.push(query('INSERT INTO chapters VALUES (?,?,?,?,?,0)',id,story,number,title,pages));
      await env.DB.batch(statements);
      return json({ id },201);
    }
    const upload = /^\/api\/admin\/chapters\/([a-z0-9-]+)\/pages\/(\d+)$/.exec(path);
    if (method === 'PUT' && upload) {
      const row = await query('SELECT pages FROM chapters WHERE id=? AND published=0',upload[1]).first();
      const n = Number(upload[2]);
      if (!row || n < 1 || n > row.pages) return fail('Trang không thuộc bản nháp.',404);
      const bytes = await boundedBody(request,8_388_608);
      const type = detectedType(bytes);
      if (!type) return fail('Chỉ nhận ảnh JPG, PNG hoặc WebP.');
      const name = `${upload[1]}/${n}/${crypto.randomUUID()}`;
      await env.MEDIA.put(name, bytes, { httpMetadata: { contentType:type } });
      const saved = await query('INSERT INTO images SELECT ?,?,? FROM chapters WHERE id=? AND published=0 ON CONFLICT(chapter,page) DO UPDATE SET path=excluded.path',upload[1],n,name,upload[1]).run();
      if (!saved.meta.changes) {
        await env.MEDIA.delete(name);
        return fail('Tập đã được đăng.',409);
      }
      return json({ page:n });
    }
    const publish = /^\/api\/admin\/chapters\/([a-z0-9-]+)\/publish$/.exec(path);
    if (method === 'POST' && publish) {
      const result = await query('UPDATE chapters SET published=1 WHERE id=? AND published=0 AND pages=(SELECT COUNT(*) FROM images WHERE chapter=chapters.id)',publish[1]).run();
      if (!result.meta.changes) return fail('Hãy tải đủ trang trước khi đăng.',409);
      return json({ published:true });
    }

    if (method === 'GET' && path === '/api/admin/comments') {
      const status = url.searchParams.get('status') || 'pending';
      if (!['pending','approved','rejected'].includes(status)) return fail('Trạng thái không hợp lệ.');
      return json(await rows('SELECT comments.*, stories.title FROM comments JOIN stories ON stories.id=story WHERE status=? ORDER BY created LIMIT 100',status));
    }
    const moderation = /^\/api\/admin\/comments\/([a-z0-9-]+)$/.exec(path);
    if (method === 'PATCH' && moderation) {
      const { status } = await readJson(request);
      if (!['approved','rejected','pending'].includes(status)) return fail('Trạng thái không hợp lệ.');
      const changed = await query('UPDATE comments SET status=? WHERE id=?',status,moderation[1]).run();
      return changed.meta.changes ? json({ status }) : fail('Không tìm thấy bình luận.',404);
    }
    return fail('Không tìm thấy.',404);
  } catch (error) {
    if (error instanceof TooLarge) return fail(method === 'PUT' ? 'Mỗi ảnh tối đa 8 MB.' : 'Dữ liệu gửi lên quá dài.',413);
    if (error instanceof SyntaxError || error instanceof TypeError && request.headers.get('Content-Type')?.includes('json')) return fail('Dữ liệu gửi lên không hợp lệ.');
    console.error(error.message);
    return fail('Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.',500);
  }
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    return pathname.startsWith('/api/') ? api(request, env) : env.ASSETS.fetch(request);
  },
};
