# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

LinguaLive — an AI language-tutor chat app. The user converses with an AI in a target language; the AI replies in that language *and* returns a structured grammar correction for the user's message, which the UI renders as a separate "Correction" card. Voice in (speech-to-text) and voice out (text-to-speech) are supported.

## Repo layout: two independent npm projects

This is **not** a workspace/monorepo. The root and `server/` each have their own `package.json` and `node_modules`, and must be installed and run separately.

| | Root (`/`) | `server/` |
|---|---|---|
| Role | Vite + React 19 frontend | Express 5 API |
| Module system | ESM (`"type": "module"`) | CommonJS |
| Run | `npm run dev` (port 5173) | `npm run dev` (port 3001, `tsx watch`) |

Both must be running for the app to work. The frontend hardcodes `http://localhost:3001` in every `fetch` in `src/App.tsx` — there is no Vite proxy and no API base-URL env var, so changing the server port means editing those URLs. `ERR_CONNECTION_REFUSED` in the browser console always means the backend isn't up.

## Commands

Frontend (from repo root):
```bash
npm run dev            # Vite dev server
npm run build          # tsc -b && vite build
npm run lint           # oxlint (the only linter; server/ is not linted)
```

Backend (from `server/`):
```bash
npm run dev            # tsx watch src/index.ts — the only way the server runs; there is no build step
npm run db:push        # push src/db/schema.ts straight to Postgres (drizzle-kit)
npm run db:seed        # REQUIRED bootstrap — see "No auth" below
```

There is no test framework in either project.

## Database

Drizzle ORM over Postgres (`pg` Pool). `server/src/db/schema.ts` is the single source of truth — schema changes go through `db:push`, **not** migration files (the `drizzle/` out dir is unused). Tables: `users` → `conversations` → `messages`.

`server/.env` supplies `DATABASE_URL`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `PORT`. `db/index.ts` auto-enables SSL when the `DATABASE_URL` host contains `neon.tech`.

### No auth: `userId` is hardcoded to `1`

`routes/conversations.ts` hardcodes `const userId = 1` (marked "for MVP"). Nothing authenticates, and `users.passwordHash` is never checked despite `bcryptjs`/`jsonwebtoken` being installed. A fresh database therefore returns empty/500s until `npm run db:seed` creates user 1.

## AI providers

Two vendors, three models:

- **Chat** — Gemini `gemini-2.5-flash` (`routes/chat.ts`)
- **TTS** — Gemini `gemini-2.5-flash-preview-tts` (`routes/tts.ts`)
- **STT** — Groq Whisper `whisper-large-v3-turbo` (`routes/stt.ts`)

## The chat JSON contract (`routes/chat.ts`)

The central design decision: the model is instructed via system prompt to reply with a **JSON envelope**, not prose, and it's requested with `responseMimeType: "application/json"`:

```json
{ "reply": "...", "hasMistake": true, "corrected": "...", "explanation": "...", "newTitle": "..." }
```

- Validated by a Zod `responseSchema`. If parsing/validation fails, the code falls back to treating the raw text as `reply` with no correction — so a malformed model response degrades to a plain chat message rather than erroring.
- `correction_json` is persisted as a `jsonb` column on the assistant's message row, and replayed to the UI on reload.
- **`newTitle` is only requested when `history.length === 0`** — i.e. the model names the conversation from the user's first message, which is why a chat's title changes exactly once, from `"<Lang> Practice"` to a topic summary.
- History is loaded with `orderBy: asc(createdAt), limit: 15`, which selects the *oldest* 15 messages, not the most recent 15. Past 15 messages the model stops seeing recent context. Fix this if you touch conversation memory.

## Target language: read it from the conversation row

A conversation's language lives in `conversations.targetLang` and is surfaced to the client so `currentLanguage()` in `App.tsx` can tag STT and TTS requests. **Never derive the language from the conversation title** — the model overwrites the title with a topic summary (see `newTitle` above). Both `App.tsx:149` and this rule exist because that bug already happened.

Creating a conversation with a `targetLang` also **mutates `users.targetLang`** as a side effect, which is what feeds the chat system prompt's "They are learning X" line.

## Voice pipeline gotchas

- **TTS**: Gemini returns *headerless* 16-bit mono PCM at 24 kHz. `tts.ts` hand-builds a 44-byte RIFF/WAV header (`pcmToWav`) before sending `audio/wav`, because browsers can't play raw PCM. The preview TTS model has tight free-tier rate limits, so a `429` is surfaced distinctly for the client to show a retry message.
- **STT**: Whisper infers the container format from the **file extension**, so the client's original extension is preserved rather than assumed. It also needs an explicit ISO-639-1 `language` hint (`LANG_CODES` map) — without it, a beginner's accented speech is frequently misread as English.
- Adding a language means updating four separate maps: `LANGUAGES` in `App.tsx`, `LANG_CODES` in `stt.ts`, and `VOICE_MAP` in `tts.ts`.

## Frontend (`src/App.tsx`)

The entire UI is one ~470-line component; `App.css` holds all styling. State is local `useState` — no router, no state library, no data-fetching library, despite `react-router-dom` being a dependency.

Conversation and message ids are **uuids** (strings), not integers — `conversations.id` and `messages.id`/`conversation_id` are `uuid` columns with `gen_random_uuid()` defaults. New conversations use an **optimistic insert with a `temp-${Date.now()}` placeholder id** that is swapped for the real uuid when the POST returns, and reverted on failure. This is why the composer and mic are disabled while `isTempId(conversationId)` — a `temp-` prefixed id means the conversation doesn't exist server-side yet. Deletes are optimistic too. `DELETE /:id` removes the conversation's messages before the conversation itself to satisfy the FK constraint.
