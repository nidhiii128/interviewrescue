# FrostPrep

**Interview in a few days, in the middle of winter? Upload your resume and know exactly what to study, hour by hour.**

Live: https://43-204-232-124.sslip.io · [How it works](https://43-204-232-124.sslip.io/about.html)

![FrostPrep landing page](docs/landing.jpg)

## The problem
Placement season falls in the coldest weeks of the year. Students often get only a few days' notice, and
lose the first one deciding where to start.

## What it does
1. **Reads your resume** and finds your projects, experience and skills. You can add anything it missed.
2. **Plans your hours.** Give the exact interview time and your daily hours. It ranks topics and builds a
   timetable with breaks and catch-up time, which moves when you run late.
3. **Teaches each topic** in its own tab: a step-by-step lesson, 25 commonly asked questions with answers,
   follow-up questions and links.
4. **Blanket Mode** practises with you by voice. It reads a question aloud, waits while you answer, then reads
   the answer, so your hands stay warm.
5. **Book a real interviewer** for a set time. They get your chosen topics, and your resume if you share it, before the call.

## Where AWS fits
| Service | What it does here |
|---|---|
| **Amazon EC2** (Mumbai) | Runs the app and its database, with HTTPS through Caddy |
| **Amazon Polly** | Speaks the questions and answers in Blanket Mode (`server/polly.js`) |
| **IAM role** | Lets the server call Polly with no AWS keys stored in the code or on the server |

Each clip is saved, so it is paid for once. If Polly is unreachable, the browser's own voice takes over.
Setup steps: [deploy/AWS.md](deploy/AWS.md).

```
Browser (React) --HTTPS--> EC2: Caddy -> Express API -> SQLite
                                              |-> Amazon Polly   (voice)
                                              |-> Google Gemini  (reads resume, writes lessons)
```

Lessons and answers are written by AI, so check anything important.

## Try it
Open the live link, create an account with your email, enter the code you receive, upload a resume (or try the sample) and make a
plan. Tap **Use free**, press **Start** on a block, then **Start Blanket Mode**.

## Run it
Needs Node 22.5 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:3000. Run the tests with `npm test`.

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
- `server/ai.js` - AI prompts; `server/polly.js` - voice; `server/gemini.js`, `server/bedrock.js` - AI providers; `server/offline.js` - basic mode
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
The live app uses **Google Gemini**: set `GEMINI_API_KEY` in `.env`. The code also supports Amazon Bedrock
(`USE_BEDROCK=1`, with the server's IAM role) and Claude (`ANTHROPIC_API_KEY`). Resume and job description text
is sent to the chosen provider. With none of these, the app uses built-in templates.

Use a paid Gemini tier before real students sign up, so their resumes are not used to improve Google's products.

## Moving timetable
- **Start** and **Finish** record real times; the blocks after them shift to match.
- Finished blocks stay, also after editing topics, and are not planned again.
- "I'm late" plans the time left from now. Blocks can be 45/10, 25/5 or 50/10 minutes.
- In the free view, buttons only mark blocks; moving the timetable is part of the unlock.

## Features
- **Mock interview:** 3 per interview. AI mode grades answers; basic mode shows key points to score yourself.
- **Interviewers:** people apply under **Interviewers**, and an admin approves them. They add the hours they are free,
  which are split into sessions. A student books one, ticks the topics to cover (weak areas are ticked already) and can
  share their resume. The interviewer gets an interview kit: topics, questions with answers, the note, and the resume
  if it was shared. Afterwards they send feedback. Both get an email when a session is booked, and it shows
  in the interview calendar with a reminder and an **Add to Google Calendar** link.
- **Paid sessions:** go through Razorpay and need its keys. The meeting link shows only after payment. An unpaid time is
  held for 15 minutes. With `rzp_test_` keys the page says that no real money moves.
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
