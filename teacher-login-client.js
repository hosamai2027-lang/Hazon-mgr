let teacherLoginAddress = '';
let teacherLoginNotice = '';
let teacherLoginBusy = false;

function renderTeacherLogin() {
 const connected = Boolean(state?.teacherEmailLogin);
 $('teacher-email-login').hidden = schoolAccountEntry;
 $('teacher-code-request').hidden = Boolean(teacherLoginAddress);
 $('teacher-code-verify').hidden = !teacherLoginAddress;
 $('teacher-send-code').disabled = !connected || teacherLoginBusy;
 $('teacher-confirm-code').disabled = teacherLoginBusy;
 $('teacher-resend').disabled = teacherLoginBusy;
 $('teacher-change-email').disabled = teacherLoginBusy;
 const unavailable = state && !connected ? 'שליחת הקודים במייל עדיין אינה מחוברת.' : '';
 $('teacher-email-status').textContent = t(teacherLoginNotice || unavailable);
}

async function requestTeacherLoginCode(email) {
 if (teacherLoginBusy) return;
 teacherLoginBusy = true;
 teacherLoginNotice = '';
 renderTeacherLogin();
 try {
  await request('/api/teacher/request-code', 'POST', JSON.stringify({email}));
  teacherLoginAddress = email;
  $('teacher-login-code').value = '';
  teacherLoginNotice = 'אם כתובת המייל אושרה, יישלח אליה קוד כניסה.';
 } catch (error) {
  teacherLoginNotice = error.message;
 } finally {
  teacherLoginBusy = false;
  renderTeacherLogin();
  if (teacherLoginAddress) $('teacher-login-code').focus();
 }
}

function bindTeacherLogin() {
 $('teacher-code-request').onsubmit = event => {
  event.preventDefault();
  if (event.currentTarget.reportValidity()) requestTeacherLoginCode($('teacher-login-email').value.trim());
 };
 $('teacher-resend').onclick = () => requestTeacherLoginCode(teacherLoginAddress);
 $('teacher-change-email').onclick = () => {
  teacherLoginAddress = '';
  teacherLoginNotice = '';
  renderTeacherLogin();
  $('teacher-login-email').focus();
 };
 $('teacher-code-verify').onsubmit = async event => {
  event.preventDefault();
  if (teacherLoginBusy) return;
  teacherLoginBusy = true;
  teacherLoginNotice = '';
  renderTeacherLogin();
  try {
   await request('/api/teacher/verify', 'POST', JSON.stringify({email:teacherLoginAddress,code:$('teacher-login-code').value}));
   await refresh();
   if (!state.teacherEmailSession) throw Error('הדפדפן לא שמר את ההתחברות. נסו להיכנס שוב.');
   focusSection(wellnessRoute ? 'upload' : 'staff');
  } catch (error) {
   teacherLoginNotice = error.message;
  } finally {
   teacherLoginBusy = false;
   $('teacher-login-code').value = '';
   renderTeacherLogin();
  }
 };
 $('teacher-cookie-signout').onclick = async () => {
  try {
   await request('/api/teacher/logout', 'POST');
   sessionStorage.removeItem('hazon-activity-session');
   location.assign('/');
  } catch (error) {
   $('msg').textContent = t(error.message);
  }
 };
}

