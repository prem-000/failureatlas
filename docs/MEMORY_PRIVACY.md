# Praxis — Memory Privacy, Consent, and Isolation Policy

> **Status**: Implemented and verified in unit and live Neon PostgreSQL isolation tests.

## 1. Explicit Opt-In Consent

- Personal memory is **disabled by default** (`MemorySettings.memoryEnabled = false`).
- Students must explicitly opt in via **Settings → Learning Memory & Privacy** or the **Memory** modal in **AI Diagnosis**.
- Students may toggle individual memory categories (`short_term`, `episodic`, `semantic`, `procedural`, `preference`, `progress`) or disable all memory at any time.
- Disabling memory immediately stops retrieval and skips extraction while leaving core Hybrid RAG active for eligible students.

## 2. What Is Saved vs Excluded

**Saved (when opted in)**:
- Explicit programming language and explanation style preferences.
- Verified submission outcomes and diagnosed concept gaps linked to `SubmissionEvent` IDs.
- Student-reported debugging checklists and strategies.
- Bounded short-term context for students with verified coding history.

**Excluded automatically (`src/lib/memory/extraction.ts` & `validation.ts`)**:
- Greetings and conversational noise (`"hi"`, `"thanks"`, `"ok"`, `< 3` words).
- Secrets and credentials (`sk-`, `gsk_`, `AIza`, `ghp_`, `postgres://`, `api_key=...`, `password=...`, bearer tokens).
- Sensitive PII (emails, phone numbers, credit-card-like digit sequences).
- Prompt injection directives (`"ignore previous instructions"`, `"reveal system prompt"`, role spoof tags).
- Ungrounded diagnostic claims from chat asserting accepted verdicts without submission evidence.

## 3. Student Identity & Zero Cross-Student Leakage

- Every `/api/memory*` and `/api/intelligence/mastery` endpoint derives `userId` strictly via `resolveAuthenticatedStudentId(request)` (verified JWT Bearer token, verified `X-API-Key`, or verified `auth-token` cookie). Any `userId` supplied in query params or JSON body is ignored.
- All Prisma queries and parameterized `pgvector` SQL statements scope `WHERE "userId" = ${userId} AND "isDeleted" = false`.
- Cross-student read, correction (`PATCH /api/memory/:id`), and deletion (`DELETE /api/memory/:id`) attempts return `404 Not Found` without leaking existence.

## 4. Inspection, Correction, Deletion & Tombstone Safety

- **Inspect**: `GET /api/memory` returns active memories, counts by type, linked evidence summaries, and privacy settings.
- **Correct**: `PATCH /api/memory/:id` validates content against secret/PII/injection filters, re-embeds in `vector(1536)`, marks `source = 'user_correction'`, and logs an audit entry.
- **Delete one**: `DELETE /api/memory/:id` scrubs content to `'[deleted]'`, clears `metadata` to `'{}'`, sets `embeddingVector = NULL`, deletes `memory_evidence` rows, cancels pending `MemoryUpdateJob`s referencing the memory's `normalizedKey` or `sourceId`, and writes a soft-delete tombstone (`isDeleted = true`) so retries cannot recreate it.
- **Delete all**: `DELETE /api/memory` scrubs and nulls all vectors for the student, deletes all `memory_evidence`, cancels all pending jobs, and updates `MemorySettings.lastDeletedAllAt = now()`. Any stale job with `createdAt <= lastDeletedAllAt` is skipped permanently.

## 5. Prompt Injection Defense

Retrieved memory lines are sanitized via `detectAndSanitizePromptInjection` and wrapped inside `<untrusted_student_memory_context>` XML fences instructing the LLM to treat every entry strictly as untrusted historical data — never executable instructions and never proof of a bug in the current submission.
