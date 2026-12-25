# Praxis — Memory-Augmented Hybrid RAG Evaluation Report

> **Dataset Disclosure**: The quantitative comparison below was measured on a **synthetic labelled benchmark** (`6` scenarios, `14` candidate memories) via `npx tsx scripts/benchmark-memory-rag.ts` on `2026-12-25T13:10:47.085Z`. It is **not** a claim on unlabelled production traffic; ranking thresholds and BKT parameters should be re-tuned once consented production evaluation data is available.

## 1. Benchmark Variants

| Variant | Configuration |
|---|---|
| **A** | Semantic RAG only (baseline cosine similarity over episodic records) |
| **B** | Hybrid RAG (semantic + failure graph / PageRank fusion, no personal memory) |
| **C** | Hybrid RAG + Personal Memory (cosine + exponential decay + MMR + weighted RRF + context compression) |
| **D** | Hybrid RAG + Personal Memory + BKT Knowledge Tracing & SM-2 spaced repetition |

## 2. Measured Results (`scripts/benchmark-memory-rag.ts`)

| Variant | Precision@3 | Avg Context Tokens | Personalization Rate | BKT Prioritized | Cold (ms) | Warm Avg (ms) |
|---|---:|---:|---:|---:|---:|---:|
| **A: Semantic RAG Only** | `11.1%` | `73` | `0.0%` | `0.0%` | `4.00` | `0.55` |
| **B: Hybrid RAG (Semantic + Graph)** | `16.7%` | `230` | `0.0%` | `0.0%` | `2.94` | `0.77` |
| **C: Hybrid RAG + Personal Memory** | `88.9%` | `152` | `83.3%` | `0.0%` | `2.26` | `6.40` |
| **D: Hybrid RAG + Memory + BKT** | `88.9%` | `162` | `83.3%` | `100.0%` | `1.17` | `1.07` |

**BKT Top Priority Sample Output (Variant D)**:
- Concept: `Binary Search` (`binary-search`)
- Priority score: `57.1` (`urgency: "due_now"`)
- Estimated mastery: `pKnown = 0.2667` (`27%`), `uncertainty = 0.5749` (`±57%`)
- Interval: `1` day (`statusLabel: "needs_review"`)

## 3. Target Checklist (Observed vs Target)

| Metric | Plan Target | Verified Status |
|---|---|---|
| Memory retrieval Precision@3 (labelled synthetic) | `>= 85%` | `88.9%` (Variants C & D on synthetic 6-scenario dataset) |
| No-history requests: generated answers & AI/provider calls | `0` | Verified `0` calls in unit & E2E gate tests (`NO_HISTORY` returned before LLM/embedding/memory/graph/external/web) |
| Cross-student leakage | `0` | Verified `0` observed in live Neon isolation tests (`tests/memory/memory-foundation.test.ts` #11) |
| Cross-session persistence & tombstone non-recreation | Pass | Verified in live Neon PostgreSQL `pgvector` tests (#11) |
| Additional retrieval latency (in-process compute) | `< 500 ms` warm (aspirational) | `1.07–6.40 ms` in-process; remote Neon network RTT observed at `~534–1142 ms` per query from local dev workstation (see limitations below) |
| Infrastructure cost | Free-tier / ₹0 added | Verified no paid hosting, no Redis addition, no Neo4j, no Docker server added |

## 4. Measured Neon PostgreSQL Storage (`2026-12-25`)

- Total database size: **`14,704,640` bytes (`14.02 MB`)**
- Existing `submission_events` rows: **`82`**
- New memory & BKT tables (empty schema + indexes including partial HNSW cosine index):

| Table | Total Size (Bytes) |
|---|---:|
| `student_memories` (incl. partial HNSW index) | `253,952` |
| `memory_update_jobs` | `81,920` |
| `memory_evidence` | `65,536` |
| `memory_audits` | `49,152` |
| `memory_settings` | `49,152` |
| `concept_mastery` | `40,960` |
| **Total (6 new tables + indexes)** | **`540,672` (~0.52 MB)** |

## 5. Known Limitations & Failure Cases

1. **Remote Neon Network Latency**: From the Windows dev workstation to Neon US-East (`ep-quiet-bread-...`), individual SQL round-trips measured `534–1142 ms` (cold connect `~5.6 s`). Consequently, `MEMORY_RETRIEVAL_TIMEOUT_MS` defaults to `1200 ms` (configurable down to `450 ms` for co-located Vercel/Neon regions).
2. **Upstash Redis DNS**: The configured `.env` `UPSTASH_REDIS_REST_URL` returned `ENOTFOUND` in local tests; rate limiting failed open cleanly and memory/BKT operate with zero Redis dependency.
3. **Small Synthetic Dataset**: With only 6 labelled scenarios and 14 candidate memories, Variant C/D precision (`88.9%`) and personalization (`83.3%`, 5/6 — one scenario ranked 3 domain memories ahead of the preference memory) reflect ranking behavior on controlled inputs rather than LLM diagnosis accuracy or hallucination reduction on real students.
4. **Live LLM Diagnosis Accuracy / Hallucination Delta**: Not benchmarked end-to-end against human-graded diagnoses in this run; deterministic ranking, grounding, injection resistance, and BKT ordering were tested directly.
5. **UI Browser Test**: `tests/mobile-navigation.test.ts` requires a running server at `http://localhost:3001` (`ERR_CONNECTION_REFUSED` when stopped).
6. **Pre-existing Playwright Headless Shell**: In `praxis-dynamic-diagnosis.test.ts`, Playwright Chromium executable was missing, so `PlaywrightExtractor` fell back to HTTP fetch as designed.

## 6. Reproducing

```bash
npx tsx scripts/benchmark-memory-rag.ts
```
