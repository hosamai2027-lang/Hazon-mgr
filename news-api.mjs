const postSections = Object.keys(catalog.postSections);
const staffRoles = Object.keys(catalog.staffRoles);
const postAudiences = Object.keys(catalog.postAudiences);
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'webp']);
const maxAttachmentSize = 15 * 1024 * 1024;

function publishingSections(role) {
  if (role === 'admin') return postSections;
  return {teacher: ['news'], social: ['social'], counseling: ['counseling']}[role] ?? [];
}

function canReadPost(audience, role) {
  return audience !== 'staff' || Boolean(role);
}

async function schoolPosts(request, bucket, role) {
  const url = new URL(request.url);
  if (url.pathname === '/api/posts' && request.method === 'GET') {
    const section = url.searchParams.get('section');
    const cursor = url.searchParams.get('cursor') || undefined;
    if (!postSections.includes(section) || (cursor?.length ?? 0) > 2048) {
      return json({error: 'בקשה לא תקינה'}, 400);
    }
    const page = await bucket.list({prefix: 'posts/' + section + '/', cursor, limit: 12, include: ['customMetadata']});
    const readable = page.objects.filter(item => canReadPost(item.customMetadata?.audience, role));
    const posts = await Promise.all(readable.map(item => read(bucket, item.key)));
    return json({posts: posts.filter(post => post && canReadPost(post.audience, role)), cursor: page.truncated ? page.cursor : null});
  }

  if (url.pathname === '/api/publish-post' && request.method === 'POST') {
    const sections = publishingSections(role);
    if (!sections.length) return json({error: 'אין הרשאה לפעולה'}, 403);
    if (Number(request.headers.get('Content-Length')) > 17 * 1024 * 1024) {
      return json({error: 'הקובץ גדול מדי'}, 413);
    }
    const data = await request.formData();
    const section = data.get('section');
    const audience = data.get('audience');
    if (!sections.includes(section)) return json({error: 'אין הרשאה לפעולה'}, 403);
    const title = String(data.get('title') ?? '').trim();
    const body = String(data.get('body') ?? '').trim();
    const file = data.get('file');
    const hasFile = file && typeof file !== 'string' && file.size > 0;
    if (!postAudiences.includes(audience) || !title || title.length > 100 || body.length > 3000 || !(body || hasFile)) {
      return json({error: 'יש להזין כותרת ולהוסיף הודעה או קובץ'}, 400);
    }
    const now = new Date();
    const id = String(9999999999999 - now.getTime()).padStart(13, '0') + '-' + crypto.randomUUID();
    let attachment = null;
    if (hasFile) {
      if (file.size > maxAttachmentSize) return json({error: 'הקובץ גדול מדי'}, 413);
      const ext = file.name.split('.').pop().toLowerCase();
      if (!Object.hasOwn(types, ext)) return json({error: 'סוג קובץ לא נתמך'}, 400);
      attachment = {name: file.name.slice(-100), ext};
      await bucket.put('post-files/' + section + '/' + id, file.stream());
    }
    const post = {id, section, audience, title, body, date: now.toISOString(), attachment};
    await bucket.put('posts/' + section + '/' + id, JSON.stringify(post), {customMetadata: {audience}});
    return json({ok: true});
  }

  if (url.pathname.startsWith('/post-file/') && request.method === 'GET') {
    const [, , section, id, extra] = url.pathname.split('/');
    if (extra !== undefined || !postSections.includes(section) || !/^\d{13}-[a-f0-9-]{36}$/.test(id)) {
      return new Response(null, {status: 404});
    }
    const post = await read(bucket, 'posts/' + section + '/' + id);
    if (!post?.attachment || !canReadPost(post.audience, role)) return new Response(null, {status: 404});
    const object = await bucket.get('post-files/' + section + '/' + id);
    if (!object) return new Response(null, {status: 404});
    const {ext, name} = post.attachment;
    const inline = imageExtensions.has(ext) && url.searchParams.has('view');
    return new Response(object.body, {headers: {
      'Content-Type': types[ext],
      'Content-Disposition': (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(name),
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store'
    }});
  }

  return json({error: 'בקשה לא תקינה'}, 405);
}
