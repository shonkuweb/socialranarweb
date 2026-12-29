# Social Ranar Web

Lightweight Node.js server hosting the Social Ranar waitlist (with Resend email delivery) and Google Play compliance pages (`com.socialranar.app`).

## Routes
- `/` — Landing page
- `/waitlist` — Early access waitlist signup (saves to `/data/waitlist.jsonl` and emails the Google Play internal testing link via Resend)
- `/privacy` — Privacy Policy
- `/delete-account` — Account & Data Deletion instructions
- `/child-safety` — Child Safety & CSAE Prevention Standards
- `POST /api/waitlist` — Saves signup and sends invite email
- `GET /api/waitlist` — Lists signups (requires `Authorization: Bearer $ADMIN_TOKEN`)
- `GET /health` — Health check

## Environment Variables
- `RESEND_API_KEY` — Resend API key for sending waitlist invite emails
- `FROM_EMAIL` — Sender address (default: `Social Ranar <noreply@socialranar.com>`)
- `INTERNAL_TEST_URL` — Google Play internal testing link (default: `https://play.google.com/apps/internaltest/4701511001749571602`)
- `NOTIFY_EMAIL` — Optional team email notified on each new signup
- `ADMIN_TOKEN` — Optional bearer token enabling `GET /api/waitlist`
