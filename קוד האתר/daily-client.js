const schoolTimeZone = catalog.location.timeZone;
const schoolDateFormat = new Intl.DateTimeFormat('en', {
 timeZone: schoolTimeZone, year: 'numeric', month: 'numeric', day: 'numeric'
});
const weatherConditions = [
 [[0], 'בהיר', '☀️', '🌙'],
 [[1, 2], 'מעונן חלקית', '⛅'],
 [[3], 'מעונן', '☁️'],
 [[45, 48], 'ערפל', '🌫️'],
 [[51, 53, 55, 56, 57], 'טפטוף', '🌦️'],
 [[61, 63, 65, 66, 67, 80, 81, 82], 'גשם', '🌧️'],
 [[71, 73, 75, 77, 85, 86], 'שלג', '🌨️'],
 [[95, 96, 97, 99], 'סופות רעמים', '⛈️']
];
let calendarMonth = null;
let localWeather = null;
let weatherStatus = '';

function schoolDate() {
 const parts = Object.fromEntries(schoolDateFormat.formatToParts(new Date()).map(part => [part.type, part.value]));
 return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

function dailyLocale() {
 return language === 'ar' ? 'ar' : 'he-IL';
}

function renderSchoolCalendar() {
 const current = schoolDate();
 const visible = calendarMonth ?? current;
 const year = visible.getUTCFullYear();
 const month = visible.getUTCMonth();
 const firstDate = new Date(Date.UTC(year, month, 1));
 const formatter = options => new Intl.DateTimeFormat(dailyLocale(), {
  ...options, calendar: 'gregory', timeZone: 'UTC'
 });
 $('calendar-month').textContent = formatter({month: 'long', year: 'numeric'}).format(firstDate);
 $('calendar-today').disabled = year === current.getUTCFullYear() && month === current.getUTCMonth();

 const weekdays = formatter({weekday: 'narrow'});
 const fullWeekdays = formatter({weekday: 'long'});
 $('calendar-weekdays').replaceChildren(...Array.from({length: 7}, (_, index) => {
  const date = new Date(Date.UTC(2024, 0, 7 + index));
  const day = element('th', weekdays.format(date));
  day.scope = 'col';
  day.setAttribute('aria-label', fullWeekdays.format(date));
  day.title = fullWeekdays.format(date);
  return day;
 }));

 const colors = {coral:'#ef4444',blue:'#bee2ff',green:'#c3e7c8',gold:'#ffe59e'};
 const entries = (state?.calendarItems ?? []).filter(item=>item.date.startsWith(firstDate.toISOString().slice(0,7))).sort((a,b)=>a.date.localeCompare(b.date));
 const describe = item => item.kind === 'closed' ? [t('אין לימודים'),item.title].filter(Boolean).join(' · ') : item.title;
 const canManageCalendar = Boolean(state?.admin && tab === 'staff');
 $('calendar-manager').hidden = !canManageCalendar;
 $('calendar-editor').hidden = !canManageCalendar;
 $('calendar-items').replaceChildren(...entries.filter(item=>item.kind!=='closed').map(item=>{
  const row = element('li',formatter({day:'numeric',month:'short'}).format(new Date(item.date))+' · '+describe(item));
  row.style.borderInlineStart = '5px solid '+colors[item.color];
  row.style.paddingInlineStart = '6px';
  return row;
 }));
 const managedEntries = canManageCalendar ? [...(state?.calendarItems ?? [])].sort((a,b)=>a.date.localeCompare(b.date)) : [];
 $('calendar-manager-items').replaceChildren(...managedEntries.map(item=>{
  const row = element('li',item.date+' · '+describe(item));
  row.style.borderInlineStart = '5px solid '+colors[item.color];
  row.style.paddingInlineStart = '6px';
  const remove = element('button',t('מחיקה'));
  remove.onclick = ()=>saveCalendarEntry({remove:item.id});
  const edit = element('button',t('עריכה'));
  edit.onclick = ()=>openCalendarEdit(item);
  const buttons = element('div');
  buttons.append(edit,remove);
  row.append(buttons);
  return row;
 }));
 const weeks = document.createDocumentFragment();
 const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
 const dayNumbers = new Intl.NumberFormat(dailyLocale());
 for (let firstDay = 1 - firstDate.getUTCDay(); firstDay <= lastDay; firstDay += 7) {
  const week = element('tr');
  for (let day = firstDay; day < firstDay + 7; day++) {
   const cell = element('td');
   if (day >= 1 && day <= lastDay) {
    const date = new Date(Date.UTC(year, month, day));
    const label = element('time', dayNumbers.format(day));
    label.dateTime = date.toISOString().slice(0, 10);
    const weekendClosed = date.getUTCDay() === 0 || date.getUTCDay() === 5;
    if (weekendClosed) label.classList.add('weekend-closed');
    if (+date === +current) {
     label.setAttribute('aria-current', 'date');
     label.title = t('היום');
    }
    const marks = entries.filter(item=>item.date===label.dateTime);
    if(marks.length || weekendClosed){
     const mark = marks.find(item=>item.kind==='closed') ?? marks[0];
     label.classList.add('marked');
     label.style.setProperty('--day-color',weekendClosed || mark?.kind==='closed' ? colors.coral : colors[mark.color]);
     label.title = [...(weekendClosed && !marks.some(item=>item.kind==='closed') ? [t('אין לימודים')] : []),...marks.map(describe)].join(' · ');
     label.setAttribute('aria-label',label.dateTime+' · '+label.title);
    }
    cell.append(label);
   }
   week.append(cell);
  }
  weeks.append(week);
 }
 $('calendar-dates').replaceChildren(weeks);
}

function moveSchoolCalendar(step) {
 const visible = calendarMonth ?? schoolDate();
 calendarMonth = new Date(Date.UTC(visible.getUTCFullYear(), visible.getUTCMonth() + step, 1));
 renderSchoolCalendar();
}

function renderSchoolWeather() {
 $('weather-status').textContent = t(weatherStatus);
 $('weather-retry').hidden = weatherStatus !== 'מזג האוויר אינו זמין כרגע.';
 $('weather-values').hidden = !localWeather;
 if (!localWeather) return;
 const {temperature, code, time, high, low, isDay} = localWeather;
 const [, description, dayIcon, nightIcon] = weatherConditions.find(([codes]) => codes.includes(code))
  ?? [[], 'תנאי מזג אוויר', '🌡️'];
 const numbers = new Intl.NumberFormat(dailyLocale(), {maximumFractionDigits: 0});
 const degrees = value => numbers.format(Math.round(value)) + '°';
 $('weather-icon').textContent = isDay ? dayIcon : nightIcon ?? dayIcon;
 $('weather-condition').textContent = t(description);
 $('weather-temperature').textContent = degrees(temperature);
 $('weather-high').textContent = degrees(high);
 $('weather-low').textContent = degrees(low);
 const updated = new Date(time * 1000);
 const updatedLabel = $('weather-time');
 updatedLabel.dateTime = updated.toISOString();
 updatedLabel.textContent = new Intl.DateTimeFormat(dailyLocale(), {
  timeZone: schoolTimeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
 }).format(updated);
}

async function fetchSchoolWeather() {
 const {latitude, longitude, timeZone} = catalog.location;
 const parameters = new URLSearchParams({
  latitude: String(latitude),
  longitude: String(longitude),
  current: 'temperature_2m,weather_code,is_day',
  daily: 'temperature_2m_max,temperature_2m_min',
  timeformat: 'unixtime',
  timezone: timeZone,
  forecast_days: '1'
 });
 const response = await fetch('https://api.open-meteo.com/v1/forecast?' + parameters, {
  signal: AbortSignal.timeout(6000),
  credentials: 'omit',
  referrerPolicy: 'no-referrer'
 });
 if (!response.ok) throw new Error('Forecast request failed');
 const {current, daily} = await response.json();
 const temperature = current?.temperature_2m;
 const code = current?.weather_code;
 const time = current?.time;
 const high = daily?.temperature_2m_max?.[0];
 const low = daily?.temperature_2m_min?.[0];
 if (![temperature, code, time, high, low].every(Number.isFinite)) throw new Error('Incomplete forecast');
 return {temperature, code, time, high, low, isDay: current.is_day === 1};
}

async function loadSchoolWeather() {
 weatherStatus = 'טוען מזג אוויר…';
 renderSchoolWeather();
 try {
  localWeather = await fetchSchoolWeather();
  weatherStatus = '';
 } catch {
  weatherStatus = 'מזג האוויר אינו זמין כרגע.';
 }
 renderSchoolWeather();
}

function renderSchoolOverview() {
 $('school-overview').hidden = tab !== 'library';
 if (tab === 'library' && !localWeather && !weatherStatus) loadSchoolWeather();
}

function openCalendarEdit(item) {
 const form = $('calendar-entry');
 form.reset();
 for(const key of ['id','date','kind','color','title']) form.elements.namedItem(key).value=item?.[key] ?? form.elements.namedItem(key).value;
 form.elements.namedItem('id').value=item?.id ?? '';
 form.elements.title.required=form.elements.kind.value==='event';
 $('calendar-editor').querySelector('summary').textContent=t(item?'עריכת אירוע':'הוספה ללוח השנה');
 $('calendar-cancel').hidden=!item;
 $('calendar-editor').open=Boolean(item);
 if(item) form.elements.date.focus();
}
async function saveCalendarEntry(data) {
 try {
  await request('/api/calendar','POST',JSON.stringify(data));
  if(data.date) calendarMonth = new Date(data.date);
  if(data.date || data.remove === $('calendar-entry').elements.namedItem('id').value) openCalendarEdit(null);
  await refresh();
  $('calendar-status').textContent=t('לוח השנה עודכן');
 } catch(error){$('calendar-status').textContent=t(error.message)}
}
function bindSchoolOverview() {
 const form=$('calendar-entry');
 $('calendar-cancel').onclick=()=>openCalendarEdit(null);
 form.elements.kind.onchange=()=>{form.elements.title.required=form.elements.kind.value==='event'};
 form.onsubmit=async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  button.disabled=true;
  try{await saveCalendarEntry(Object.fromEntries(new FormData(form)))}finally{button.disabled=false}
 };
 $('calendar-prev').onclick = () => moveSchoolCalendar(-1);
 $('calendar-next').onclick = () => moveSchoolCalendar(1);
 $('calendar-today').onclick = () => {
  calendarMonth = null;
  renderSchoolCalendar();
  $('calendar-month').focus({preventScroll: true});
 };
 $('weather-retry').onclick = loadSchoolWeather;
}
