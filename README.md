# Interview Rescue

"Interview in 2 days? Upload your resume and know exactly what to study, hour by hour."

## Run it
Needs Node 22.5 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:3000. Run the tests with `npm test`.

## Modes
- **Basic mode (default):** finds skills from a built-in list and shows template notes. Free.
- **AI mode:** copy `.env.example` to `.env` and add `ANTHROPIC_API_KEY`. Claude reads the resume
  and job description and writes the notes. Each plan costs money, so check usage after your first few.
  Resume and job description text is sent to the API.

## AWS
Runs on one EC2 server with HTTPS: see [deploy/AWS.md](deploy/AWS.md).

## Docker
```
docker build -t interview-rescue .
docker run -p 3000:3000 -v rescue-data:/data interview-rescue
```
Add `--env-file .env` for AI mode.

## How the schedule works
1. Each topic scores: introduction first; projects and experience 10, skills 4, others 3; +4 if in the
   job description; +1.5 for each confidence step below 5.
2. 45-minute blocks with 10-minute breaks fill your free hours, ending 1 hour before the interview.
3. About 20% of blocks are kept free for catch-up, and the last study block is revision.
4. Every topic gets one block in rank order before any topic gets a second.
5. A missed block moves to catch-up time; if none is left it replaces a lower-ranked topic, or is dropped.

## Code map
- `server/scheduler.js` - scheduling rules (no AI)
- `server/ai.js` - AI prompts; `server/bedrock.js` - Amazon Bedrock; `server/offline.js` - basic mode
- `server/app.js`, `server/routes/` - API; `server/auth.js` - JWT; `server/db.js` - SQLite tables
- `web/src/` - React screens

## Login and security
- JWT in httpOnly, SameSite=Strict cookies: a 15-minute access token and a 7-day refresh token.
- Refresh tokens rotate. Reusing an old one ends every session.
- Changing the password logs out other devices. Passwords are hashed with scrypt.
- Login, signup, plan building, mocks, bookings and reports are rate limited.

## Email verification and Google sign-in
- **Email code:** put `SMTP_*` values in `.env`. For Gmail, use an "app password" from your Google account.
  Without them, development shows the code on screen, which verifies nothing. Production refuses email signup instead.
- **Google:** in console.cloud.google.com create an OAuth client ID of type "Web application". Add
  `http://localhost` and `http://localhost:3000` as authorised JavaScript origins (later your real domain),
  then set `GOOGLE_CLIENT_ID` in `.env` and restart.

## AI
- **Amazon Bedrock (used on AWS):** set `USE_BEDROCK=1`. Amazon Nova 2 Lite reads the resume and job
  description, writes the notes and grades mock answers. On EC2 it uses the server's IAM role, so there is
  no key to store. The global profile may process text in an AWS region outside India.
- Otherwise set `GEMINI_API_KEY` in `.env` (free tier) or `ANTHROPIC_API_KEY` (paid).

With none of these, the app uses templates.
Use a paid Gemini tier before real students sign up, so their resumes are not used to improve Google's products.

## Moving timetable
- **Start** and **Finish** record real times; the blocks after them shift to match.
- Finished blocks stay, also after editing topics, and are not planned again.
- "I'm late" plans the time left from now. Blocks can be 45/10, 25/5 or 50/10 minutes.
- In the free view, buttons only mark blocks; moving the timetable is part of the unlock.

## Features
- **Mock interview:** 3 per interview. AI mode grades answers; basic mode shows key points to score yourself.
- **Mentors:** an admin adds real mentors, students request a slot, the admin replies. Mentor fees are not collected in the app.
- **Admin:** sign up, then run `npm run make-admin -- you@example.com` to see users, plans, revenue and reports.
- **Plans:** each interview offers **Free** and **Premium ₹50**, side by side.
  While developing, Free unlocks everything with no payment so you can test. Set `FREE_TESTING=0` before launch;
  Free then means one plan with key points only.
- **Payments:** create a Razorpay account, switch the dashboard to Test Mode, generate API keys and put them in `.env`,
  then restart. Real payments need live keys after Razorpay approves your account.

## Before real users
- Put it behind HTTPS, set `NODE_ENV=production` and a `JWT_SECRET`.
- Back up the database and publish a privacy policy and refund policy.
- Add a Razorpay webhook, so a payment still unlocks if the browser closes too early.
- Not built: forgotten-password emails.
