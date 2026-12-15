const officeExtensions = new Set(['docx', 'pptx', 'xlsx']);
const imagePreviews = new Set(['png', 'jpg', 'jpeg', 'webp']);
const maxXmlPart = 3 * 1024 * 1024;
let previewRequest = null;

function xmlParts(buffer) {
 const view = new DataView(buffer);
 const utf8 = new TextDecoder();
 let end = view.byteLength - 22;
 while (end >= Math.max(0, view.byteLength - 65557)) {
  if (view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === view.byteLength) break;
  end--;
 }
 if (end < 0 || end < view.byteLength - 65557) throw Error('Missing ZIP directory');
 const count = view.getUint16(end + 10, true);
 const entries = new Map();
 let offset = view.getUint32(end + 16, true);
 if (count > 5000) throw Error('ZIP directory is too large');
 for (let index = 0; index < count; index++) {
  if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw Error('Invalid ZIP directory');
  const nameLength = view.getUint16(offset + 28, true);
  const next = offset + 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  if (next > end) throw Error('Invalid ZIP entry');
  const name = utf8.decode(new Uint8Array(buffer, offset + 46, nameLength));
  if (name.endsWith('.xml') || name.endsWith('.rels')) {
   entries.set(name, {
    flags: view.getUint16(offset + 8, true),
    method: view.getUint16(offset + 10, true),
    size: view.getUint32(offset + 24, true),
    compressed: view.getUint32(offset + 20, true),
    local: view.getUint32(offset + 42, true)
   });
  }
  offset = next;
 }
 return async function readPart(name) {
  const entry = entries.get(name);
  if (!entry) return null;
  const {flags, method, size, compressed, local} = entry;
  if (flags & 1 || size > maxXmlPart || local + 30 > end || view.getUint32(local, true) !== 0x04034b50) {
   throw Error('Unsupported ZIP entry');
  }
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  if (start + compressed > end) throw Error('Invalid ZIP data');
  let stream = new Blob([new Uint8Array(buffer, start, compressed)]).stream();
  if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
  else if (method !== 0) throw Error('Unsupported ZIP compression');
  const reader = stream.getReader();
  let length = 0, text = '';
  const decoder = new TextDecoder();
  try {
   for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    length += piece.value.length;
    if (length > maxXmlPart || length > size) throw Error('ZIP entry exceeds its size');
    text += decoder.decode(piece.value, {stream:true});
   }
  } catch (error) {
   await reader.cancel().catch(() => {});
   throw error;
  }
  text += decoder.decode();
  if (length !== size || /<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('Invalid Office XML');
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagName('parsererror').length) throw Error('Invalid Office XML');
  return document;
 };
}

function tags(root, name) {
 return root ? Array.from(root.getElementsByTagNameNS('*', name)) : [];
}

function officeText(root) {
 return tags(root, 't').map(node => node.textContent).join('');
}

function appendParagraphs(destination, document, maximum) {
 for (const paragraph of tags(document, 'p').slice(0, maximum)) {
  const text = officeText(paragraph);
  if (text) {
   const line = element('p', text);
   line.dir = 'auto';
   destination.append(line);
  }
 }
}

async function documentParts(readPart, documentFile, relationshipsFile, tag, folder) {
 const [document, relationships] = await Promise.all([readPart(documentFile), readPart(relationshipsFile)]);
 const targets = new Map(tags(relationships, 'Relationship')
  .filter(entry => entry.getAttribute('TargetMode') !== 'External')
  .map(entry => [entry.getAttribute('Id'), entry.getAttribute('Target')]));
 const officeOrigin = 'https://office.invalid';
 const base = officeOrigin + '/' + documentFile;
 return tags(document, tag).flatMap(node => {
  const id = Array.from(node.attributes).find(attribute => attribute.localName === 'id' && attribute.namespaceURI)?.value;
  const target = targets.get(id);
  if (!target) return [];
  const url = new URL(target, base);
  if (url.origin !== officeOrigin || !url.pathname.startsWith('/' + folder + '/')) return [];
  return [{name:node.getAttribute('name'), path:url.pathname.slice(1)}];
 });
}

function appendSheet(destination, sheet, strings) {
 const table = element('table');
 const body = element('tbody');
 const sheetRows = tags(sheet, 'row').slice(0, 70);
 for (const row of sheetRows) {
  const cells = [];
  for (const cell of tags(row, 'c')) {
   const column = (cell.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
   const index = column ? [...column].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1 : cells.length;
   if (index >= 24) continue;
   const kind = cell.getAttribute('t');
   const value = tags(cell, 'v')[0]?.textContent ?? '';
   cells[index] = kind === 's' ? strings[Number(value)] ?? '' : kind === 'inlineStr' ? officeText(cell) : value;
  }
  const tr = element('tr');
  for (let col = 0; col < cells.length; col++) {
   const td = element('td', cells[col] ?? '');
   td.dir = 'auto';
   tr.append(td);
  }
  if (tr.childElementCount) body.append(tr);
 }
 table.append(body);
 if (body.childElementCount) destination.append(table);
}

async function officePreview(extension, data) {
 const readPart = xmlParts(data);
 const preview = element('div', undefined, 'office-preview');
 if (extension === 'docx') {
  appendParagraphs(preview, await readPart('word/document.xml'), 450);
 } else if (extension === 'pptx') {
  const slides = await documentParts(readPart, 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels', 'sldId', 'ppt/slides');
  for (const [index, slide] of slides.slice(0, 35).entries()) {
   preview.append(element('h3', t('שקופית ') + (index + 1)));
   appendParagraphs(preview, await readPart(slide.path), 60);
  }
 } else {
  const sheets = await documentParts(readPart, 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'sheet', 'xl/worksheets');
  const strings = tags(await readPart('xl/sharedStrings.xml'), 'si').map(officeText);
  for (const sheet of sheets.slice(0, 8)) {
   preview.append(element('h3', sheet.name));
   appendSheet(preview, await readPart(sheet.path), strings);
  }
 }
 return preview.childElementCount ? preview : null;
}

async function displayMaterial(material) {
 const dialog = $('material-reader');
 previewRequest?.abort();
 const task = new AbortController();
 previewRequest = task;
 $('preview-title').textContent = material.title;
 const file = '/file/' + material.id;
 $('preview-download').href = resourceUrl(file);
 $('preview-direct').href = resourceUrl(file + '?view=1');
 $('preview-direct').hidden = material.ext !== 'pdf';
 const content = $('preview-content');
 content.replaceChildren();
 if (!dialog.open) dialog.showModal();
 if (imagePreviews.has(material.ext)) {
  const image = element('img');
  image.alt = material.title;
  image.src = resourceUrl(file + '?view=1');
  image.onerror = () => image.replaceWith(element('p', t('לא ניתן להציג תצוגה מקדימה לקובץ הזה.')));
  content.append(image);
  return;
 }
 if (material.ext === 'pdf') {
  if (navigator.pdfViewerEnabled !== false) {
   const frame = element('iframe');
   frame.title = material.title;
   frame.src = resourceUrl(file + '?view=1');
   content.append(frame);
  } else content.append(element('p', t('אפשר לפתוח את ה־PDF בלשונית נפרדת.')));
  return;
 }
 content.append(element('p', t('טוען תצוגה מקדימה…')));
 try {
  const response = await fetch(resourceUrl(file), {signal: task.signal});
  if (!response.ok) throw Error('File unavailable');
  let preview;
  if (material.ext === 'txt') {
   preview = element('pre', (await response.text()).slice(0, 180000));
   preview.dir = 'auto';
  } else if (officeExtensions.has(material.ext)) {
   preview = await officePreview(material.ext, await response.arrayBuffer());
  }
  if (!task.signal.aborted) {
   content.replaceChildren();
   if (preview && officeExtensions.has(material.ext)) {
    content.append(element('p', t('תצוגה בסיסית של טקסט ונתונים. לקובץ המלא, לחצו על הורדה.'), 'hint'));
   }
   content.append(preview || element('p', t('לא ניתן להציג תצוגה מקדימה לקובץ הזה.')));
  }
 } catch {
  if (!task.signal.aborted) content.replaceChildren(element('p', t('לא ניתן להציג תצוגה מקדימה לקובץ הזה.')));
 }
}

function bindMaterialPreview() {
 const dialog = $('material-reader');
 $('preview-close').onclick = () => dialog.close();
 dialog.addEventListener('close', () => {
  previewRequest?.abort();
  $('preview-content').replaceChildren();
 });
}
