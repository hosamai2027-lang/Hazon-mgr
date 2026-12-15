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
 const details = [classLabel(material.cls)];
 if (showSubject) details.unshift(t(material.subject));
 if (material.exam && tab !== 'exams') details.push(t('שאלון ') + material.exam);
 description.append(title, element('span', details.join(' · '), 'meta'));

 const actions = element('div', undefined, 'material-actions');
 const fileUrl = '/file/' + material.id;
 if (material.kind === 'link') {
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
 if (state.teacher && material.canDelete) actions.append(trashButton(material, false));
 row.append(description, actions);
 return row;
}

function materialList(materials, showSubject = false) {
 const list = element('ul', undefined, 'material-list');
 list.append(...materials.map(material => materialRow(material, showSubject)));
 return list;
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
 const current = $('fs').value;
 const subjects = ['', ...availableSubjects()];
 root.replaceChildren(...subjects.map(subject => {
  const button = element('button', t(subject || 'כל המקצועות'), 'subject-tab');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(current === subject));
  button.setAttribute('aria-controls', 'results');
  button.onclick = () => {
   $('fs').value = subject;
   render();
   root.querySelector('[aria-pressed="true"]').focus({preventScroll: true});
  };
  return button;
 }));
}

function renderMaterials() {
 renderSubjectTabs();
 const track = $('fc').value;
 const subject = $('fs').value;
 const query = $('q').value.trim().toLowerCase();
 const matched = state.materials.filter(material =>
  (tab !== 'exams' || material.exam) &&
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
   const summary = element('summary', t('שאלון ') + exam);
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
 $('trash-notice').textContent = notice;
 $('materials-trash').hidden = !state?.teacher;
 const list = $('trash-list');
 const removed = state?.removedMaterials ?? [];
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
