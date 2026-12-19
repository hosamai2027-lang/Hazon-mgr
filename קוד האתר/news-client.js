const postPages = new Map();
const postTabs = Object.keys(catalog.postSections);
const audienceNames = catalog.postAudiences;
const reducedNewsMotion = matchMedia('(prefers-reduced-motion: reduce)');
let tickerPosts = [];
let tickerStatus = 'טוען הודעות…';
let tickerPaused = false;
let tickerRequest = 0;
let postDeleteNotice = '';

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
 updatePostAudience();
}

function updatePostAudience() {
 const audience = $('post-audience');
 const allNews = $('post-section').value === 'news';
 if (allNews) audience.value = 'all';
 audience.disabled = allNews;
}

function postTime(date) {
 const format = new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'he-IL', {
  timeZone: catalog.location.timeZone, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23'
 });
 const stamp = element('time', format.format(new Date(date)));
 stamp.dateTime = date;
 return stamp;
}

function updateTickerMotion() {
 const canMove = tickerPosts.length > 0 && !reducedNewsMotion.matches;
 $('news-ticker').classList.toggle('is-moving', canMove && !tickerPaused);
 const control = $('news-ticker-motion');
 control.hidden = !canMove;
 control.textContent = t(tickerPaused ? 'הפעלה' : 'עצירה');
 control.setAttribute('aria-label', t(tickerPaused ? 'הפעלת תנועת פס החדשות' : 'עצירת תנועת פס החדשות'));
}

function renderNewsTicker() {
 $('news-ticker-headlines').replaceChildren(...tickerPosts.map(post => tickerItem(post)));
 $('news-ticker-copy').replaceChildren(...tickerPosts.map(post => tickerItem(post, true)));
 $('news-ticker-track').hidden = !tickerPosts.length;
 const status = $('news-ticker-state');
 status.hidden = tickerPosts.length > 0;
 status.textContent = t(tickerStatus);
 updateTickerMotion();
}

function tickerItem(post, duplicate = false) {
 const item = element('li', undefined, 'news-ticker-item');
 const title = element(duplicate ? 'span' : 'button', undefined, 'news-ticker-open');
 if (!duplicate) title.type = 'button';
 title.append(element('bdi', post.title));
 item.append(title);
 const body = post.body?.replace(/\s+/gu, ' ').trim();
 if (body) item.append(element('bdi', body, 'news-ticker-message'));
 item.append(postTime(post.date));
 item.onclick = () => showPost(post);
 return item;
}

async function loadNewsTicker() {
 const requestId = ++tickerRequest;
 try {
  let cursor = null;
  const headlines = [];
  do {
   const query = new URLSearchParams({section: 'news', viewAs: 'student'});
   if (cursor) query.set('cursor', cursor);
   const result = await request('/api/posts?' + query);
   headlines.push(...result.posts.filter(post => post.audience === 'all' || post.audience === 'students'));
   cursor = result.cursor;
   if (requestId !== tickerRequest) return;
  } while (cursor);
  if (requestId !== tickerRequest) return;
  tickerPosts = headlines;
  tickerStatus = 'אין הודעות עדיין.';
 } catch {
  if (requestId !== tickerRequest) return;
  tickerStatus = 'לא הצלחנו לטעון את ההודעות.';
 }
 renderNewsTicker();
}

function appendPostBody(body, content) {
 const urlPattern = /(?<![\p{L}\p{N}@.])(?:https?:\/\/|www\.)[^\s<>"\p{Cc}\p{Cf}]+/giu;
 const opening = {')': '(', ']': '[', '}': '{'};
 let offset = 0;
 for (const match of content.matchAll(urlPattern)) {
  let label = match[0].replace(/[.,!?;:…،؛؟'״׳]+$/u, '');
  let close = label.at(-1);
  while (Object.hasOwn(opening, close) &&
         label.split(close).length > label.split(opening[close]).length) {
   label = label.slice(0, -1);
   close = label.at(-1);
  }
  const candidate = /^www\./i.test(label) ? 'https://' + label : label;
  let url;
  try {
   url = new URL(candidate);
  } catch {
   continue;
  }
  if (!/^https?:$/i.test(url.protocol) || url.username || url.password) continue;
  const link = element('a', label, 'post-link');
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.dir = 'ltr';
  body.append(content.slice(offset, match.index), link);
  offset = match.index + label.length;
 }
 body.append(content.slice(offset));
}

function postDeleteAction(post) {
 const actions = element('div', undefined, 'line post-actions');
 const button = element('button', t('מחיקת הודעה'), 'post-delete');
 const notice = element('p', undefined, 'status post-delete-error');
 notice.setAttribute('role', 'status');
 button.type = 'button';
 button.setAttribute('aria-label', t('מחיקת הודעה') + ' — ' + post.title);
 button.onclick = async () => {
  if (!confirm(t('למחוק את ההודעה?'))) return;
  button.disabled = true;
  notice.textContent = '';
  try {
   await request('/api/delete-post', 'POST', JSON.stringify({section: post.section, id: post.id}));
   const reader = $('post-reader');
   if (reader.open && reader.contains(actions)) reader.close();
   const published = $('view-published-post');
   if (published.dataset.postId === post.id) {
    published.hidden = true;
    delete published.dataset.postId;
    lastPostNotice = 'ההודעה נמחקה.';
    refreshNotices();
   }
   postPages.delete(post.section);
   if (post.section === 'news') {
    tickerPosts = tickerPosts.filter(item => item.id !== post.id);
    renderNewsTicker();
    loadNewsTicker();
   }
   if (tab === post.section) {
    postDeleteNotice = 'ההודעה נמחקה.';
    loadPosts(post.section);
    focusSection('post-heading');
   }
  } catch (error) {
   notice.textContent = t(error.message);
  } finally {
   button.disabled = false;
  }
 };
 actions.append(button, notice);
 return actions;
}

function postCard(post) {
 const article = element('article', undefined, 'card post');
 const meta = element('div', undefined, 'post-meta');
 meta.append(postTime(post.date), element('span', t(audienceNames[post.audience])));
 const title = element('h3', post.title);
 title.dir = 'auto';
 article.append(meta, title);
 if (post.body) {
  const body = element('p', undefined, 'post-body');
  body.dir = 'auto';
  appendPostBody(body, post.body);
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
 if (post.canDelete) article.append(postDeleteAction(post));
 return article;
}

function showPost(post) {
 const reader = $('post-reader');
 $('post-reader-content').replaceChildren(postCard(post));
 reader.setAttribute('aria-label', post.title);
 reader.showModal();
}

function renderNews() {
 if (state && !tickerRequest && !$('public-portal').hidden) loadNewsTicker();
 const ownPostSection = ['social', 'counseling'].includes(state?.role) ? state.role : null;
 for (const button of document.querySelectorAll('[data-post-tab]')) {
  button.hidden = Boolean(ownPostSection && button.dataset.postTab !== ownPostSection);
 }
 if (ownPostSection && postTabs.includes(tab) && tab !== ownPostSection) {
  tab = 'staff';
  render();
  return;
 }
 const isFeed = postTabs.includes(tab);
 $('post-feed').hidden = !isFeed;
 $('support').hidden = tab !== 'library';
 if (!isFeed) return;
 const section = tab;
 $('contact-open').hidden=section!=='social';
 $('post-heading').textContent = t(catalog.postSections[section]);
 $('post-delete-notice').textContent = t(postDeleteNotice);
 const page = postPages.get(section);
 const canPublishHere = state?.publishing?.includes(section);
 const shortcut = $('post-shortcut');
 shortcut.hidden = !canPublishHere;
 shortcut.textContent = t(section === 'news' ? 'פרסום הודעה' : 'פרסום עדכון');
 shortcut.onclick = () => {
  openTab('staff');
  $('post-section').value = section;
  updatePostAudience();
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
 if (state?.teacherOnly) return;
 if (['social', 'counseling'].includes(state?.role) && postTabs.includes(next) && next !== state.role) return;
 tab = next;
 lastNotice = '';
 postDeleteNotice = '';
 refreshNotices();
 render();
 if (postTabs.includes(next) && !postPages.has(next)) loadPosts(next);
}

function bindNews() {
 const dialog=$('contact-dialog'), form=$('contact-form'), status=$('contact-status');
 $('contact-open').onclick=async()=>{
  status.textContent='';
  form.hidden=true;
  dialog.showModal();
  try {
   const {available,compose}=await request('/api/social-contact');
   form.dataset.compose=compose||'';
   $('contact-send').textContent=t('שליחה');
   if(compose) status.textContent=t('לאחר מילוי הטופס תוכלו לבחור איך לשלוח את ההודעה.');
   form.hidden=!available;
   if(!available) status.textContent=t('שליחת פניות אינה זמינה כרגע');
  }catch{status.textContent=t('שליחת פניות אינה זמינה כרגע')}
 };
 $('contact-close').onclick=()=>dialog.close();
 function clearContactOptions(){
  $('contact-options').hidden=true;
  $('contact-gmail').removeAttribute('href');
  $('contact-mail').removeAttribute('href');
 }
 form.oninput=()=>{if(!$('contact-options').hidden){clearContactOptions();status.textContent=''}};
 dialog.onclose=()=>{form.reset();clearContactOptions()};

 form.onsubmit=async event=>{
  event.preventDefault();
  if(form.dataset.compose){
   const fields=Object.fromEntries(new FormData(form));
   const body=[t('שם פרטי')+' '+fields.first,t('שם משפחה')+' '+fields.last,t('טלפון')+' '+fields.phone,t('דוא״ל')+' '+fields.email,'',fields.message].join('\r\n');
   $('contact-mail').href='mailto:'+encodeURIComponent(form.dataset.compose).replace('%40','@')+'?subject='+encodeURIComponent(t('פנייה פרטית לעובדת הסוציאלית'))+'&body='+encodeURIComponent(body);
   $('contact-gmail').href='https://mail.google.com/mail/?'+new URLSearchParams({view:'cm',fs:'1',to:form.dataset.compose,su:t('פנייה פרטית לעובדת הסוציאלית'),body});
   $('contact-options').hidden=false;
   status.textContent=t('ההודעה מוכנה. בחרו היכן לפתוח אותה ולחצו שם על שליחה.');
   $('contact-gmail').focus();
   return;
  }
  $('contact-send').disabled=true;
  try{
   await request('/api/social-contact','POST',JSON.stringify(Object.fromEntries(new FormData(form))));
   form.reset();form.hidden=true;status.textContent=t('הפנייה נשלחה לעובדת הסוציאלית');
  }catch(error){status.textContent=t(error.message)}
  finally{$('contact-send').disabled=false}
 };
 const reader = $('post-reader');
 $('post-reader-close').onclick = () => reader.close();
 const track = $('news-ticker-track');
 new ResizeObserver(([entry]) => {
  const seconds = Math.max(32, entry.contentRect.width / 42);
  track.style.setProperty('--news-ticker-duration', seconds + 's');
 }).observe($('news-ticker-headlines'));
 $('news-ticker-motion').onclick = () => {
  tickerPaused = !tickerPaused;
  updateTickerMotion();
 };
 reducedNewsMotion.addEventListener('change', updateTickerMotion);

 for (const button of document.querySelectorAll('[data-post-tab]')) {
  button.onclick = () => {
   openTab(button.dataset.postTab);
   focusSection('post-heading');
  };
 }
 const editor = $('post-editor');
 const viewPublished = $('view-published-post');
 $('post-section').addEventListener('change', updatePostAudience);
 updatePostAudience();
 editor.onsubmit = async event => {
  event.preventDefault();
  const fields = new FormData(editor);
  const file = fields.get('file');
  const section = fields.get('section');
  const button = editor.querySelector('button[type=submit]');
  button.disabled = true;
  viewPublished.hidden = true;
  lastPostNotice = '';
  refreshNotices();
  try {
   if (file.size > 15 * 1024 * 1024) throw Error('יש לבחור קובץ עד 15 מ״ב');
   const {post} = await request('/api/publish-post', 'POST', fields);
   editor.reset();
   $('post-section').value = section;
   updatePostAudience();
   postPages.delete(section);
   if (section === 'news' && fields.get('audience') !== 'staff') loadNewsTicker();
   viewPublished.onclick = () => showPost(post);
   viewPublished.dataset.postId = post.id;
   viewPublished.hidden = false;
   lastPostNotice = 'ההודעה פורסמה.';
  } catch (error) {
   lastPostNotice = error.message;
  } finally {
   button.disabled = false;
   refreshNotices();
  }
 };
}
