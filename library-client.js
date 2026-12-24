const openExamGroups = new Set();

function materialLink(href, label, title, opensNewTab = false) {
 const link = element('a', label, 'material-action');
 link.href = resourceUrl(href);
 link.setAttribute('aria-label', label + ' — ' + title);
 if (opensNewTab) {
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
 }
 return link;
}

function materialRow(material, showSubject) {
 const row = element('li', undefined, 'material-row');
 const description = element('div', undefined, 'material-description');
 const title = element('strong', material.title);
 title.dir = 'auto';
 description.append(title);
 if (!material.collection) {
  const details = [classLabel(material.cls)];
  if (showSubject) details.unshift(t(material.subject));
  if (material.destination === 'exams' && tab !== 'exams') {
   details.push(material.exam ? t('שאלון ') + material.exam : t('שאלון בגרות'));
  }
  description.append(element('span', details.join(' · '), 'meta'));
 }

 const actions = element('div', undefined, 'material-actions');
 const fileUrl = '/file/' + material.id;
 if (language === 'ar' && material.arabicLink) {
  actions.append(materialLink(material.arabicLink, t('פתיחת הגרסה בערבית'), material.title, true));
 } else if (material.kind === 'link') {
  actions.append(materialLink(fileUrl, t('פתיחת קישור'), material.title, true));
 } else {
  const extension = material.ext.toUpperCase();
  actions.append(element('span', extension, 'file-type'));
  const view = element('button', t('צפייה'), 'material-action');
  view.type = 'button';
  view.setAttribute('aria-label', t('צפייה') + ' — ' + material.title);
  view.onclick = () => displayMaterial(material);
  actions.append(view);
  actions.append(materialLink(fileUrl, t('הורדה'), material.title));
 }
 if (language === 'ar' && !material.arabicLink) {
  description.append(element('span', t('אין גרסה ערבית זמינה; נפתח החומר המקורי.'), 'meta'));
 }
 if (state.teacher && material.canDelete) actions.append(trashButton(material, false));
 row.append(description, actions);
 return row;
}

function materialList(materials, showSubject = false) {
 const list = element('ul', undefined, 'material-list');
 list.append(...materials.map(material => materialRow(material, showSubject)));
 return list;
}

function renderTeacherMaterials() {
 const section = $('teacher-materials');
 const managingWellness = wellnessUploadMode();
 section.hidden = !state.teacherOnly && !managingWellness;
 if (section.hidden) return;
 $('teacher-materials-heading').textContent = t(managingWellness ? 'החומרים במדור' : 'החומרים שהעליתי');
 const materials = managingWellness ? state.wellnessMaterials : state.materials;
 $('teacher-material-list').replaceChildren(materials.length
  ? materialList(materials, true)
  : element('p', t('עדיין לא העלית חומרים.'), 'card'));
}

function renderWellnessPage() {
 const page = $('wellness-page');
 page.hidden = tab !== 'wellness';
 if (page.hidden) return;
 const list = $('wellness-files');
 const materials = state?.wellnessMaterials ?? [];
 const message = !state
  ? failed ? 'לא ניתן לטעון את המאגר כרגע. אפשר לרענן ולנסות שוב.' : 'טוען חומרים…'
  : 'עדיין לא נוספו חומרים למדור.';
 list.replaceChildren(materials.length ? materialList(materials) : element('p', t(message), 'card'));
}
function groupMaterials(materials, field) {
 const groups = new Map();
 for (const material of materials) {
  const key = material[field];
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(material);
 }
 return groups;
}

function renderSubjectTabs() {
 const root = $('subject-tabs');
 if (tab !== 'library') return;
 const subjects = [...availableSubjects(true), ''];
 root.replaceChildren(...subjects.map(subject => {
  const button = element('button', t(subject || 'כל המקצועות'), 'subject-tab');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(activeSubject === subject));
  button.setAttribute('aria-controls', 'results');
  button.onclick = () => {
   activeSubject = subject;
   render();
   root.querySelector('[aria-pressed="true"]').focus({preventScroll: true});
  };
  return button;
 }));
}

function renderMaterials() {
 renderSubjectTabs();
 const track = tab === 'library' ? activeTrack : 'all';
 const subject = tab === 'library' ? activeSubject : '';
 const query = $('q').value.trim().toLowerCase();
 const matched = state.materials.filter(material =>
  material.destination === tab &&
  (track === 'all' || material.cls === 'all' || material.cls === track) &&
  (!subject || material.subject === subject) &&
  [material.title, material.exam, material.subject, t(material.subject), classLabel(material.cls)]
   .join(' ').toLowerCase().includes(query)
 );
 const root = $('results');
 root.replaceChildren();
 if (!matched.length) {
  const message = subject && !query && tab === 'library' ? 'עוד לא נוספו חומרים למקצוע הזה.'
   : state.materials.length ? 'אין חומרים מתאימים לבחירה.'
   : tab === 'exams' ? 'כאן יופיעו השאלונים לאחר העלאתם על ידי המורים.'
   : 'כאן יופיעו החומרים לאחר העלאתם על ידי המורים.';
  root.append(element('p', t(message), 'card empty'));
  return;
 }
 if (tab === 'exams') {
  const groups = groupMaterials(matched, 'exam');
  for (const [exam, materials] of groups) {
   const details = element('details');
   details.open = groups.size === 1 || openExamGroups.has(exam);
   details.addEventListener('toggle', () => {
    if (details.open) openExamGroups.add(exam);
    else openExamGroups.delete(exam);
   });
   const summary = element('summary', exam ? t('שאלון ') + exam : t('שאלונים ללא מספר'));
   details.append(summary, materialList(materials, true));
   root.append(details);
  }
 } else if (subject) {
  root.append(materialList(matched));
 } else {
  for (const [name, materials] of groupMaterials(matched, 'subject')) {
   const section = element('section', undefined, 'material-group');
   section.append(element('h3', t(name)), materialList(materials));
   root.append(section);
  }
 }
}

function updateUploadType() {
 const usingLink = $('upload-kind').value === 'link';
 for (const [name, enabled] of [['link', usingLink], ['file', !usingLink]]) {
  $('upload-' + name + '-field').hidden = !enabled;
  $('upload-' + name).required = enabled;
  $('upload-' + name).disabled = !enabled;
 }
}

function updateUploadDestination() {
 const exams = $('upload-destination').value === 'exams';
 $('upload-exam-field').hidden = !exams;
 $('upload-exam').disabled = !exams;
}

let gameLinkNotice = '';
function renderThinkingGames() {
 const page = $('thinking-games');
 page.hidden = tab !== 'games';
 if (page.hidden) return;
 $('game-link-form').hidden = !state?.canAddGames;
 $('games-staff-back').hidden = !state?.canAddGames;
 $('game-link-status').textContent = t(gameLinkNotice);
 const materials = state?.games ?? [];
 const message = !state
  ? failed ? 'לא ניתן לטעון את המאגר כרגע. אפשר לרענן ולנסות שוב.' : 'טוען חומרים…'
  : 'עדיין לא נוספו קישורים למשחקים.';
 $('game-link-list').replaceChildren(materials.length ? materialList(materials) : element('p', t(message), 'card'));
}

function bindThinkingGames() {
 $('game-link-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const fields = new FormData(form);
  fields.set('collection', gamesCollection);
  button.disabled = true;
  gameLinkNotice = '';
  renderThinkingGames();
  try {
   const result = await request('/api/upload', 'POST', fields);
   form.reset();
   await refresh();
   gameLinkNotice = result.notificationSent === false ? 'הקישור נוסף למשחקי חשיבה, אך התראת המייל לא נשלחה כי הגדרת שליחת המייל באתר אינה מחוברת.' : 'הקישור נוסף למשחקי חשיבה.';
  } catch (error) {
   gameLinkNotice = error.message;
  } finally {
   renderThinkingGames();
   button.disabled = false;
  }
 };
}

let libraryNotice = '';

function trashButton(material, restore) {
 const label = t(restore ? 'שחזור' : 'מחיקה');
 const button = element('button', label, 'material-action' + (restore ? '' : ' remove-material'));
 button.type = 'button';
 button.setAttribute('aria-label', label + ' — ' + material.title);
 button.onclick = async () => {
  if (!restore && !window.confirm(t('להעביר את החומר לסל המחיקה? אפשר לשחזר אותו מאזור המורים.'))) return;
  button.disabled = true;
  libraryNotice = '';
  try {
   await request('/api/material-trash', 'POST', JSON.stringify({id: material.id, restore}));
   await refresh();
   libraryNotice = restore ? 'החומר שוחזר לספרייה.' : 'החומר הועבר לסל המחיקה.';
  } catch (error) {
   libraryNotice = error.message;
  } finally {
   button.disabled = false;
   renderTrash();
  }
 };
 return button;
}

function renderTrash() {
 const notice = t(libraryNotice);
 $('library-notice').textContent = notice;
 $('game-list-notice').textContent = notice;
 $('trash-notice').textContent = notice;
 $('teacher-materials-notice').textContent = notice;
 $('materials-trash').hidden = !state?.teacher;
 const list = $('trash-list');
 const managingWellness = wellnessUploadMode();
 const removed = (state?.removedMaterials ?? []).filter(item => (item.collection === wellnessCollection) === managingWellness);
 if (!removed.length) {
  list.replaceChildren(element('p', t('סל המחיקה ריק.')));
  return;
 }
 const items = element('ul', undefined, 'material-list');
 for (const material of removed) {
  const entry = element('li', undefined, 'material-row');
  const title = element('strong', material.title);
  title.dir = 'auto';
  entry.append(title, trashButton(material, true));
  items.append(entry);
 }
 list.replaceChildren(items);
}

