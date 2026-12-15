# פרסום מפתן חזון
## העלאה ל־GitHub ול־Vercel
חלצו את ה־ZIP. במאגר בחרו Add file ואז Upload files וגררו את התוכן שבתיקייה. ודאו ש־package.json ו־vercel.json מופיעים בשורש המאגר. מומלץ לשמור בענף חדש, לבדוק את ה־Preview ואז למזג לענף שמחובר ל־Production.
ב־Vercel בחרו Framework Preset מסוג Other ואת שורש המאגר בתור Root Directory. בטלו דריסות ידניות של פקודת הבנייה ותיקיית הפלט. הבנייה מפעילה npm run build ומייצרת פלט Vercel בתיקייה .vercel/output. דף הבית יכול להיבנות גם לפני חיבור האחסון.

## חיבור קבצים קבועים
1. בחשבון Cloudflare הפעילו R2 וצרו דלי פרטי בשם hazon-school-files. הקוד קורא וכותב אליו באמצעות הקישור BUCKET שבקובץ wrangler.json. פרסום חוזר של האתר משתמש באותו דלי. העברת חומרים משרת אחר מחייבת ייצוא וייבוא של התוכן והמטא־נתונים.
2. ממחשב עם Node.js ו־npm, פתחו מסוף בתיקייה שחילצתם והריצו npx wrangler@4 login ואז npx wrangler@4 deploy. העתיקו את כתובת ה־HTTPS של ה־Worker.
3. ב־Vercel תחת Settings → Environment Variables הוסיפו SCHOOL_API_ORIGIN שערכו כתובת ה־Worker. בחרו Production ובצעו Redeploy. הכתובת נקבעת בזמן הבנייה.
4. בהגדרות ה־Worker ב־Cloudflare תחת Variables and Secrets הגדירו PUBLIC_ORIGIN לכתובת הייצור המדויקת של האתר ב־Vercel כולל https וללא לוכסן בסוף. שמרו ופרסמו את הגדרות ה־Worker. ל־Preview שצריך לאפשר כתיבה השתמשו ב־Worker ובדלי נפרדים עם כתובת Preview קבועה.

## כניסת צוות בקוד למייל
בהגדרות ה־Worker הגדירו ADMIN_EMAIL למייל המנהל ו־TEACHER_EMAIL_FROM למייל השולח. עבור חשבון Gmail של בית הספר צריך להפעיל את Gmail API ב־Google Cloud ולהעניק לשולח הרשאת OAuth מסוג gmail.send וגישה offline. הזינו בתור Secrets את GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN ו־TEACHER_LOGIN_SECRET (מחרוזת אקראית של 32 תווים לפחות). שמרו את הערכים רק בהגדרות השרת.
המנהל נכנס דרך כניסת המורים עם קוד למייל המנהל, ובטופס הרשאה לאיש צוות מאשר כתובת ותפקיד. כל מורה מבקש קוד לכתובת שאושרה. תלמידים יכולים לצפות ולהוריד.
## בדיקה לאחר החיבור
פתחו /api/state בכתובת Vercel. בתגובה לתלמיד צפוי signed בערך false. היכנסו כמורה מאושר והעלו קובץ ניסיון, פתחו אותו בחלון פרטי ובדקו שניתן להוריד אותו גם לאחר Redeploy.
