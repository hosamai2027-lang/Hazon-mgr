const postSections = Object.keys(catalog.postSections);
const staffRoles = Object.keys(catalog.staffRoles);
const postAudiences = Object.keys(catalog.postAudiences);
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'webp']);
const maxAttachmentSize = 15 * 1024 * 1024;
const postIdFormat = /^\d{13}-[a-f0-9-]{36}$/;

function publishingSections(role) {
  return role === 'admin' ? postSections : [];
}

function canReadPost(audience, role) {
  return audience !== 'staff' || Boolean(role);
}

function postForViewer(post, actor) {
  const {owner, ...visiblePost} = post;
  return {...visiblePost, canDelete: actor.isAdmin};
}

async function removePost(request, bucket) {
  const data = await request.json().catch(() => null);
  const {section, id} = data ?? {};
  if (!postSections.includes(section) || typeof id !== 'string' || !postIdFormat.test(id)) {
    return json({error: 'בקשה לא תקינה'}, 400);
  }
  const key = 'posts/' + section + '/' + id;
  const post = await read(bucket, key);
  if (!post) return json({error: 'ההודעה אינה זמינה'}, 404);
  if (!post.deletedAt) {
    post.deletedAt = new Date().toISOString();
    await bucket.put(key, JSON.stringify(post), {customMetadata: {audience: post.audience, deleted: '1'}});
  }
  return json({ok: true});
}

async function schoolPosts(request, bucket, role, actor) {
  if (role === 'teacher') return json({error: 'אין הרשאה לפעולה'}, 403);
  const url = new URL(request.url);
  if (url.pathname === '/api/posts' && request.method === 'GET') {
    const section = url.searchParams.get('section');
    const cursor = url.searchParams.get('cursor') || undefined;
    if (!postSections.includes(section) || (cursor?.length ?? 0) > 2048) {
      return json({error: 'בקשה לא תקינה'}, 400);
    }
    const page = await bucket.list({prefix: 'posts/' + section + '/', cursor, limit: 12, include: ['customMetadata']});
    const readable = page.objects.filter(item =>
      item.customMetadata?.deleted !== '1' && canReadPost(item.customMetadata?.audience, role)
    );
    const posts = await Promise.all(readable.map(item => read(bucket, item.key)));
    const visiblePosts = posts.filter(post => post && !post.deletedAt && canReadPost(post.audience, role));
    return json({posts: visiblePosts.map(post => postForViewer(post, actor)), cursor: page.truncated ? page.cursor : null});
  }

  if (url.pathname === '/api/delete-post' && request.method === 'POST') {
    return actor.isAdmin
      ? removePost(request, bucket)
      : json({error: 'אין הרשאה לפעולה'}, 403);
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
    const post = {id, section, audience, title, body, date: now.toISOString(), attachment, owner: actor.user};
    await bucket.put('posts/' + section + '/' + id, JSON.stringify(post), {customMetadata: {audience}});
    return json({ok: true, post: postForViewer(post, actor)});
  }

  if (url.pathname.startsWith('/post-file/') && request.method === 'GET') {
    const [, , section, id, extra] = url.pathname.split('/');
    if (extra !== undefined || !postSections.includes(section) || !postIdFormat.test(id)) {
      return new Response(null, {status: 404});
    }
    const post = await read(bucket, 'posts/' + section + '/' + id);
    if (!post?.attachment || post.deletedAt || !canReadPost(post.audience, role)) return new Response(null, {status: 404});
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
