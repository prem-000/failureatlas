# Praxis (`failureatlas`) — Agent Guide

This file is the working reference for AI coding agents operating in this repository. It reflects the **actual codebase layout and tooling** in `failureatlas/` and indexes the documentation in `docs/`.

---

## 1. Project Overview

**Praxis** (`failureatlas`) is an AI-powered competitive programming failure intelligence platform. It captures LeetCode submissions via a Chrome Extension (Manifest V3), runs an analysis pipeline (code diffing, behavioral signals, Bayesian root-cause inference, graph/PageRank weakness scoring, RAG, and LLM diagnosis), and surfaces actionable feedback in a Next.js web workspace.

### Tech Stack (Actual)

| Layer | Technology |
| --- | --- |
| **Web App & API** | Next.js `16.2.9` (App Router), React `19`, TypeScript `5.9` |
| **Styling & Visualization** | Tailwind CSS `3.4`, Framer Motion, React Flow, Dagre, Three.js / R3F, Mermaid, KaTeX |
| **State / Data Fetching** | `@tanstack/react-query` v5 |
| **Database & ORM** | PostgreSQL with Prisma `5.7` (`prisma/schema.prisma`) |
| **Cache / Rate Limiting** | Upstash Redis (`@upstash/redis`) |
| **AI / LLM** | Google Gemini (`@google/genai`), Groq API (`GROQ_API_KEY` supported in env) |
| **Auth** | `next-auth` v4 (plus Google OAuth), `jose` / JWT, `bcryptjs`, API keys |
| **Email** | `nodemailer` (Gmail SMTP config in `.env.example`) |
| **Validation** | `zod` v4 |
| **Chrome Extension** | Manifest V3, TypeScript, Webpack, Jest (`apps/extension/`) |
| **E2E / Testing** | Playwright (`@playwright/test`), Jest (extension), TSX scripts |

---

## 2. Actual Repository Layout

```text
praxis/
└── failureatlas/
    ├── apps/
    │   └── extension/          # Chrome Extension (Manifest V3, @failureatlas/extension)
    ├── data/                   # Static/seed data assets
    ├── docs/                   # Documentation & diagrams (this folder)
    │   └── diagrams/
    ├── prisma/
    │   ├── schema.prisma       # Single source of truth for DB models
    │   ├── seed.ts             # Main seed script
    │   └── leetcode-seed.ts    # LeetCode problem seed script
    ├── public/                 # Static web assets
    ├── scripts/                # Utility and API test scripts (e.g. test-phase3-api.ts)
    ├── src/
    │   ├── app/                # Next.js App Router pages & API routes
    │   │   ├── api/            # REST endpoints (auth, submissions, graph, diagnosis, replay, sheets, etc.)
    │   │   └── ...             # Pages: dashboard, design, diagnosis, graph, login, problems, register, settings, workspace
    │   ├── components/         # React UI components
    │   ├── hooks/              # Client hooks (e.g. usePhase3Queries.ts)
    │   ├── lib/                # Core domain logic & server helpers
    │   │   ├── adversarial/    ├── analysis/       ├── api/            ├── auth/
    │   │   ├── behavior/       ├── cache/          ├── db/             ├── diagnosis/
    │   │   ├── dsa-roadmap/    ├── email/          ├── embeddings/     ├── explanation/
    │   │   ├── fingerprint/    ├── graph/          ├── inference/      ├── interceptor/
    │   │   ├── judge/          ├── knowledge/      ├── learning-sheet/ ├── missions/
    │   │   ├── notifications/  ├── practice-queue/ ├── query/          ├── rag/
    │   │   ├── recommendations/├── replay/         ├── resources/      ├── search/
    │   │   ├── sheets/         └── gemini.ts, prisma.ts, redis.ts, auth.ts, lock.ts, logger.ts, metrics.ts, rate-limit.ts, utils.ts
    │   ├── styles/             # Global styles
    │   └── types/              # Shared TypeScript types
    ├── tests/                  # Automated tests & Playwright specs
    ├── docker-compose.yml      # Local services
    ├── Dockerfile
    ├── package.json            # Root app scripts & deps
    └── tsconfig.json
```

> **Important — Doc Drift Notice:** Some older docs (such as `CONTRIBUTING.md`, `ARCHITECTURE.md`, and `GRAPH_SCHEMA.md`) describe a monorepo layout with `apps/web/`, `packages/*`, Neo4j, or OpenAI embeddings. Always verify against `src/`, `apps/extension/`, and `prisma/schema.prisma` before making assumptions.

---

## 3. Common Commands

Run these from `failureatlas/`:

```bash
# Development & build
npm run dev                 # Start Next.js dev server
npm run build               # Run prisma generate && next build
npm run start               # Start production server

# Quality checks
npm run lint                # next lint (enforces unused-imports/no-unused-imports as error)
npm run type-check          # tsc --noEmit && tsc -p apps/extension --noEmit
npm run circular-check      # madge src --circular --extensions ts,tsx

# Database (Prisma)
npm run prisma:generate     # Regenerate Prisma Client
npm run prisma:migrate      # Run prisma migrate dev
npm run prisma:seed         # Seed database via tsx prisma/seed.ts

# Scripts
npm run test:phase3         # tsx scripts/test-phase3-api.ts
```

Run these from `failureatlas/apps/extension/`:

```bash
npm run dev                 # Webpack watch build (development)
npm run build               # Webpack production build
npm run type-check          # tsc --noEmit
npm run lint                # eslint src --ext .ts,.tsx
npm run test                # Jest unit tests
npm run package             # python package.py
```

---

## 4. Coding & Verification Conventions

- **Unused imports fail lint:** `.eslintrc.json` sets `unused-imports/no-unused-imports` to `error`. Unused variables/args are warnings unless prefixed with `_`.
- **Avoid circular dependencies:** Run `npm run circular-check` after restructuring modules under `src/lib/`.
- **Type check both targets:** Run `npm run type-check` so changes don't break `apps/extension/`.
- **Validate inputs with Zod** on API routes and respect existing auth/rate-limiting helpers (`src/lib/auth.ts`, `src/lib/rate-limit.ts`, `src/lib/lock.ts`).
- **Database changes:** Update `prisma/schema.prisma`, keep relations/includes explicit to avoid N+1 queries, and regenerate the client with `npm run prisma:generate`.
- **Environment variables:** Check `.env.example` for expected variable names (`DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `NEXTAUTH_*`, `GOOGLE_CLIENT_*`, `JWT_SECRET`, `UPSTASH_REDIS_*`, `USE_MOCK_EMBEDDINGS`, `CRON_SECRET`, `GITHUB_*`, `GMAIL_*`, `EMAIL_FROM`). Never commit secrets or `.env.local`.
- **Git & PRs:** Use conventional commit messages (`feat:`, `fix:`, `docs:`, `refactor:`, `perf:`, `test:`, `chore:`) and scoped branches (`feature/<scope>/<desc>`, `fix/<scope>/<desc>`, `docs/<area>/<desc>`, `refactor/<scope>/<desc>`).

---

## 5. Documentation Map (`docs/`)

| File | Scope |
| --- | --- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | End-to-end system pipeline and layer interactions |
| [API.md](./API.md) | REST API reference |
| [ALGORITHMS.md](./ALGORITHMS.md) | Core algorithms (Myers diff, Bayesian inference, PageRank, etc.) |
| [FAILURE_ONTOLOGY.md](./FAILURE_ONTOLOGY.md) | Root-cause ontology definitions and signals |
| [GRAPH_SCHEMA.md](./GRAPH_SCHEMA.md) | Graph schema concepts (verify against `src/lib/graph/` and Prisma) |
| [GRAPH_DEEP_DIVE.md](./GRAPH_DEEP_DIVE.md) | Deep dive into the graph system |
| [PRACTICE_JOURNAL.md](./PRACTICE_JOURNAL.md) | Practice Journal pipeline, API (`/api/graph/failures`), and UI |
| [AI_TEST_INTELLIGENCE.md](./AI_TEST_INTELLIGENCE.md) | AI test intelligence engine design |
| [EXTENSION.md](./EXTENSION.md) | Chrome extension architecture and capture mechanism |
| [UI_LAYOUTS.md](./UI_LAYOUTS.md) | Frontend UI and layout specification |
| [SETUP.md](./SETUP.md) | Local development setup |
| [BUILD_PLAN.md](./BUILD_PLAN.md) | Project build plan |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Branching, commits, PR template, and style guidelines |

---

## 6. Agent Working Checklist

1. **Locate the source of truth** in `src/`, `apps/extension/`, or `prisma/schema.prisma` before relying on older docs.
2. **Keep changes minimal and scoped** to the task; do not modify unrelated files or refactor existing code unnecessarily.
3. **Update relevant docs** in `docs/` when changing API contracts, Prisma models, ontology types, or extension capture logic.
4. **Verify before finishing:** Run the smallest relevant set of checks (`npm run type-check`, `npm run lint`, targeted tests, or `apps/extension` Jest tests) and report what passed or could not be run.
