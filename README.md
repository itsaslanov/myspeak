<p align="center">
  <img src="https://github.com/user-attachments/assets/2a3ac5b0-153a-444d-b8b6-658426254d59" alt="MySpeak: voice rooms in the browser" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/itsaslanov/myspeak/actions/workflows/ci.yml"><img src="https://github.com/itsaslanov/myspeak/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React 18" />
  <img src="https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio" alt="Socket.IO" />
  <img src="https://img.shields.io/badge/Agora-RTC-099DFD" alt="Agora RTC" />
</p>

<p align="center">
  <a href="https://myspeak.team"><strong>Live: myspeak.team</strong></a>
</p>

---

MySpeak is a lightweight, TeamSpeak-style voice chat app. There are no accounts and nothing to install. You pick a display name and an avatar, open a room, and you're in a live voice channel with everyone else there. Each room also has a text chat that keeps its history.

## Features

**Voice**
- Real-time voice rooms powered by the [Agora Web SDK](https://www.agora.io/)
- Live speaking indicators, mute state, and per-user voice status ("LIVE", "Muted", "No connection")
- Server-issued Agora tokens (when `AGORA_APP_CERTIFICATE` is set), valid for `AGORA_TOKEN_EXPIRE_SECONDS`
- Mic volume control and join/leave sound chimes

**Rooms and chat**
- Live room list showing who is online right now
- Private rooms: the first person in generates a one-time code, then shares a signed invite link from inside the room
- Knock to join: ask the people inside a private room to let you in; anyone inside can admit or deny
- Per-room user limits
- Text chat with typing indicators and persistent history (Supabase)
- One session per browser: opening a room in a second tab takes over the first instead of joining twice
- Memoji avatars; change your name and avatar from the home page

**Admin** (`/admin`)
- Create, rename, reorder (drag and drop), and delete rooms
- Set passcodes and user limits
- Clear a room's chat history from inside the room

**Security**
- The server refuses to start in production without its admin secrets; there are no default credentials
- Admin passwords and room passcodes are stored as scrypt hashes and compared in constant time (old plain-text passcodes are re-hashed on the next successful entry or change)
- Agora tokens are only issued for existing rooms, and for passcode rooms only with a short-lived signed join ticket from a successful passcode check
- Private-room codes are 8 random characters (40 bits) from the server's crypto RNG, stored only as a keyed hash, and can only be generated while the room is empty. Generating reserves nothing: the first person to join opens the room and voids every other unused code, so nobody can block rooms by generating codes or take over an occupied one
- Invite links carry an HMAC-signed token (never the code) in the URL fragment, which browsers do not send to servers or in `Referer`; tokens expire after an hour and stop working as soon as the last person leaves (with a 20-second hold if their connection dropped, so a reload is safe)
- Knocking never reveals the code: an admit issues a random single-use pass that expires in a minute. Knocks are rate-limited, capped per room, and a deny starts a two-minute cooldown
- The admin-set passcode keeps working as a master code
- In-memory rate limits on admin sign-in, passcode attempts, code generation, invites and token requests (HTTP 429 with `Retry-After`)
- Security headers via Helmet and a CORS allow-list from `CLIENT_ORIGIN`

## Tech stack

| Layer | Tech |
| --- | --- |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS 3, React Router 7 |
| Realtime | Socket.IO 4 (presence, chat, mute state, passcode checks) |
| Voice | Agora RTC Web SDK (`agora-rtc-sdk-ng`) + `agora-token` on the server |
| Backend | Node.js 22, Express 4, Helmet, TypeScript (compiled to `dist-server/` for production) |
| Data | Supabase (rooms, chat history, admin accounts), optional |
| Tooling | TypeScript 7, Vitest, oxlint, GitHub Actions |

## How it works

```
Browser ──Socket.IO──▶ Express server ──▶ Supabase
   │                        │
   │◀── Agora token ────────┘
   │
   └──── voice audio ────▶ Agora global network ◀──── other users
```

The Express server handles presence, chat, and admin actions, and signs Agora tokens. Voice audio never passes through the server. It travels over Agora's global network, so call quality doesn't depend on where the server is hosted.

## Getting started

**Requirements:** Node.js 22.18+ for development (the dev server runs the TypeScript server source directly; production runs the compiled JavaScript on any Node 22), an [Agora](https://console.agora.io/) project, and optionally a [Supabase](https://supabase.com/) project.

```bash
git clone https://github.com/itsaslanov/MySpeak.git
cd MySpeak
npm install
cp .env.example .env   # then fill in your values
npm run dev
```

- App: http://localhost:5173
- Admin: http://localhost:5173/admin
- API: http://localhost:4005

### Environment variables

See [`.env.example`](.env.example) for a template.

| Variable | Required | Purpose |
| --- | --- | --- |
| `ADMIN_USER`, `ADMIN_PASSWORD` | **yes in production** | Admin sign-in. Without them in development, the env admin login is disabled |
| `ADMIN_TOKEN_SECRET` | **yes in production** | Signs admin sessions and room join tickets. Use a long random string. In development a random one is generated per run (sessions end on restart) |
| `AGORA_APP_ID` | yes, for voice | Agora project App ID |
| `AGORA_APP_CERTIFICATE` | recommended | Enables server-signed tokens |
| `AGORA_TOKEN_EXPIRE_SECONDS` | optional | Token lifetime, default `3600` |
| `CLIENT_ORIGIN` | yes, if the frontend is on another origin | Comma-separated allowed origins for CORS and Socket.IO. Default `http://localhost:5173`. `*` only works outside production |
| `TRUST_PROXY` | optional | Number of reverse proxies in front of the server, so rate limits see real client IPs. Default `1` in production, `0` otherwise |
| `PORT` | optional | API port, default `4005` (Vite's dev proxy reads it too) |
| `NODE_ENV` | in production | Set to `production` to turn on the startup secret checks above |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | optional | Persist rooms, chat, and admin accounts (`SUPABASE_SECRET_KEY` is accepted in place of the service role key) |
| `SUPABASE_TABLE`, `SUPABASE_CHAT_TABLE`, `SUPABASE_ADMIN_TABLE` | optional | Table names, default `MySpeak`, `MySpeakChat`, `admin_auth` |
| `VITE_API_BASE`, `VITE_SOCKET_URL` | optional | Only when the frontend is hosted separately from the API |

Without Supabase, rooms are kept in memory and are cleared when the server restarts. Admin accounts stored in Supabase must have a scrypt `password_hash`; plain-text passwords are not accepted.

### Agora setup notes
- If `AGORA_APP_CERTIFICATE` is empty, the server returns `token: null`. That only works if your Agora project allows testing without tokens.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API (`node --watch` on the TypeScript source) and Vite dev server together |
| `npm run build` | Frontend into `dist/` and the server into `dist-server/` |
| `npm start` | Start the compiled server. It also serves `dist/` if it exists |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | Lint with oxlint |
| `npm run typecheck` | `tsc --noEmit` |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and the build on every push to `main` and every pull request.

## Deployment

Build with `npm run build`, then run `npm start` with `NODE_ENV=production` and the required variables set. The server serves the API, Socket.IO, and the built frontend from a single process, so any Node 22 host works (Render, Railway, Fly.io, a VPS, and so on). `Procfile` and `railway.toml` start `node dist-server/index.js`.

You can also host the frontend separately as a static site (a `netlify.toml` is included). In that case, set `VITE_API_BASE` and `VITE_SOCKET_URL` to your API's URL at build time.

## Project structure

```
src/
  server/              Express + Socket.IO server (TypeScript)
    index.ts           Entry point: env, store, startup
    app.ts             Express app, Helmet, CORS, Socket.IO wiring
    config.ts          Environment parsing; fails closed in production
    auth.ts            Admin passwords and sessions
    passcode.ts        Room passcode hashing, verification, migration
    joinTicket.ts      Signed tickets proving a passed passcode check
    roomAccess.ts      Private-room codes and signed invite links
    agora.ts           Agora token issuing
    rateLimit.ts       In-memory rate limiter
    routes.ts          HTTP API
    socket.ts          Socket.IO handlers (presence, chat, admin actions)
    groups.ts          In-memory room state
    store.ts           Supabase persistence
    *.test.ts          Unit tests
  components/          React pages and UI (CallRoom, HomePage, AdminPage, ...)
    callroom/          CallRoom pieces (header, voice stage, dock, chat panel)
  hooks/               useCallSession (presence + Agora), useRoomChat, useVoiceAnnounce, ...
  lib/
    api.ts             HTTP helper and local session storage
    avatar.ts          Memoji avatar helpers
public/                Logo and memoji avatars
```

## Support

If you enjoy MySpeak, you can support it at [myspeak.team/donate](https://myspeak.team/donate).

## License

© 2026 Azizbek Aslanov. All rights reserved.
The source is public for portfolio review only.
