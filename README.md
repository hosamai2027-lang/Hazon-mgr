# Sites Worker ESM starter

Use this starter for a static microsite, click counter, or simple internal UI whose state is browser-scoped. It has no dependencies and needs no install.

Edit `worker/index.js`, then publish through the Sites hosting workflow with this starter's build and validation in `commands`.

The build copies only `worker/index.js` and `.openai/hosting.json`. Do not add standalone asset files. Embed any essential raster bytes in `worker/index.js` and serve or reference them as a data URL.

Pass these argument arrays as `commands`:

```json
[
  ["bash", "scripts/build.sh"],
  ["node", "scripts/validate-artifact.mjs"]
]
```

The deterministic build produces:

```text
dist/
├── .openai/
│   └── hosting.json
└── server/
    └── index.js
```

## Staff invitation email

Set `RESEND_API_KEY` as a runtime secret and `STAFF_EMAIL_FROM` to a sender
from a verified Resend domain, then redeploy. The admin invitation form sends
a six-digit code to the staff member's registered address. The staff member
signs in with that address to activate the invitation. Without an email
connection, the form creates a code and a draft for manual delivery.

## Teacher sign-in by email

Set `TEACHER_EMAIL_FROM` to the school's Gmail address. Add `GMAIL_CLIENT_ID`,
`GMAIL_CLIENT_SECRET`, and `GMAIL_REFRESH_TOKEN` for that mailbox using Google's
offline OAuth access and the `https://www.googleapis.com/auth/gmail.send` scope.
Store the client secret and refresh token as runtime secrets. Also set a random
`TEACHER_LOGIN_SECRET` of at least 32 characters and a secret
`TEACHER_EMAIL_ALLOWLIST` containing approved teacher addresses separated by commas,
spaces, or semicolons, then redeploy. Only those addresses can request codes; an
approved address is granted the teacher role automatically. The administrator
continues to use the existing account sign-in.

`dist/server/index.js` is an ES module with a default export containing `fetch(request, env, ctx)`. Edit `worker/index.js`, not the generated file under `dist/`.
