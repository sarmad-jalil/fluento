# LinguaLive 🌍

An AI language-tutor chat app. You converse with an AI in your target language, and alongside each reply the AI returns a structured **grammar correction** for your message, rendered in the UI as a separate "Correction" card. Voice is supported both ways — speech-to-text for talking to the tutor, and text-to-speech for hearing its replies.

**Supported languages:** English, Spanish, French, German, Italian, Japanese

## Tech stack

| | Frontend | Backend |
|---|---|---|
| Framework | React 19 + TypeScript + Vite | Express 5 + TypeScript (`tsx`) |
| Location | repo root | `server/` |
| Port | 5173 | 3001 |

- **Database:** PostgreSQL via [Drizzle ORM](https://orm.drizzle.team/) (`users` → `conversations` → `messages`)
- **Chat:** Google Gemini `gemini-2.5-flash`
- **Text-to-speech:** Gemini `gemini-2.5-flash-preview-tts`
- **Speech-to-text:** Groq Whisper `whisper-large-v3-turbo`
- **Mobile:** Capacitor (Android/iOS shells wrapping the Vite build)

## Repo layout

This is **not** a monorepo/workspace — the root (frontend) and `server/` (backend) are two independent npm projects with separate `package.json` files. Install and run them separately; **both must be running** for the app to work.

```
.
├── src/                 # React frontend (App.tsx holds the whole UI)
├── server/
│   └── src/
│       ├── index.ts     # Express entry point
│       ├── db/          # Drizzle schema + seed script
│       └── routes/      # chat, tts, stt, conversations
├── android/             # Capacitor Android project
└── capacitor.config.ts
```

## Getting started

### Prerequisites

- Node.js 18+
- A PostgreSQL database (local or [Neon](https://neon.tech) — SSL is auto-enabled for Neon URLs)
- A [Google Gemini API key](https://aistudio.google.com/apikey) (chat + TTS)
- A [Groq API key](https://console.groq.com/keys) (Whisper STT)

### 1. Backend

Create `server/.env`:

```env
DATABASE_URL=postgres://user:password@localhost:5432/lingualive
GEMINI_API_KEY=your_gemini_key
GROQ_API_KEY=your_groq_key
PORT=3001
```

Then install, push the schema, and seed:

```bash
cd server
npm install
npm run db:push    # push src/db/schema.ts to Postgres (drizzle-kit)
npm run db:seed    # REQUIRED — creates user 1 (there is no auth yet)
npm run dev        # tsx watch, http://localhost:3001
```

> **Note:** there is no signup/login yet — the API hardcodes `userId = 1`, so a fresh database returns empty results/500s until `db:seed` creates that user.

### 2. Frontend

From the repo root:

```bash
npm install
npm run dev        # Vite, http://localhost:5173
```

The frontend calls `http://localhost:3001` directly (no proxy, no env var), so `ERR_CONNECTION_REFUSED` in the browser console means the backend isn't running.

## Scripts

**Root (frontend):**

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Type-check (`tsc -b`) and build for production |
| `npm run lint` | Lint with oxlint |
| `npm run preview` | Preview the production build |

**`server/` (backend):**

| Command | Description |
|---|---|
| `npm run dev` | Run the API with `tsx watch` (no build step) |
| `npm run db:push` | Push the Drizzle schema straight to Postgres |
| `npm run db:seed` | Seed the database (creates user 1) |

## How it works

1. **Chat with corrections.** The model is prompted to answer with a JSON envelope instead of prose: `{ reply, hasMistake, corrected, explanation, newTitle }`, validated with Zod. The `reply` is the tutor's message in the target language; if `hasMistake` is true, the UI shows a correction card with the fixed sentence and an explanation. Corrections are persisted (`jsonb`) and replayed on reload. If the model returns malformed JSON, the app degrades gracefully to a plain chat message.
2. **Auto-titling.** On the first message of a conversation, the model also returns a `newTitle` summarizing the topic, which replaces the default `"<Language> Practice"` title.
3. **Voice in.** Recorded audio is sent to Groq Whisper with an explicit ISO-639-1 language hint for accurate transcription of accented, beginner-level speech.
4. **Voice out.** Gemini TTS returns raw headerless PCM (16-bit mono, 24 kHz); the server wraps it in a WAV header before streaming it to the browser. The preview TTS model is heavily rate-limited on the free tier, so the UI surfaces a distinct retry message on `429`s.
5. **Optimistic UI.** New conversations appear instantly with a temporary id that is swapped for the real uuid once the server responds; deletes are optimistic too.

## Mobile (Capacitor)

The Vite build (`dist/`) is wrapped with Capacitor for Android/iOS:

```bash
npm run build
npx cap sync
npx cap open android   # opens Android Studio
```

The webview is configured for cleartext `http://` so the app can reach the dev backend.

## Roadmap

- [ ] Real authentication (bcrypt/JWT deps are installed but unused — `userId` is hardcoded to `1`)
- [ ] Configurable API base URL instead of hardcoded `localhost:3001`
- [ ] Smarter conversation memory (currently the oldest 15 messages are sent as history)
- [ ] More languages
- [ ] Tests
