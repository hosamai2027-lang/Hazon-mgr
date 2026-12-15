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
    if (+date === +current) {
     label.setAttribute('aria-current', 'date');
     label.title = t('היום');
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

function bindSchoolOverview() {
 $('calendar-prev').onclick = () => moveSchoolCalendar(-1);
 $('calendar-next').onclick = () => moveSchoolCalendar(1);
 $('calendar-today').onclick = () => {
  calendarMonth = null;
  renderSchoolCalendar();
  $('calendar-month').focus({preventScroll: true});
 };
 $('weather-retry').onclick = loadSchoolWeather;
}
