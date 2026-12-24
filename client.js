const $ = id => document.getElementById(id);
const schoolClock = $('school-clock');
const schoolClockFormatter = new Intl.DateTimeFormat('he-IL', {
 timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
function updateSchoolClock() {
 const now = new Date();
 schoolClock.textContent = schoolClockFormatter.format(now);
 schoolClock.dateTime = now.toISOString();
}
updateSchoolClock();
setInterval(updateSchoolClock, 1000);
const viewParams = new URLSearchParams(location.search);
const studentPreview = viewParams.get('view') === 'student';
const section = viewParams.get('section');
const teacherEntry = !studentPreview && section === 'staff';
const schoolAccountEntry = viewParams.get('account') === 'school';
const wellnessCollection = 'healthy-living';
const gamesCollection = 'thinking-games';
const gamesRoute = section === gamesCollection;
const wellnessRoute = section === wellnessCollection || viewParams.get('collection') === wellnessCollection
 || viewParams.get('subject') === wellnessCollection;
const wellnessStaffPath = '/?section=staff&collection=' + wellnessCollection;
let state = null, tab = teacherEntry ? 'staff' : wellnessRoute ? 'wellness'
 : gamesRoute ? 'games' : 'library', failed = false;
let activeTrack = 'all', activeSubject = '';
function wellnessUploadMode() {
 return tab === 'staff' && wellnessRoute;
}
function resourceUrl(path) {
 if (!studentPreview || state?.teacherOnly) return path;
 const url = new URL(path, location.origin);
 url.searchParams.set('viewAs', 'student');
 return url.pathname + url.search;
}
const otherSubject = '\u001f';
let language='he';
try {if(localStorage.getItem('school-language')==='ar') language='ar'} catch {}
function t(value){return language==='ar' && Object.hasOwn(arabic,value) ? arabic[value] : value}
const staticTexts=[];
const walker=document.createTreeWalker(document.documentElement,NodeFilter.SHOW_TEXT);
while(walker.nextNode()){
 const node=walker.currentNode;
 if(!node.parentElement?.closest('[data-lang]') && Object.hasOwn(arabic,node.data)) staticTexts.push([node,node.data]);
}
const slides = [...document.querySelectorAll('.event-slide')];
let slideIndex = 0;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let slideTimer;
function showEventSlide(step = 0) {
 slideIndex = (slideIndex + step + slides.length) % slides.length;
 slides.forEach((slide,index) => {
  slide.hidden = index !== slideIndex;
  slide.alt = t(slide.dataset.description);
 });
 $('event-count').textContent = (slideIndex+1) + ' / ' + slides.length;
 for (const [id,label] of [['prev','התמונה הקודמת'],['next','התמונה הבאה'],['play',playing ? 'עצירת המצגת' : 'הפעלת המצגת']]) {
  const button = $('event-'+id);
  button.setAttribute('aria-label',t(label));
  button.title=t(label);
 }
 $('event-play').textContent = playing ? 'Ⅱ' : '▶';
 clearTimeout(slideTimer);
 if (playing && !document.hidden && !teacherEntry) slideTimer=setTimeout(()=>showEventSlide(1),6000);
}
$('event-prev').onclick=()=>{playing=false;showEventSlide(-1)};
$('event-next').onclick=()=>{playing=false;showEventSlide(1)};
$('event-play').onclick=()=>{playing=!playing;showEventSlide()};
document.addEventListener('visibilitychange',()=>showEventSlide());
function applyLanguage(){
 showEventSlide();
 document.documentElement.lang=language;
 $('student-view-banner').hidden = !studentPreview;
 if (studentPreview || teacherEntry) document.title = t(studentPreview ? 'תצוגת תלמיד' : 'תצוגת מורה') + ' | ' + t('מפתן חזון');
 $('school-logo').alt=t('לוגו בית הספר מפתן חזון');
 for(const [node,source] of staticTexts)node.data=t(source);
 $('q').placeholder=t('שם החומר או השאלון');
 document.querySelector('nav').setAttribute('aria-label',t('בחירת אזור'));
 $('subject-tabs').setAttribute('aria-label', t('בחירת מקצוע ללמידה'));
 $('news-ticker-label').setAttribute('aria-label', t('לכל החדשות וההודעות'));
 renderNewsTicker();
 renderSchoolCalendar();
 renderSchoolWeather();
 for(const b of document.querySelectorAll('[data-lang]'))b.setAttribute('aria-pressed',b.dataset.lang===language);

 populateMenus();
 publisherMenus();
 if (state?.admin) refreshActivity();
}
function classLabel(id) {
 if (id === 'all') return t('כל המגמות');
 const classroom = catalog.classes.find(item => item.id === id);
 return classroom ? t(classroom.name) : t('מגמה ') + id;
}
function availableSubjects(libraryOnly = false) {
 const materials = state?.materials ?? [];
 const added = libraryOnly ? materials.filter(item => item.destination === 'library').map(item => item.subject)
  : state?.subjects ?? materials.map(item => item.subject);
 return [...new Set([...catalog.subjects, ...added])];
}
function existingSubject(name) {
 const key = name.toLowerCase();
 return availableSubjects().find(subject =>
   subject.toLowerCase() === key || arabic[subject]?.toLowerCase() === key
 ) || name;
}
function populateMenus() {
 const trackMenu = $('uc');
 const subjectMenu = $('us');
 const previousTrack = trackMenu.value;
 const previousSubject = subjectMenu.value;
 trackMenu.replaceChildren();
 subjectMenu.replaceChildren();
 option(trackMenu, 'all', classLabel('all'));
 for (const classroom of catalog.classes) option(trackMenu, classroom.id, classLabel(classroom.id));
 if (Array.from(trackMenu.options).some(entry => entry.value === previousTrack)) trackMenu.value = previousTrack;
 option(subjectMenu, '', t('בחרו מקצוע'));
 subjectMenu.options[0].disabled = true;
 subjectMenu.options[0].defaultSelected = true;
 for (const subject of availableSubjects()) option(subjectMenu, subject, t(subject));
 option(subjectMenu, otherSubject, t('מקצוע אחר'));
 subjectMenu.value = Array.from(subjectMenu.options).some(entry => entry.value === previousSubject) ? previousSubject : '';
 updateNewSubject();
}
function updateNewSubject() {
 const custom = $('us').value === otherSubject;
 $('new-subject-label').hidden = !custom;
 $('new-subject').required = custom;
 $('new-subject').disabled = !custom;
}

for(const b of document.querySelectorAll('[data-lang]'))b.onclick=()=>{
 language=b.dataset.lang;try{localStorage.setItem('school-language',language)}catch{}
 applyLanguage();render();refreshNotices();
};
let lastNotice='',lastInvite=null;
let lastPostNotice = '';
let lastInviteNotice = '';
function refreshNotices(){
 const uploadNotice = tab === 'staff' && state?.teacher;
 $('msg').textContent=uploadNotice ? '' : t(lastNotice);
 $('upload-msg').textContent=uploadNotice ? t(lastNotice) : '';
 $('post-msg').textContent=t(lastPostNotice);
 $('invite-msg').textContent=t(lastInviteNotice);
 $('invite-draft').hidden = !lastInvite;
 if (!lastInvite) return;
 $('newcode').textContent=t('הקוד עבור ')+lastInvite.email+t(' הוא ')+lastInvite.code+t(' (תקף לשבעה ימים)');
 const subject = t('קוד הפעלה לצוות מפתן חזון');
 $('invite-mail').href = 'mailto:' + encodeURIComponent(lastInvite.email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(inviteMessage());
 if (!$('whatsapp-message-field').hidden) $('whatsapp-message').value = inviteMessage();
 $('whatsapp-status').textContent = t(whatsappNotice);
}
let whatsappNotice = '';
function inviteMessage() {
 return [
  t('שלום,'),
  '',
  t('כדי להפעיל את הרשאת הצוות באתר מפתן חזון, פתחו את הקישור והיכנסו עם כתובת המייל שעבורה נוצר הקוד.'),
  new URL('/?section=staff', location.origin).href,
  '',
  t('הזינו את הקוד הבא בשדה קוד הפעלה אישי. הקוד חד־פעמי ותקף לשבעה ימים.'),
  lastInvite.code
 ].join('\r\n');
}
async function copyWhatsAppMessage() {
 if (!lastInvite || !state?.admin) return;
 const message = inviteMessage();
 try {
  await navigator.clipboard.writeText(message);
  $('whatsapp-message-field').hidden = true;
  whatsappNotice = 'ההודעה הועתקה. אפשר להדביק אותה בוואטסאפ ולשלוח למורה.';
 } catch {
  $('whatsapp-message-field').hidden = false;
  $('whatsapp-message').value = message;
  $('whatsapp-message').focus();
  $('whatsapp-message').select();
  whatsappNotice = 'העתיקו את ההודעה המסומנת והדביקו אותה בוואטסאפ.';
 }
 refreshNotices();
}
function renderStaffAccess() {
 const staff = Boolean(state?.staff);
 const openingStaff = tab === 'staff';
 const teacherOnly = Boolean(state?.teacherOnly);
 const showGate = openingStaff && !staff;
 const viewingWellness = tab === 'wellness';
 const managingWellness = wellnessUploadMode();
 const showPublic = !showGate && !viewingWellness && !managingWellness;
 $('public-portal').hidden = !showPublic;
 $('school-links').hidden = !showPublic;
 $('teacher-entry').hidden = studentPreview || openingStaff;
 $('teacher-entry').href = viewingWellness ? wellnessStaffPath : '/?section=staff';
 $('staff-gate').hidden = !showGate;
 $('staff').hidden = !openingStaff || !staff;
 const emailLogin = Boolean(state?.teacherEmailLogin);
 $('signin').hidden = Boolean(state?.signed && (!emailLogin || schoolAccountEntry));
 $('activate').hidden = !state?.signed || staff || (emailLogin && !schoolAccountEntry);
 $('staff-signin-copy').hidden = emailLogin;
 $('staff-signin').textContent = t(emailLogin ? 'כניסת מנהל וצוות' : 'התחברות לחשבון המורה');
 const staffReturn = wellnessRoute ? wellnessStaffPath : '/?section=staff';
 $('staff-signin').href = '/signin-with-chatgpt?return_to=' +
  encodeURIComponent(staffReturn + (emailLogin ? '&account=school' : ''));
 $('student-preview-link').hidden = teacherOnly || managingWellness;
 $('wellness-staff-back').hidden = !managingWellness;
 $('staff-signout').hidden = !teacherOnly || Boolean(state?.teacherEmailSession);
 $('teacher-cookie-signout').hidden = !state?.teacherEmailSession;
 $('staff-workspace-heading').textContent = t(managingWellness ? 'אורח חיים בריא' : teacherOnly ? 'אזור המורים' : 'אזור המורים והצוות');
 if (managingWellness || viewingWellness || teacherOnly) {
  document.title = t(managingWellness || viewingWellness ? 'אורח חיים בריא' : 'אזור המורים') + ' | ' + t('מפתן חזון');
 }
 $('staff-gate-status').textContent = state ? '' : t(failed ? 'לא ניתן לטעון את מסך הכניסה. רעננו את הדף ונסו שוב.' : 'טוען את מסך הכניסה…');
 renderTeacherLogin();
}
applyLanguage();
if (studentPreview) {
 $('wellness-link').href = '/?view=student&section=' + wellnessCollection;
 $('wellness-home').href = '/?view=student';
}
function element(tag,text,cls){let n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function option(s,v,t){s.add(new Option(t,v))}
async function request(url,method='GET',body){let r=await fetch(resourceUrl(url),{method,body,headers:typeof body==='string'?{'Content-Type':'application/json'}:{}}),d=await r.json();if(!r.ok)throw Error(d.error||t('הפעולה נכשלה'));return d}

function render() {
 renderStaffAccess();
 renderNews();
 renderSchoolOverview();
 $('subject-tabs').hidden = tab !== 'library';
 $('classes').hidden = tab !== 'library';
 for (const button of document.querySelectorAll('[data-class-id]')) {
  button.setAttribute('aria-pressed', String(button.dataset.classId === activeTrack));
 }
 for (const button of document.querySelectorAll('[data-tab]')) {
  button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
 }
 $('browse').hidden = !(tab === 'library' || tab === 'exams');
 $('heading').textContent = t(tab === 'exams' ? 'מאגר שאלוני הבגרות' : 'ספריית חומרי הלימוד');
 renderWellnessPage();
 renderThinkingGames();
 if (!state) {
  $('results').textContent = t(failed ? 'לא ניתן לטעון את המאגר כרגע. אפשר לרענן ולנסות שוב.' : 'טוען חומרים…');
  return;
 }
 const managingWellness = wellnessUploadMode();
 $('post-editor').hidden = managingWellness || !state.publishing?.length;
 $('post-file-fields').hidden = !(state.admin || state.role === 'social');
 $('upload').hidden = !state.teacher;
 const fileOption = $('upload-kind').querySelector('option[value="file"]');
 fileOption.hidden = !state.admin;
 fileOption.disabled = !state.admin;
 if (!state.admin) $('upload-kind').value = 'link';
 updateUploadType();
 $('upload-heading').textContent = t(managingWellness ? 'הוספת קבצים וקישורים למדור' : 'הוספת חומר לימוד או שאלון בגרות');
 $('upload-general-fields').hidden = managingWellness;
 $('upload-general-fields').disabled = managingWellness;
 $('wellness-staff-card').hidden = !state.teacher || managingWellness;
 $('staff-games-link').hidden = !state.canAddGames || managingWellness;
 $('invite').hidden = !state.admin || managingWellness;
 $('activity-board').hidden = !state.admin;
 renderStaffInviteAction();
 renderTrash();
 renderTeacherMaterials();
 if (!$('browse').hidden) renderMaterials();
}
async function refreshActivity() {
 if (!state?.admin) return;
 const list = $('activity-items');
 const status = $('activity-status');
  status.textContent = t('טוען פעילות…');
 try {
  const {items = []} = await request('/api/activity');
  list.replaceChildren();
  for (const item of items) {
   const row = document.createElement('li');
   const who = document.createElement('strong');
   who.textContent = item.email || t('מורה');
   const details = document.createElement('span');
   const action = item.type === 'login' ? t(' נכנס/ה לאזור המורים') : item.destination === 'exams' ? t(' פרסם/ה שאלון') : t(' פרסם/ה חומר לימוד');
   details.textContent = action + (item.title ? ': ' + item.title : '') +
    (item.subject ? ' · ' + t(item.subject) : '') + (item.cls ? ' · ' + classLabel(item.cls) : '') +
    (item.exam ? ' · ' + item.exam : '');
   const time = document.createElement('time');
   time.dateTime = item.at;
   time.textContent = new Date(item.at).toLocaleString(language === 'ar' ? 'ar' : 'he-IL');
   row.append(who, details, time);
   list.append(row);
  }
  status.textContent = items.length ? '' : t('עדיין אין פעילות להצגה.');
 } catch (error) {
  status.textContent = error.message;
 }
}
async function refresh() {
 state = await request('/api/state');
 renderSchoolCalendar();
 if (state.teacher && !state.admin) {
  try {
   let sessionId = sessionStorage.getItem('hazon-activity-session');
   if (!/^[a-f0-9-]{36}$/.test(sessionId || '')) {
    sessionId = crypto.randomUUID();
    sessionStorage.setItem('hazon-activity-session', sessionId);
   }
   await request('/api/activity', 'POST', JSON.stringify({sessionId}));
  } catch {}
 }
 if ((state.teacherOnly && gamesRoute && !state.canAddGames) || (tab === 'wellness' && state.teacher)) tab = 'staff';
 populateMenus();
 publisherMenus();
 const exams = state.exams ?? [...new Set(state.materials.map(material => material.exam).filter(Boolean))];
 $('examlist').replaceChildren(...exams.map(exam => new Option(exam, exam)));
 render();
 if (state.admin) refreshActivity();
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>openTab(b.dataset.tab));
$('activity-refresh').onclick = refreshActivity;
$('staff-signout').addEventListener('click',()=>sessionStorage.removeItem('hazon-activity-session'));
$('q').oninput = render;
for(let key of ['activate','upload'])$(key).onsubmit=async e=>{e.preventDefault();let form=e.currentTarget,btn=form.querySelector('button');btn.disabled=true;lastNotice='';$('msg').textContent='';try{let f=new FormData(form);
const wellnessUpload = key === 'upload' && wellnessUploadMode();
if (wellnessUpload) f.set('collection', wellnessCollection);
if (key === 'upload' && f.get('subject') === otherSubject) {
  const name = $('new-subject').value.normalize('NFC').trim().replace(/ +/g, ' ');
  if (!name) throw Error('יש להזין שם מקצוע באורך של עד 60 תווים');
  f.set('subject', existingSubject(name));
}
if(key==='upload'&&f.get('file')?.size>15*1024*1024)throw Error(t('יש לבחור קובץ עד 15 מ״ב'));const result=await request('/api/'+key,'POST',key==='upload'?f:JSON.stringify(Object.fromEntries(f)));form.reset();if (key === 'upload') {updateNewSubject();updateUploadType();updateUploadDestination();}await refresh();lastNotice=wellnessUpload?'החומר פורסם במדור אורח חיים בריא.':key==='activate'?'ההרשאה הופעלה.':f.get('destination')==='exams'?'השאלון פורסם בלשונית שאלוני בגרות.':'החומר פורסם בספרייה.';if(key==='upload'&&result.notificationSent===false)lastNotice+=' התראת המייל לא נשלחה כי הגדרת שליחת המייל באתר אינה מחוברת.';refreshNotices()}catch(err){lastNotice=err.message;refreshNotices()}finally{btn.disabled=false}};
$('invite').onsubmit = async event => {
 event.preventDefault();
 const form = event.currentTarget;
 const button = $('invite-submit');
 const fields = Object.fromEntries(new FormData(form));
 button.disabled = true;
 lastInvite = null;
 lastInviteNotice = '';
 whatsappNotice = '';
 $('whatsapp-message-field').hidden = true;
 refreshNotices();
 try {
  const response = await request('/api/invite','POST', JSON.stringify({...fields, sendEmail:state.emailInvites}));
  if (response.emailSubmitted) {
   lastInviteNotice = 'קוד ההפעלה נשלח למייל.';
  } else {
   lastInvite = {email: fields.email, code: response.code};
   lastInviteNotice = 'הקוד מוכן. אפשר לפתוח טיוטת מייל ולשלוח אותה.';
  }
  form.reset();
  renderStaffInviteAction();
 } catch (error) {
  lastInviteNotice = error.message;
 } finally {
  refreshNotices();
  button.disabled = false;
 }
};
function renderStaffInviteAction() {
 const annual = $('invite-role').value === 'teacher';
 $('invite-help').textContent = t(annual ? 'קוד אישי למימוש תוך 7 ימים. הרשאת המורה תקפה לשנה ממימוש הקוד.' : 'קוד אישי חד־פעמי בן 6 ספרות.');
 $('invite-submit').textContent = t(state?.emailInvites ? 'שליחת קוד במייל' : 'יצירת קוד אישי');
}
$('invite-role').onchange = renderStaffInviteAction;
render();
refresh().then(() => {
 if (tab === 'staff') focusSection(wellnessRoute && state.teacher ? 'upload' : state.staff ? 'staff' : 'staff-gate');
 else if (tab === 'wellness') focusSection('wellness-heading');
 else if (gamesRoute) focusSection('games-heading');
}).catch(() => {failed=true;render()});


function focusSection(id){const el=$(id);el.setAttribute('tabindex','-1');el.focus({preventScroll:true});el.scrollIntoView({block:'start'})}
$('start').onclick=()=>{openTab('library');focusSection('classes')};
bindNews();
bindSchoolOverview();
bindMaterialPreview();
bindTeacherLogin();
bindThinkingGames();
$('invite-whatsapp').onclick=copyWhatsAppMessage;
$('upload-kind').addEventListener('change', updateUploadType);
updateUploadType();
$('upload-destination').addEventListener('change', updateUploadDestination);
updateUploadDestination();
$('us').addEventListener('change', updateNewSubject);
for (const button of document.querySelectorAll('[data-class-id]')) {
  button.onclick = () => {
    activeTrack = activeTrack === button.dataset.classId ? 'all' : button.dataset.classId;
    activeSubject = '';
    $('q').value = '';
    render();
    focusSection('heading');
  };
}

