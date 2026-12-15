const postPages = new Map();
const postTabs = Object.keys(catalog.postSections);
const audienceNames = catalog.postAudiences;

function publisherMenus() {
 const sectionSelect = $('post-section');
 const selectedSection = sectionSelect.value;
 sectionSelect.replaceChildren();
 for (const section of state?.publishing ?? []) {
  option(sectionSelect, section, t(catalog.postSections[section]));
 }
 if (state?.publishing?.includes(selectedSection)) sectionSelect.value = selectedSection;

 for (const [id, entries] of [['post-audience', audienceNames], ['invite-role', catalog.staffRoles]]) {
  const select = $(id);
  const selected = select.value;
  select.replaceChildren();
  for (const [value, label] of Object.entries(entries)) option(select, value, t(label));
  if (Object.hasOwn(entries, selected)) select.value = selected;
 }
}

function postCard(post) {
 const article = element('article', undefined, 'card post');
 const date = new Date(post.date);
 const format = new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'he-IL', {
  timeZone: 'Asia/Jerusalem', dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23'
 });
 const stamp = element('time', format.format(date));
 stamp.dateTime = post.date;
 const meta = element('div', undefined, 'post-meta');
 meta.append(stamp, element('span', t(audienceNames[post.audience])));
 const title = element('h3', post.title);
 title.dir = 'auto';
 article.append(meta, title);
 if (post.body) {
  const body = element('p', post.body, 'post-body');
  body.dir = 'auto';
  article.append(body);
 }
 if (post.attachment) {
  const {ext, name} = post.attachment;
  const url = '/post-file/' + post.section + '/' + post.id;
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
   const img = element('img');
   img.src = resourceUrl(url + '?view=1');
   img.alt = post.title;
   img.loading = 'lazy';
   article.append(img);
  }
  const link = element('a', t('הורדת קובץ ') + ext.toUpperCase());
  link.href = resourceUrl(url);
  link.title = name;
  article.append(link);
 }
 return article;
}

function renderNews() {
 const isFeed = postTabs.includes(tab);
 $('post-feed').hidden = !isFeed;
 $('support').hidden = tab !== 'library';
 if (!isFeed) return;
 const section = tab;
 $('post-heading').textContent = t(catalog.postSections[section]);
 const page = postPages.get(section);
 const canPublishHere = state?.publishing?.includes(section);
 const shortcut = $('post-shortcut');
 shortcut.hidden = !canPublishHere;
 shortcut.textContent = t(section === 'news' ? 'פרסום הודעה' : 'פרסום עדכון');
 shortcut.onclick = () => {
  openTab('staff');
  $('post-section').value = section;
  focusSection('post-editor');
 };
 const root = $('post-results');
 root.replaceChildren(...(page?.posts ?? []).map(postCard));
 if (!page || page.loading) root.append(element('p', t('טוען הודעות…'), 'card empty'));
 else if (!page.error && !page.posts.length) root.append(element('p', t('אין הודעות עדיין.'), 'card empty'));
 if (page?.error) root.append(element('p', t('לא הצלחנו לטעון את ההודעות.'), 'card'));
 const next = $('more-posts');
 next.hidden = !(page?.error || page?.cursor) || page.loading;
 next.textContent = t(page?.error ? 'נסו שוב' : 'עוד הודעות');
 next.onclick = () => loadPosts(section);
}

async function loadPosts(section) {
 if (!postPages.has(section)) postPages.set(section, {posts: [], cursor: null});
 const page = postPages.get(section);
 if (page.loading) return;
 page.loading = true;
 page.error = false;
 renderNews();
 try {
  do {
   const query = new URLSearchParams({section});
   if (page.cursor) query.set('cursor', page.cursor);
   const result = await request('/api/posts?' + query);
   page.posts.push(...result.posts);
   page.cursor = result.cursor;
   if (result.posts.length) break;
  } while (page.cursor);
 } catch {
  page.error = true;
 } finally {
  page.loading = false;
  renderNews();
 }
}

function openTab(next) {
 tab = next;
 lastNotice = '';
 refreshNotices();
 render();
 if (postTabs.includes(next) && !postPages.has(next)) loadPosts(next);
}

function bindNews() {
 for (const button of document.querySelectorAll('[data-post-tab]')) {
  button.onclick = () => {
   openTab(button.dataset.postTab);
   focusSection('post-heading');
  };
 }
 const editor = $('post-editor');
 editor.onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(editor);
  const file = fields.get('file');
  const section = fields.get('section');
  const button = editor.querySelector('button[type=submit]');
  button.disabled = true;
  lastPostNotice = '';
  refreshNotices();
  try {
   if (file.size > 15 * 1024 * 1024) throw Error('יש לבחור קובץ עד 15 מ״ב');
   await request('/api/publish-post', 'POST', fields);
   editor.reset();
   $('post-section').value = section;
   postPages.delete(section);
   lastPostNotice = 'ההודעה פורסמה.';
  } catch (error) {
   lastPostNotice = error.message;
  } finally {
   button.disabled = false;
   refreshNotices();
  }
 };
}
