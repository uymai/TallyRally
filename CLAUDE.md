# CLAUDE.md — TallyRally Codebase Guide

## Project Overview

TallyRally is a **collaborative shopping list PWA** built with React + Firebase. Players join shared lists, check off items to earn points, and compete on a live scoreboard. Lists are shareable via URL and sync in real-time via Firestore.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| UI framework | React 18 (functional components + hooks) |
| Routing | React Router DOM v7 (HashRouter, declarative mode) |
| Backend / DB | Firebase Firestore v10 (real-time subscriptions) |
| Auth | Firebase Anonymous Auth (one uid per browser) |
| Tests | Vitest + Testing Library (jsdom), run in GitHub Actions CI |
| Drag & drop | @dnd-kit/core + @dnd-kit/sortable |
| Build tool | Vite 5 |
| Deployment | Vercel |
| Styling | Vanilla CSS with custom properties (no CSS framework) |

## Directory Structure

```
TallyRally/
├── index.html              # HTML entry point (PWA meta tags)
├── vite.config.js          # Vite config (React plugin + Vitest settings)
├── vercel.json             # SPA rewrite rules, sw.js cache headers, security headers (CSP etc.)
├── firestore.rules         # Firestore security rules (deployed separately, see Deployment)
├── firebase.json           # Points the Firebase CLI at firestore.rules
├── .github/workflows/ci.yml # npm ci, build, test on every push/PR
├── .env.local.example      # Firebase env var template
├── public/
│   ├── manifest.json       # PWA manifest
│   ├── sw.js               # Service worker (network-first navigations, cache-first static)
│   └── icons/              # PWA icons (192px, 512px)
└── src/
    ├── main.jsx            # Bootstrap: registers SW, renders HashRouter
    ├── App.jsx             # Route definitions (3 routes)
    ├── index.css           # Global CSS custom properties + base styles
    ├── firebase.js         # Firestore + Auth init, re-exported SDK helpers
    ├── components/
    │   ├── HomeView.jsx    # Create new list
    │   ├── JoinView.jsx    # Join existing list by ID
    │   ├── ListView.jsx    # Main list UI (orchestrates child components)
    │   ├── AddItemForm.jsx # Add item form (writes to Firestore)
    │   ├── ItemList.jsx    # Drag-and-drop sortable item list
    │   ├── Scoreboard.jsx  # Live player scores (merges docs that share a name)
    │   └── ShareButton.jsx # Web Share API / copy-to-clipboard
    └── hooks/
        ├── useAuth.js        # Anonymous sign-in; exposes { uid, authReady }
        ├── useListItems.js   # Firestore real-time items listener
        ├── useLocalOrder.js  # localStorage-based drag order (merged with Firestore)
        ├── useRecentLists.js # Recently opened lists in localStorage (max 25)
        └── useScores.js      # Firestore real-time scores listener
```

Tests are colocated as `*.test.js` / `*.test.jsx`.

## Routing

Routes are defined in `src/App.jsx` using HashRouter (hash-based URLs):

| Route | Component | Purpose |
|-------|-----------|---------|
| `/` | `HomeView` | Create a new list; shows recent lists |
| `/join/:listId` | `JoinView` | Enter player name to join list |
| `/list/:listId` | `ListView` | Main shopping list UI (redirects to `/join/:listId` if no name is set) |

Shared links point at `/list/:listId`. localStorage keys:

- `tallyrally_name`: the player's display name. Once set, opening a list goes straight to `ListView`.
- `tallyrally_order_${listId}`: local drag order.
- `tallyrally_recent_lists`: recently opened lists.

## Firestore Data Model

```
/lists/{listId}
  - name: string
  - createdAt: Timestamp
  - lastActivityAt: Timestamp   # Updated on any write; used for TTL purging

/lists/{listId}/items/{itemId}
  - text: string
  - addedBy: string             # Player name
  - checkedOff: boolean
  - checkedBy: string | null    # Player name, for display
  - checkedByUid: string | null # Auth uid; only this uid may uncheck
  - checkedAt: Timestamp | null
  - createdAt: Timestamp

/lists/{listId}/scores/{uid}    # Keyed by anonymous-auth uid
  - uid: string
  - name: string                # Player name at the time of the last change
  - points: number
  - lastItemId: string          # Item checked/unchecked in the same transaction
  - lastUpdated: Timestamp
```

Older lists (from before anonymous auth) may have score docs keyed by player name and checked items without `checkedByUid`; those items can't be unchecked.

## Security Rules

`firestore.rules` is the real security boundary: anyone can read, but writes need anonymous auth.

- Lists: create with a valid name; afterwards only `lastActivityAt` may change.
- Items: create unchecked; check off sets `checkedByUid` to the caller; only that uid may uncheck. No deletes.
- Scores: a player writes only their own doc (`scores/{uid}`), and `points` may only move by exactly ±1 in the same transaction that checks off / unchecks the item named in `lastItemId` (enforced with `get()` / `getAfter()`). Points never go below 0. No deletes.

If you change what check/uncheck writes, update the rules to match, or writes will start failing with `PERMISSION_DENIED`.

## Key Patterns

### Real-Time Subscriptions
Firestore data is fetched via `onSnapshot` in custom hooks (`useListItems`, `useScores`). Always clean up listeners in the `useEffect` return function:

```js
useEffect(() => {
  const unsub = onSnapshot(query, (snap) => { /* ... */ });
  return () => unsub();
}, [listId]);
```

### Firestore Transactions
Check/uncheck operations use `runTransaction` to atomically update both the item and the player's score. Never split these into separate writes: the score rules check the item's before/after state in the same commit, so a score write on its own is rejected. The score write must include `lastItemId`. Uncheck skips the score write when points are already 0.

### Local Drag Order
`useLocalOrder.js` stores the item order in `localStorage` (key: `tallyrally_order_${listId}`). On each Firestore update it merges: preserves stored order for known items, appends new items at the end. This avoids round-trips to Firestore for UI-only reordering.

### lastActivityAt
Every write operation (add item, check/uncheck) must update `lastActivityAt` on the parent list document. This timestamp is meant for a Firestore TTL policy that purges stale lists (configured in the Firebase console, not in this repo). For check/uncheck it is written just after the transaction, not inside it, to avoid contention on the list doc.

### Environment Variables
All Firebase config is loaded from Vite env vars (must be prefixed `VITE_`):

```
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
VITE_FIREBASE_MEASUREMENT_ID
```

Copy `.env.local.example` to `.env.local` and fill in values. On Vercel, set these as environment variables in the project settings.

## Development Workflow

```bash
# Install dependencies
npm install

# Start dev server (http://localhost:5173)
npm run dev

# Production build (output: dist/)
npm run build

# Preview production build locally
npm run preview

# Tests
npm test          # watch mode
npm run test:run  # single run (what CI runs)
```

Unit tests mock Firestore, so they don't exercise `firestore.rules`. To check rules or a real end-to-end flow, run the Firebase emulators (`firebase emulators:start --only auth,firestore`) and point the app at them with `connectAuthEmulator` / `connectFirestoreEmulator` in a local, uncommitted change to `firebase.js`.

## Styling Conventions

Styles live in `src/index.css`. The design system uses CSS custom properties:

```css
--color-primary: #6C5CE7    /* Purple — buttons, accents */
--color-bg: #F5F3FF          /* Light lavender — page background */
--color-surface: #FFFFFF     /* White — cards, inputs */
--color-text: #2D3436        /* Dark gray — body text */
--color-checked: #00B894     /* Green — checked-off items */
--color-border: #E8E5F0      /* Light — borders */
```

- Mobile-first, max-width 480px container
- No external CSS framework — all styles are hand-written
- Use `transition: 0.15s–0.3s` for interactive state changes
- Safe area insets (`env(safe-area-inset-*)`) for notched devices

## Code Conventions

- **No TypeScript** — plain `.js` / `.jsx` files
- **No linter/formatter config** — keep code style consistent with existing files
- **Functional components only** — no class components
- **Custom hooks** for all Firestore logic — keep components focused on rendering
- **`useCallback` / `useMemo`** in hooks where appropriate to avoid re-renders
- **`aria-label`** on icon-only buttons for accessibility
- Error handling: `try/catch` in async functions with `console.error`; show user-facing messages via component state

## PWA / Service Worker

`public/sw.js` uses **network-first** for navigations (so `index.html` is never stale, which previously caused a Safari blank screen when old JS hashes were requested) and **cache-first** for other GET requests. It precaches only the manifest and icons into `tallyrally-v2`; bump `CACHE_NAME` when that set changes. Firebase / Google API requests are never intercepted.

`vercel.json` disables browser caching for `/sw.js` so updates are picked up immediately.

## Deployment

Deployed on Vercel. All non-asset routes rewrite to `/index.html` (SPA behavior). Set Firebase env vars in the Vercel project dashboard. The `main` branch is the production branch.

`vercel.json` also sets a strict Content-Security-Policy. If you add a new external origin (fonts, analytics, another Firebase service), add it to the CSP or it will be blocked.

Vercel does **not** deploy Firestore rules. After changing `firestore.rules`, deploy them with `firebase deploy --only firestore:rules`. Anonymous sign-in must be enabled in the Firebase console (Authentication → Sign-in method); without it the app silently stays read-only.

## What to Watch Out For

- **Transactions are required** for check/uncheck — updating the item and score separately risks inconsistency.
- **Always update `lastActivityAt`** on any list write; omitting it breaks TTL purging.
- **Local order in `useLocalOrder`** is merged, not replaced — adding items to Firestore doesn't reset drag order.
- **Rate limiting** is client-side: `AddItemForm.jsx` ignores submits within 500 ms, and `ItemList.jsx` keeps an in-flight set so an item can't be checked twice at once. Follow the same pattern for new write operations.
- **Identity is anonymous auth**: one uid per browser, plus a self-chosen display name. The same person on two devices has two uids (the scoreboard merges them by name for display). Don't build anything that assumes a uid is a durable account.
- **Rules and client must change together.** See Security Rules.
