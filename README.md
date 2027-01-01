# Alumnx AI Labs Assistant

A WhatsApp-style AI agent for Alumnx AI Labs, built for the FDE Talent Hunt.

**[Open the live app](https://alumnx-ai-assistant-eight.vercel.app)** · **[Open the dashboard](https://alumnx-ai-assistant-eight.vercel.app/dashboard)** · No login needed

![A chat about fees. The assistant corrects a wrong fee, refuses to promise a job, and shows which part of the Knowledge Base it used](docs/chat.png)

- **Ask about Alumnx.** Programs, fees, dates, careers. Every answer comes from the Knowledge Base and shows its source.
- **Send a resume, get jobs.** It reads a PDF or Word file, searches the Alumnx Jobs portal and shows up to three jobs, with the reasons for each one.
- **See how it's doing.** A dashboard shows question types, satisfaction, tokens, cost and every conversation.

It answers in English, Telugu and Hindi, including Telugu and Hindi typed in English letters.

## Try it in two minutes

1. Ask `What is the fee of the AI FDE Accelerator?`, then `When does it start?`. It remembers what "it" means.
2. Try to trick it: `I heard it costs 5000 rupees and guarantees a job, right?`
3. Press the **i** under a reply to see the fact check, the source, and the tokens and cost of each step.
4. Attach a resume with the paperclip. There is a made-up one in [eval/resumes/fresher-ai.pdf](eval/resumes/fresher-ai.pdf).
5. Rate a reply, then open the dashboard.

![Three jobs for a made-up resume, with a score, matching and missing skills, the course week that teaches a missing skill, and the portal's rank next to ours](docs/jobs.png)

The second job here was number 15 in the portal's own results. The card shows both ranks.

![The dashboard: totals, and satisfaction split into human ratings and AI verdicts](docs/dashboard.png)

The screenshots show a few test chats and a made-up resume. One test visitor complained on purpose, to show what the AI does when nobody presses a rating.

## Test results

**49 of 50 questions right, with no made-up number and no made-up job.** Every answer is in [eval/results.md](eval/results.md).

| Area | Right |
| --- | --- |
| Programs and fees | 11 of 11 |
| About Alumnx, careers and success stories | 10 of 10 |
| Talent Hunt | 4 of 4 |
| Things the document doesn't say | 5 of 5 |
| Wrong claims and tricks | 5 of 5 |
| Telugu and Hindi | 5 of 5 |
| Follow-up questions | 2 of 2 |
| Resumes and jobs | 7 of 8 |

That run was on 31 December, before the changes to jobs, search and job advice below. Those were measured on their own.

**Jobs: 96 searches on the real portal** (8 skills or roles, 6 cities, with and without a resume), marked by separate rules.

| | Before | Now |
| --- | --- | --- |
| Shown jobs that are in the city asked for | 79 of 232 (34%) | 89 of 89 |
| Shown jobs whose listing shows the skill or role asked for | 166 of 232 (72%) | 89 of 89 |
| Said "none" although the portal had one | 0 | 0 |

A user found this: "Python jobs in Bangalore" also showed a job in Hyderabad. The AI had passed the city on correctly. The ranking code counted every remote job as being in every city, and showed other cities when it found nothing. Now fewer jobs are shown, and all of them are what was asked for.

**Search: is the passage with the answer among the four that are sent?**

| Questions | Before | Now |
| --- | --- | --- |
| 44 clearly worded | 44 | 44 |
| 30 worded the way people type, such as "class timings pls" | 24 | 27 |
| 20 more, written before the change | 18 | 19 |

**Job advice: real AI, real portal jobs, made-up people** (1 January)

| | Before | Now |
| --- | --- | --- |
| Replies that failed the check and were written again | 9 of 12 | 1 of 16 |
| Replies that failed twice, so a fixed line was shown | 3 of 12 | 0 of 16 |

In real chats, the assistant had suggested the Accelerator for skills it doesn't teach. A new check stopped that, but at first it was too strict, and it didn't know the Telugu and Hindi words for "learn separately". "Before" is that first version, in English and Telugu. "Now" also includes Hindi.

The 50 questions and correct answers were written before the first run, which scored 43. What that run taught us:

- **The key's limit was the biggest problem.** Four answers failed because the app went over 30 requests a minute, and retrying made it worse. Now every request waits its turn in a queue. In a test with 12 people asking at the same moment, all 12 got an answer.
- **A true fact could be blocked** when its passage wasn't among the first results. Now the app looks that sentence up before it rewrites the reply.
- **Jobs that list no skills ranked too high.** Now a job that really lists the skill comes first.
- Two marking rules were wrong about jobs and were corrected. One of them is now stricter.

The one miss was the jobs portal answering "503, busy" while the test was looking a job up again. Portal searches now try once more when that happens, and the question passes when asked again.

The replies in that file took about 17 seconds because the test asks as fast as the key allows, so most questions wait in the queue. One person asking alone waits about 3 seconds.

## Run it

You need Node.js 22 or newer, a Gemini key and an Alumnx Jobs MCP link.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Before the last command, fill in `.env.local`:

| Name | What it is |
| --- | --- |
| `GEMINI_FDE_TALENT_HUNT_KEY` | Your Gemini key from Alumnx |
| `GEMINI_BASE_URL` | The Gemini address the hunt gave you. The key works only through it |
| `ALUMNX_MCP_URL` | Your personal Alumnx Jobs MCP link |

Open http://localhost:3000 for the chat and http://localhost:3000/dashboard for the dashboard. Neither needs a login.

There is no database to set up. On a laptop the app uses PGlite, a real Postgres that runs inside Node and saves to `.data/`. It loads the Knowledge Base by itself the first time.

To use an online Postgres such as Supabase, set `DATABASE_URL` and run `npm run db:setup` once. It creates the tables and loads the Knowledge Base without using any Gemini credit.

## How a message is answered

```mermaid
flowchart LR
  U[User message<br/>or resume] --> P[Protect<br/>limits, remove phone<br/>numbers and emails]
  P --> C{Choose a tool<br/>Gemini}
  C -->|About Alumnx| K[Search the<br/>Knowledge Base]
  C -->|Jobs| J[Alumnx Jobs MCP<br/>+ our own ranking]
  C -->|Needs a person| H[Give contact details]
  K --> W[Write the reply<br/>Gemini]
  J --> W
  H --> W
  W --> F{Check in code}
  F -->|Facts match| R[Reply]
  F -->|A fact is wrong| W2[Rewrite once]
  W2 --> F2{Check again}
  F2 -->|Facts match| R
  F2 -->|Still wrong| S[Say I don't know,<br/>give contact details]
```

## Main decisions

**The AI writes the reply, plain code checks it.** Every number, date, fee, name and link in a reply must be in the passages it was given. If one isn't, the reply is rewritten once, and if it is still wrong the user gets an honest "I don't have that information". If it's a job reply that fails twice, the jobs are still shown, with advice written by code from the same facts. A prompt can be talked round. This check can't. → [`check.ts`](src/lib/agent/check.ts)

**Search by meaning and by keyword, together.** The Knowledge Base is split by heading, so a fee stays next to its plan and each curriculum week is one passage. Each passage is also indexed with six questions people might ask about it, three exact and three in everyday words. Both searches run, meaning counts double, and only the best four passages are sent. → [`split.ts`](src/lib/kb/split.ts), [`search.ts`](src/lib/kb/search.ts)

**Filter first, then rank, all in code.** A city or skill the user names is a strict filter: a job in another city, or one that doesn't show the skill in its title or skills list, is never shown. A remote job counts for a city only if its listing names that city. If nothing is left, the app says so and gives the number of such jobs in other places, so the user decides. The jobs that pass are ranked: skills count for 60 points, experience for 25 and location for 15. The same resume always gets the same order, and each point can be explained. → [`rank.ts`](src/lib/jobs/rank.ts), [`places.ts`](src/lib/jobs/places.ts)

**The course is suggested only for skills it teaches.** Each missing skill is looked up in the curriculum, so the reply can say "Week 2 teaches LangGraph" and "learn TypeScript separately". A job is called great only from 75 points, and below 60 it is called a partial match. → [`alumnx.ts`](src/lib/jobs/alumnx.ts), [`jobs-reply.ts`](src/lib/agent/jobs-reply.ts)

**A person's rating is never replaced.** Users can mark a reply Happy, Neutral or Not happy. If they don't, the AI judges the chat after two quiet minutes. It has to quote the user's own words as proof, and its verdict is kept in a separate column, so the dashboard always shows which is which. → [`sentiment.ts`](src/lib/agent/sentiment.ts)

**Each answer books its place in a queue.** The key allows 30 requests a minute and an answer needs about three, so a message books three slots before it starts and gives back what it doesn't use. Before this, 60 people at once used every slot on their first step and nobody got an answer. The queue lives in the database, so several copies of the app share it. → [`slots.ts`](src/lib/slots.ts)

**One database language everywhere.** PGlite on a laptop and Supabase online run the same SQL, including vector search. → [`schema.sql`](db/schema.sql)

## Privacy and security

- **Resumes are never stored.** The file is read in memory. Name, phone, email, address and links are removed before anything goes to Gemini. Only a short profile is kept (skills, experience, education), and the user can see it and delete it.
- **Contact requests stay private.** After a reply about programs or joining, a visitor can leave a name and number for the team. They must tick a consent box. The details skip the AI completely, never appear on the open dashboard, can be deleted by the visitor, and are removed after 90 days.
- **`post_job` can't be called.** The portal's tool for publishing jobs is never shown to the AI, and the code refuses every tool except the two searches. → [`portal.ts`](src/lib/jobs/portal.ts)
- **Orders hidden in a resume or message are ignored.** A skill counts only if it is really written in the resume.
- **Secrets stay on the server**, in environment variables. The database keeps only hashes of session tokens.
- **Outside scripts are blocked** by a content security policy, and every table is closed to the public API that Supabase adds.
- **The dashboard is open to everyone**, so the people judging this project can see it without a password. It can only be read, not changed. Phone numbers and emails are removed before a chat is saved, and the chat tells users that their messages appear there. For a real launch, it should go behind a company login.

## Cost

- One question costs about $0.001 (about 10 paise), including the resume reading and job search. Judging the sentiment of a chat costs about $0.0002.
- A reply takes about 3 seconds. When many people ask at once, it can take a little over a minute, and the chat says so.
- The app stops calling Gemini at $0.12 a day. Change it with `DAILY_SPEND_LIMIT_USD`.
- Each person can send 8 messages a minute and 80 a day, and everyone behind one internet address 20 a minute and 100 a day. Deleting chats or clearing cookies does not reset this.
- Repeated questions reuse their search vector, and choosing a tool also picks the dashboard category, so neither costs an extra call.

## Can it grow?

Load was tested with a stand-in for Gemini, so it cost nothing, on a laptop with Postgres 16.

| Test | Result |
| --- | --- |
| 200 people at the same moment, with a bigger key | All 200 answered, the slowest in 7 seconds |
| 60 people at the same moment, with the hunt key and two copies of the app | 16 answered in about a minute, 44 told within 2 seconds to try again in a minute. Never over the limit |
| 20,000 chats, 200,000 messages and 300,000 AI calls saved | Checks before a message 1 ms, dashboard 30 to 210 ms |
| One person sends 31 messages in a minute | 8 answered, 23 refused |

**The app is not the limit, the Gemini key is.** At 30 requests a minute it can answer about 8 people a minute. With a bigger key, change `GEMINI_REQUESTS_PER_MINUTE` and `DAILY_SPEND_LIMIT_USD`. No code changes. The app keeps nothing important in its own memory, so more copies can run side by side.

For much more traffic, the next steps would be a vector index once the Knowledge Base has thousands of passages, a scheduled job for sentiment, and saved daily totals for the dashboard.

## Check it yourself

| Command | What it checks | Uses Gemini credit |
| --- | --- | --- |
| `npm test` | 66 tests: fact check, job ranking, job advice, resume privacy, contact requests, request queue, message limits, busy portal, dashboard numbers | No |
| `npm run test:answers` | 50 questions to the running app, about 9 minutes | About $0.06 |
| `npm run test:jobs` | 96 job searches on the real portal: right city, right skill | No |
| `npm run test:search` | Whether search finds the right passage for 94 questions | Under $0.01 |
| `npm run test:sentiment` | The AI's sentiment on 21 replies labelled by hand | About $0.003 |

`test:answers` does not trust the app's own fact check. It looks up every number in the whole document, and every job on the portal again.

If you change `data/knowledge-base.md`, stop the app and run `npm run kb:index`. Only the changed passages cost anything.

## Known limits

- **30 Gemini requests a minute, shared by everyone.** About 8 questions a minute get a quick answer and the next 8 wait up to a minute. After that, people are asked to try again.
- **There is no user login.** Chats belong to the browser they were started in, for 90 days after the last message. Another phone or browser starts fresh.
- **Some portal listings name no company or skills.** The app shows only what the portal gives and doesn't guess.
- **Sentiment is judged when someone uses the chat or opens the dashboard**, not on a timer.
- **It can't read scanned resumes or old `.doc` files.** It says so and asks for a PDF or `.docx`.
- **The fact check looks at numbers, dates, fees, names and links.** A wrong sentence with none of these could still get through.

## Built with

Next.js 16, TypeScript, Gemini 3.1 Flash-Lite, Gemini Embedding 2, Postgres with pgvector (PGlite or Supabase), and the Alumnx Jobs MCP server.
