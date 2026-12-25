import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
const createId = () => randomUUID();
import { generateDiagnosisV2, DatabaseGateError } from '../../src/lib/diagnosis/generator-v2';
import {
  NO_HISTORY_GATE_MESSAGE,
  hasUsableDiagnosticEvidence,
  type HistoryGateResult,
  type StudentSubmissionRecord,
} from '../../src/lib/diagnosis/history-gate';
import { createJWT } from '../../src/lib/auth/resolve-user';
import { POST as generateRoutePost } from '../../src/app/api/diagnosis/generate/route';
import { POST as analyzeRoutePost } from '../../src/app/api/submissions/analyze/route';
import { POST as explainRoutePost } from '../../src/app/api/submissions/[id]/explain/route';
import { groqClient } from '../../src/lib/api/groq-client';

function loadEnv() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

async function runTests() {
  loadEnv();
  if (!process.env.MEMORY_RETRIEVAL_TIMEOUT_MS) {
    process.env.MEMORY_RETRIEVAL_TIMEOUT_MS = '6000';
  }
  let passed = 0;

  // 1. Usable diagnostic evidence check excludes empty submissions
  const emptySub = {
    id: 's0',
    eventId: 'e0',
    userId: 'u0',
    problemId: 'p0',
    platform: 'leetcode',
    status: 'Wrong Answer',
    language: 'python3',
    code: '   ',
    failedTestCase: null,
    runtime: null,
    memory: null,
    testCasesPassed: null,
    totalTestCases: null,
    attemptNumber: 1,
    timestamp: new Date(),
    problem: { id: 'p0', slug: 'two-sum', title: 'Two Sum', platform: 'leetcode', difficulty: 'Easy', topics: ['Array'], url: null },
    evidence: [],
    failureExplanation: null,
    codeEvidence: null,
    networkEvidence: null,
    behaviorEvidence: null,
    diagnosis: null,
  } as StudentSubmissionRecord;
  assert.equal(hasUsableDiagnosticEvidence(emptySub), false);
  assert.equal(hasUsableDiagnosticEvidence({ ...emptySub, code: 'def twoSum(): pass' }), true);
  assert.equal(hasUsableDiagnosticEvidence({ ...emptySub, codeEvidence: { id: 'ce1' } }), true);
  passed++;
  console.log('1. ✓ hasUsableDiagnosticEvidence rejects blank attempts without evidence');

  // 2. Unit gate: ZERO LLM, embedding, memory, graph, external, or web calls on no_history
  let memoryCalls = 0;
  let extCalls = 0;
  let webCalls = 0;
  let graphCalls = 0;
  let llmCalls = 0;

  groqClient.setMockHandler(async () => {
    llmCalls++;
    return { content: '{}', keyUsed: 'mock-key' };
  });

  try {
    const emptyGate: HistoryGateResult = {
      status: 'no_history',
      userId: 'new_student_1',
      totalSubmissions: 0,
      distinctProblemsCount: 0,
      acceptedProblemsCount: 0,
      unresolvedProblemsCount: 0,
      problemSummaries: [],
      submissions: [],
      message: NO_HISTORY_GATE_MESSAGE,
    };

    const diag = await generateDiagnosisV2({
      userId: 'new_student_1',
      userQuery: 'Explain binary search and also diagnose my mistakes',
      preloadedHistoryGate: emptyGate,
      allowLlm: true,
      memoryRetrieverOverride: async () => {
        memoryCalls++;
        return { memories: [], provider: 'native_neon', enabled: true, degraded: false, latencyMs: 1 };
      },
      externalRetrieverOverride: async () => {
        extCalls++;
        return [];
      },
      webSearchProviderOverride: {
        search: async () => {
          webCalls++;
          return [];
        },
      },
      pageRankOverride: async () => {
        graphCalls++;
        return [];
      },
    });

    assert.equal(diag.kind, 'dynamic_query');
    if (diag.kind === 'dynamic_query') {
      assert.equal(diag.status, 'NO_HISTORY');
      assert.equal(diag.code, 'NO_HISTORY');
      assert.equal(diag.practiceUrl, '/problems');
      assert.equal(diag.explanation, NO_HISTORY_GATE_MESSAGE);
      assert.equal(diag.telemetry?.llmCalls, 0);
      assert.equal(diag.telemetry?.embeddingCalls, 0);
      assert.equal(diag.telemetry?.memoryRetrievalCalls, 0);
      assert.equal(diag.telemetry?.externalDatasetCalls, 0);
      assert.equal(diag.telemetry?.webResearchCalls, 0);
    }
    assert.equal(memoryCalls, 0);
    assert.equal(extCalls, 0);
    assert.equal(webCalls, 0);
    assert.equal(graphCalls, 0);
    assert.equal(llmCalls, 0);
    passed++;
    console.log('2. ✓ No-history gate blocks LLM, embeddings, memory, graph, external, and web calls');

    // 3. DB error produces distinct retryable DatabaseGateError (never misreported as no_history)
    await assert.rejects(
      () =>
        generateDiagnosisV2({
          userId: 'u_err',
          userQuery: 'diagnose me',
          preloadedHistoryGate: {
            ...emptyGate,
            status: 'db_error',
            message: 'Simulated connection timeout',
          },
        }),
      (err: unknown) => err instanceof DatabaseGateError
    );
    passed++;
    console.log('3. ✓ DB check failure throws distinct DatabaseGateError');

    // 4. Eligible history with empty/unavailable memory falls back cleanly to Hybrid RAG
    const eligibleGate: HistoryGateResult = {
      status: 'eligible',
      userId: 'eligible_1',
      totalSubmissions: 1,
      distinctProblemsCount: 1,
      acceptedProblemsCount: 0,
      unresolvedProblemsCount: 1,
      problemSummaries: [
        {
          problemId: 'p1',
          slug: 'binary-search',
          title: 'Binary Search',
          platform: 'leetcode',
          difficulty: 'Easy',
          topics: ['Binary Search'],
          attemptCount: 1,
          acceptedCount: 0,
          failedCount: 1,
          hasAccepted: false,
          latestStatus: 'Wrong Answer',
          effectiveStatus: 'Wrong Answer',
          latestTimestamp: new Date(),
          statuses: ['Wrong Answer'],
        },
      ],
      submissions: [
        {
          ...emptySub,
          id: 'sub_el_1',
          eventId: 'ev_el_1',
          userId: 'eligible_1',
          code: 'while left < right:\n  mid = (left + right) // 2',
          problem: {
            id: 'p1',
            slug: 'binary-search',
            title: 'Binary Search',
            platform: 'leetcode',
            difficulty: 'Easy',
            topics: ['Binary Search'],
            url: 'https://leetcode.com/problems/binary-search/',
          },
        },
      ],
    };

    const fallbackDiag = await generateDiagnosisV2({
      userId: 'eligible_1',
      userQuery: 'Why did my Binary Search fail?',
      preloadedHistoryGate: eligibleGate,
      allowLlm: false,
      skipMemoryWrite: true,
      pageRankOverride: async () => [],
      memoryRetrieverOverride: async () => ({
        memories: [],
        provider: 'native_neon',
        enabled: true,
        degraded: true,
        fallbackReason: 'memory_timeout',
        latencyMs: 450,
      }),
    });
    assert.equal(fallbackDiag.kind, 'dynamic_query');
    if (fallbackDiag.kind === 'dynamic_query') {
      assert.equal(fallbackDiag.status, 'OK');
      assert.equal(fallbackDiag.memoryMetadata?.degraded, true);
      assert.equal(fallbackDiag.evidenceStatus?.memoryUsed, false);
      assert.ok(fallbackDiag.explanation.length > 20);
    }
    passed++;
    console.log('4. ✓ Eligible student with empty/degraded memory falls back to Hybrid RAG cleanly');
  } finally {
    groqClient.setMockHandler(null);
  }

  // 5. Live API route integration against real Neon DB (new account -> NO_HISTORY across ALL 3 AI endpoints,
  //    then add preference-only memory -> STILL NO_HISTORY, then add 1 qualifying submission -> unlocked,
  //    then delete submission -> NO_HISTORY again!)
  if (process.env.DATABASE_URL) {
    const { prisma } = await import('../../src/lib/db/prisma');
    const { memoryService } = await import('../../src/lib/memory/service');
    const { normalizeMemoryKey } = await import('../../src/lib/memory/extraction');

    const newUserId = `gate_e2e_${createId().slice(0, 8)}`;
    const probSlug = `gate-test-prob-${createId().slice(0, 6)}`;
    let createdProbId: string | null = null;
    let createdSubId: string | null = null;

    try {
      await prisma.user.create({
        data: { id: newUserId, email: `${newUserId}@praxis.local` },
      });

      // Add a memory preference WITHOUT any coding submission — must NOT unlock AI endpoints!
      await memoryService.updateSettings(newUserId, { memoryEnabled: true });
      const prefSave = await memoryService.saveCandidate(newUserId, {
        memoryType: 'preference',
        content: 'Student prefers Python step-by-step explanations.',
        normalizedKey: normalizeMemoryKey('preference', 'language_python'),
        confidence: 0.9,
        importance: 0.85,
        source: 'chat',
        sourceId: 'chat_pref_only',
        evidences: [{ evidenceType: 'user_statement', sourceId: 'chat_pref_only', summary: 'pref only' }],
      });
      if (prefSave.action !== 'created') {
        console.log('DEBUG prefSave:', JSON.stringify(prefSave, null, 2));
      }

      const jwt = await createJWT(newUserId);
      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt}`,
      };

      // Endpoint A: POST /api/diagnosis/generate (JSON)
      const genRes = await generateRoutePost(
        new NextRequest('http://localhost:3000/api/diagnosis/generate', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ query: 'Help me debug binary search' }),
        })
      );
      const genJson = await genRes.json();
      assert.equal(genJson.status, 'NO_HISTORY');
      assert.equal(genJson.code, 'NO_HISTORY');
      assert.equal(genJson.message, NO_HISTORY_GATE_MESSAGE);
      assert.equal(genJson.practiceUrl, '/problems');
      assert.equal(genJson.telemetry?.llmCalls ?? 0, 0);

      // Endpoint B: POST /api/submissions/analyze
      const analyzeRes = await analyzeRoutePost(
        new NextRequest('http://localhost:3000/api/submissions/analyze', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ submissionId: 'nonexistent' }),
        })
      );
      const analyzeJson = await analyzeRes.json();
      assert.equal(analyzeJson.status, 'NO_HISTORY');
      assert.equal(analyzeJson.code, 'NO_HISTORY');
      assert.equal(analyzeJson.message, NO_HISTORY_GATE_MESSAGE);

      // Endpoint C: POST /api/submissions/[id]/explain
      const explainRes = await explainRoutePost(
        new NextRequest('http://localhost:3000/api/submissions/nonexistent/explain', {
          method: 'POST',
          headers: authHeaders,
        }),
        { params: Promise.resolve({ id: 'nonexistent' }) }
      );
      const explainJson = await explainRes.json();
      assert.equal(explainJson.status, 'NO_HISTORY');
      assert.equal(explainJson.code, 'NO_HISTORY');
      assert.equal(explainJson.message, NO_HISTORY_GATE_MESSAGE);

      passed++;
      console.log('5. ✓ Preference-only memory does NOT unlock any of the 3 AI endpoints (all return NO_HISTORY)');

      // Insert first qualifying coding submission -> unlocks AI Diagnosis!
      const prob = await prisma.problem.create({
        data: {
          id: `prob_${createId().slice(0, 8)}`,
          platform: 'leetcode',
          slug: probSlug,
          title: 'Gate Verification Probe',
          difficulty: 'Easy',
          topics: ['Binary Search'],
        },
      });
      createdProbId = prob.id;

      const sub = await prisma.submissionEvent.create({
        data: {
          id: `sub_${createId().slice(0, 8)}`,
          eventId: `ev_${createId().slice(0, 8)}`,
          userId: newUserId,
          problemId: prob.id,
          sessionId: 'sess_gate_1',
          platform: 'leetcode',
          status: 'Wrong Answer',
          language: 'python3',
          code: 'def search(nums, target):\n  l, r = 0, len(nums)-1\n  while l < r:\n    mid = (l+r)//2\n    if nums[mid] < target: l = mid + 1\n    else: r = mid\n  return -1',
          timeSpent: 180,
          attemptNumber: 1,
          timestamp: new Date(),
        },
      });
      createdSubId = sub.id;

      // Ask an aggregate personal weakness question (no collision with canonical catalog problem names)
      const unlockedRes = await generateRoutePost(
        new NextRequest('http://localhost:3000/api/diagnosis/generate', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ query: 'What are my coding weaknesses and what should I study next?' }),
        })
      );
      const unlockedJson = await unlockedRes.json();
      assert.equal(unlockedJson.success, true);
      assert.notEqual(unlockedJson.status, 'NO_HISTORY');
      if (unlockedJson.diagnosisV2?.status !== 'OK') {
        console.log('DEBUG unlockedJson:', JSON.stringify(unlockedJson.diagnosisV2, null, 2));
      }
      assert.equal(unlockedJson.diagnosisV2?.kind, 'dynamic_query');
      assert.equal(unlockedJson.diagnosisV2?.status, 'OK');
      if ((unlockedJson.diagnosisV2?.memoryContext?.length ?? 0) < 1) {
        console.log('DEBUG unlocked memoryMetadata:', JSON.stringify(unlockedJson.diagnosisV2?.memoryMetadata, null, 2));
        console.log('DEBUG unlocked decisionMetadata:', JSON.stringify(unlockedJson.diagnosisV2?.decisionMetadata, null, 2));
      }
      assert.ok(
        (unlockedJson.diagnosisV2?.memoryContext?.length ?? 0) >= 1,
        'Opted-in unlocked student should receive saved Python preference as learning context'
      );

      // Delete history -> reverts immediately to NO_HISTORY!
      await prisma.submissionEvent.delete({ where: { id: createdSubId } });
      createdSubId = null;

      const deletedRes = await generateRoutePost(
        new NextRequest('http://localhost:3000/api/diagnosis/generate', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ query: 'Help me debug again' }),
        })
      );
      const deletedJson = await deletedRes.json();
      assert.equal(deletedJson.status, 'NO_HISTORY');

      passed++;
      console.log('6. ✓ First qualifying submission unlocks Diagnosis with memory; deleting history re-locks to NO_HISTORY');
    } finally {
      if (createdSubId) {
        await prisma.submissionEvent.deleteMany({ where: { id: createdSubId } }).catch(() => {});
      }
      if (createdProbId) {
        await prisma.problem.deleteMany({ where: { id: createdProbId } }).catch(() => {});
      }
      await prisma.user.deleteMany({ where: { id: newUserId } }).catch(() => {});
      await prisma.$disconnect();
    }
  }

  console.log(`\nALL INTEGRATION & NO-HISTORY GATE TESTS PASSED (${passed}/${passed})`);
}

runTests().catch((err) => {
  console.error('INTEGRATION TEST FAILED:', err);
  process.exit(1);
});
