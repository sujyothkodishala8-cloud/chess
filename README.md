# Chess Lab

A full-featured chess website built with React, TypeScript and Vite. Play Stockfish in your browser, play real opponents on Lichess, solve daily tactics, analyse positions and review your games - all in one place.

## Live demo

**https://sujyothkodishala8-cloud.github.io/chess/**

Everything works on the hosted site - no server or build secrets required:

- **Always available:** Play vs Computer (Stockfish), Pass & Play, Daily Puzzles (public Lichess API), engine analysis, Game Review, Settings and the opening explorer (public masters database).
- **Online play on GitHub Pages:** press **Log in with Lichess** (Online page, Home or Settings). The site uses Lichess OAuth2 with PKCE as an unregistered public client, so you authorise it on lichess.org and your access token is stored only in your own browser (`localStorage`). With that login you can play real opponents, see your Lichess profile and ratings, receive challenges, and use the full Lichess opening database. **Log out of Lichess** revokes and removes the token. Nothing secret is ever committed or included in the build.
- **Local development:** run the dev server with a `LICHESS_TOKEN` in `.env.local`; the Node proxy injects it server-side so you do not need to log in while developing.

Every push to `main` is built and deployed by the workflow in `.github/workflows/deploy.yml`.

![React](https://img.shields.io/badge/React-19-61dafb) ![TypeScript](https://img.shields.io/badge/TypeScript-3178c6) ![Vite](https://img.shields.io/badge/Vite-8-646cff)

## Features

- **Play vs Computer** - Stockfish 19 running in a Web Worker, 7 strength levels, time controls with increment, hints, undo, draw/resign, evaluation bar, captured pieces and PGN export.
- **Pass & Play** - two players share one board with clocks and the same game tools.
- **Play Online** - Lichess Board API integration with quick-pair seeks, friend challenges, incoming challenge accept/decline, live game stream, clocks, resign/draw/abort and game review. On GitHub Pages it uses "Log in with Lichess" (OAuth2 PKCE, token kept in your browser).
- **Daily Puzzles** - Lichess daily and random puzzles with automatic opponent replies, wrong-move retry, hints, solution reveal and streak stats.
- **Analysis Board** - MultiPV engine lines (top 3), clickable principal variations, evaluation bar, opening explorer (Lichess database when logged in / locally, public masters database otherwise), PGN/FEN import and keyboard navigation.
- **Game Review** - grades every move from Best to Blunder, computes accuracy for both players using win-probability and centipawn loss, and shows the best move for each position.
- **Customisation** - 5 board themes, coordinates, legal move hints, engine arrows, animations, sounds, confirm-before-resign and a local profile name.

## Tech stack

- React 19 + TypeScript + Vite
- [chess.js](https://github.com/jhlywa/chess.js) for move generation and validation
- Stockfish 19 Lite (single-threaded WASM build) bundled locally, no external engine server
- Lichess API (account, puzzles, Board API, opening explorer) through a server-side proxy
- lucide-react icons

## Getting started

### 1. Install dependencies

```bash
npm install
```

`postinstall` copies the Stockfish worker files into `public/stockfish`.

### 2. Configure the Lichess token

Online play, puzzles and the opening explorer are proxied through the dev/preview server, which injects your Lichess personal access token. The token never reaches the browser bundle.

Create a token at <https://lichess.org/account/oauth/token/create> with at least these scopes:

- `board:play` (online games)
- `challenge:read`, `challenge:write` (incoming and outgoing challenges)
- `puzzle:read` (daily/random puzzles)
- `preference:read` (optional)

Then create `.env.local` in the project root:

```bash
LICHESS_TOKEN=your_lichess_personal_access_token
```

See `.env.example` for the required variable. `.env.local` is gitignored via `*.local` - never commit your token.

### 3. Run the app

```bash
npm run dev
```

Open <http://localhost:5173>.

> On Windows PowerShell, if `npm` is blocked by script execution policy, run commands through `cmd /c "npm run dev"`.

### 4. Production build

```bash
npm run build
npm run preview
```

`npm run preview` serves the built app and includes the same token-injecting proxy middleware as the dev server. For a custom deployment, host the `dist` folder behind a server that forwards `/lichess/*` to `https://lichess.org/*` and `/explorer/*` to `https://explorer.lichess.ovh/*`, adding the `Authorization: Bearer <token>` header server-side.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite dev server with Lichess proxy |
| `npm run build` | Type-check and build for production into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run Oxlint |

## Project structure

```
public/                 Static assets, Stockfish worker files, favicon
scripts/                postinstall script that copies Stockfish
src/
  App.tsx               App shell, top bar and page routing
  AppContext.tsx        Hash router, settings, stats, records, review handoff
  index.css             Design system, board themes, layouts, responsive styles
  components/
    Board.tsx           Custom interactive chess board (click + drag, promotion, arrows)
    ui.tsx              EvalBar, PlayerCard, MoveList, EngineBadge, Badge
  lib/
    engine.ts           Serialized Stockfish Web Worker wrapper + useEngine hook
    chessUtils.ts       FEN/PGN, SAN/PV, material, outcomes, accuracy helpers
    lichess.ts          Lichess API client and NDJSON streaming
    sounds.ts           Web Audio move/result sounds
    storage.ts          Local settings, stats, game records
  pages/
    Home.tsx            Landing dashboard and quick links
    Play.tsx            Play vs Stockfish and pass & play
    Online.tsx          Lichess online play
    Puzzles.tsx         Daily/random tactics
    Analysis.tsx        Engine analysis and opening explorer
    Review.tsx          Full game review
    Settings.tsx        Board, sound, gameplay and data settings
vite.config.ts          Vite config + server-side token-injecting proxy
```

## How the Lichess proxy works

Browser code always calls same-origin paths such as `/lichess/api/account` and `/explorer/lichess`. The proxy in `vite.config.ts`:

1. matches the `/lichess` and `/explorer` prefixes,
2. forwards the request to the upstream host,
3. injects `Authorization: Bearer $LICHESS_TOKEN` and `User-Agent` on the server,
4. streams NDJSON responses (event stream and game stream) without buffering.

Because the token stays on the server, it is never present in JavaScript sent to the browser.

## Security notes

- Keep `.env.local` private. If a token is ever pasted into a chat, issue tracker or commit, revoke it on Lichess and create a new one.
- Game records, stats and settings are stored only in your browser's `localStorage`.

## License

MIT
