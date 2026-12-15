const $ = id => document.getElementById(id);
const viewParams = new URLSearchParams(location.search);
const studentPreview = viewParams.get('view') === 'student';
const teacherEntry = !studentPreview && viewParams.get('section') === 'staff';
let state = null, tab = teacherEntry ? 'staff' : 'library', failed = false;
function resourceUrl(path) {
 if (!studentPreview) return path;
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
function applyLanguage(){
 document.documentElement.lang=language;
 $('student-view-banner').hidden = !studentPreview;
 if (studentPreview || teacherEntry) document.title = t(studentPreview ? 'תצוגת תלמיד' : 'תצוגת מורה') + ' | ' + t('מפתן חזון');
 $('school-logo').alt=t('לוגו בית הספר מפתן חזון');
 for(const [node,source] of staticTexts)node.data=t(source);
 $('q').placeholder=t('שם החומר או השאלון');
 document.querySelector('nav').setAttribute('aria-label',t('בחירת אזור'));
 $('subject-tabs').setAttribute('aria-label', t('בחירת מקצוע ללמידה'));
 for(const b of document.querySelectorAll('[data-lang]'))b.setAttribute('aria-pressed',b.dataset.lang===language);

 populateMenus();
 publisherMenus();
}
function classLabel(id) {
 if (id === 'all') return t('כל המגמות');
 const classroom = catalog.classes.find(item => item.id === id);
 return classroom ? t(classroom.name) : t('מגמה ') + id;
}
function availableSubjects() {
 return [...new Set([...catalog.subjects, ...(state?.materials || []).map(material => material.subject)])];
}
function existingSubject(name) {
 const key = name.toLowerCase();
 return availableSubjects().find(subject =>
   subject.toLowerCase() === key || arabic[subject]?.toLowerCase() === key
 ) || name;
}
function populateMenus() {
 const ids = ['fc', 'uc', 'fs', 'us'];
 const values = ids.map(id => $(id).value);
 for (const id of ids) $(id).replaceChildren();
 for (const id of ['fc', 'uc']) {
  option($(id), 'all', classLabel('all'));
  for (const classroom of catalog.classes) option($(id), classroom.id, classLabel(classroom.id));
 }
 option($('fs'), '', t('כל המקצועות'));
 option($('us'), '', t('בחרו מקצוע'));
 $('us').options[0].disabled = true;
 for (const subject of availableSubjects()) {
  option($('fs'), subject, t(subject));
  option($('us'), subject, t(subject));
 }
 option($('us'), otherSubject, t('מקצוע אחר'));
 $('us').options[0].defaultSelected = true;
 ids.forEach((id, index) => {
  if (Array.from($(id).options).some(entry => entry.value === values[index])) {
   $(id).value = values[index];
  }
 });
 if (!values[3]) $('us').value = '';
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
function refreshNotices(){
 $('msg').textContent=t(lastNotice);
 $('post-msg').textContent=t(lastPostNotice);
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
 document.querySelector('[data-tab="staff"]').hidden = !staff;
 $('staff-gate').hidden = !openingStaff || staff;
 $('staff').hidden = !openingStaff || !staff;
 $('signin').hidden = !state || state.signed || staff;
 $('activate').hidden = !state?.signed || staff;
 $('staff-gate-status').textContent = state ? '' : t(failed ? 'לא ניתן לטעון את מסך הכניסה. רעננו את הדף ונסו שוב.' : 'טוען את מסך הכניסה…');
}
applyLanguage();
function element(tag,text,cls){let n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function option(s,v,t){s.add(new Option(t,v))}
async function request(url,method='GET',body){let r=await fetch(resourceUrl(url),{method,body,headers:typeof body==='string'?{'Content-Type':'application/json'}:{}}),d=await r.json();if(!r.ok)throw Error(d.error||t('הפעולה נכשלה'));return d}

function render(){ renderNews();
 renderStaffAccess();
 $('subject-tabs').hidden=tab!=='library';
 $('filter-subject').hidden=tab!=='exams'; $('classes').hidden=tab!=='library'; for(const b of document.querySelectorAll('[data-class-id]')) b.setAttribute('aria-pressed',String(b.dataset.classId===$('fc').value));for(let btn of document.querySelectorAll('[data-tab]'))btn.setAttribute('aria-pressed',btn.dataset.tab===tab);$('browse').hidden=!(tab==='library'||tab==='exams');$('heading').textContent=tab==='exams'?t('מאגר שאלוני הבגרות'):t('ספריית חומרי הלימוד');if(!state){$('results').textContent=failed?t('לא ניתן לטעון את המאגר כרגע. אפשר לרענן ולנסות שוב.'):t('טוען חומרים…');return}
$('post-editor').hidden=!state.publishing?.length;$('upload').hidden=!state.teacher;$('invite').hidden=!state.admin;
renderTrash();
renderMaterials();
}
async function refresh(){state=await request('/api/state');populateMenus();publisherMenus();$('examlist').replaceChildren(...[...new Set(state.materials.map(m=>m.exam).filter(Boolean))].map(s=>new Option(s,s)));render()}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>openTab(b.dataset.tab));['q','fc','fs'].forEach(k=>$(k).oninput=render);
for(let key of ['activate','invite','upload'])$(key).onsubmit=async e=>{e.preventDefault();let form=e.currentTarget,btn=form.querySelector('button');btn.disabled=true;lastNotice='';$('msg').textContent='';try{let f=new FormData(form);
if (key === 'upload' && f.get('subject') === otherSubject) {
  const name = $('new-subject').value.normalize('NFC').trim().replace(/ +/g, ' ');
  if (!name) throw Error('יש להזין שם מקצוע באורך של עד 60 תווים');
  f.set('subject', existingSubject(name));
}
if(key==='upload'&&f.get('file')?.size>15*1024*1024)throw Error(t('יש לבחור קובץ עד 15 מ״ב'));let data=await request('/api/'+key,'POST',key==='upload'?f:JSON.stringify(Object.fromEntries(f)));if(key==='invite'){lastInvite={email:f.get('email'),code:data.code};whatsappNotice='';$('whatsapp-message-field').hidden=true;}form.reset();if (key === 'upload') {updateNewSubject();updateUploadType();}await refresh();lastNotice=key==='upload'?'החומר פורסם בספרייה.':key==='activate'?'ההרשאה הופעלה.':'הקוד מוכן למסירה לאיש הצוות.';refreshNotices()}catch(err){lastNotice=err.message;refreshNotices()}finally{btn.disabled=false}};
render();
refresh().then(() => {
 if (tab === 'staff') focusSection(state.staff ? 'staff' : 'staff-gate');
}).catch(() => {failed=true;render()});


function focusSection(id){const el=$(id);el.setAttribute('tabindex','-1');el.focus({preventScroll:true});el.scrollIntoView({block:'start'})}
$('start').onclick=()=>{openTab('library');focusSection('classes')};
bindNews();
bindMaterialPreview();
$('invite-whatsapp').onclick=copyWhatsAppMessage;
$('upload-kind').addEventListener('change', updateUploadType);
updateUploadType();
$('us').addEventListener('change', updateNewSubject);
for (const button of document.querySelectorAll('[data-class-id]')) {
  button.onclick = () => {
    $('fc').value = button.dataset.classId;
    $('fs').value = '';
    $('q').value = '';
    render();
    focusSection('heading');
  };
}
