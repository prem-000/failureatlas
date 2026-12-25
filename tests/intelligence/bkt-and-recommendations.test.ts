import assert from 'node:assert/strict';
import {
  DEFAULT_BKT_PARAMS,
  classifyMasteryStatus,
  computeMasteryUncertainty,
  slugifyConcept,
  updateBKTState,
  type BKTState,
} from '../../src/lib/intelligence/knowledge-tracing';
import { buildMasteryRecommendations } from '../../src/lib/intelligence/recommendations';

async function runTests() {
  let passed = 0;

  // 1. Initial uncertainty is high with 0 observations and drops with observations
  const unc0 = computeMasteryUncertainty(0.25, 0);
  const unc10 = computeMasteryUncertainty(0.85, 10);
  assert.ok(unc0 >= 0.75, `Expected high initial uncertainty, got ${unc0}`);
  assert.ok(unc10 < unc0, `Expected uncertainty to decrease with evidence (${unc10} < ${unc0})`);
  passed++;
  console.log('1. ✓ BKT uncertainty decreases monotonically with verified observations');

  // 2. Repeated Accepted submissions increase P(known) and expand SM-2 interval
  let state: BKTState = {
    pKnown: DEFAULT_BKT_PARAMS.pInit,
    pInit: DEFAULT_BKT_PARAMS.pInit,
    pLearn: DEFAULT_BKT_PARAMS.pLearn,
    pGuess: DEFAULT_BKT_PARAMS.pGuess,
    pSlip: DEFAULT_BKT_PARAMS.pSlip,
    uncertainty: unc0,
    observationCount: 0,
    correctCount: 0,
    incorrectCount: 0,
    intervalDays: 1,
    easeFactor: 2.5,
    repetitions: 0,
    nextReviewAt: null,
  };
  const t0 = new Date('2026-12-01T00:00:00Z');
  state = updateBKTState(state, true, t0);
  const afterOne = state.pKnown;
  assert.ok(afterOne > DEFAULT_BKT_PARAMS.pInit);
  for (let i = 1; i < 6; i++) {
    state = updateBKTState(state, true, new Date(t0.getTime() + i * 86400000));
  }
  assert.ok(state.pKnown >= 0.85, `Expected mastery >= 0.85 after 6 ACs, got ${state.pKnown}`);
  assert.ok(state.intervalDays >= 6, `Expected SM-2 interval >= 6d, got ${state.intervalDays}`);
  assert.equal(classifyMasteryStatus(state.pKnown, state.uncertainty, state.observationCount), 'mastered');
  passed++;
  console.log('2. ✓ Repeated verified AC submissions raise mastery & SM-2 review interval');

  // 3. Failure drops P(known) and resets spaced repetition interval to 1 day
  const beforeFail = state.pKnown;
  state = updateBKTState(state, false, new Date('2026-12-10T00:00:00Z'));
  assert.ok(state.pKnown < beforeFail, 'Failure must reduce P(known)');
  assert.equal(state.intervalDays, 1, 'Failure must reset spaced repetition interval to 1 day');
  assert.equal(state.repetitions, 0);
  passed++;
  console.log('3. ✓ Failed submission lowers P(known) and resets spaced repetition interval');

  // 4. Low observation count is explicitly labeled uncertain
  assert.equal(classifyMasteryStatus(0.9, 0.72, 1), 'uncertain');
  assert.equal(slugifyConcept('Two Pointers & Sliding Window'), 'two-pointers-sliding-window');
  passed++;
  console.log('4. ✓ Low-evidence concepts explicitly labeled uncertain');

  // 5. Recommendations prioritize overdue/low-mastery concepts ahead of mastered concepts
  const now = new Date('2026-12-25T00:00:00Z');
  const recs = buildMasteryRecommendations(
    [
      {
        id: '1',
        conceptSlug: 'binary-search',
        conceptName: 'Binary Search',
        pKnown: 0.28,
        uncertainty: 0.42,
        observationCount: 5,
        correctCount: 1,
        incorrectCount: 4,
        lastObservationAt: '2026-12-20T00:00:00Z',
        nextReviewAt: '2026-12-21T00:00:00Z',
        intervalDays: 1,
        easeFactor: 1.9,
        repetitions: 0,
        statusLabel: 'needs_review',
      },
      {
        id: '2',
        conceptSlug: 'hash-table',
        conceptName: 'Hash Table',
        pKnown: 0.93,
        uncertainty: 0.28,
        observationCount: 10,
        correctCount: 9,
        incorrectCount: 1,
        lastObservationAt: '2026-12-24T00:00:00Z',
        nextReviewAt: '2027-01-15T00:00:00Z',
        intervalDays: 22,
        easeFactor: 2.6,
        repetitions: 5,
        statusLabel: 'mastered',
      },
    ],
    { now }
  );
  assert.equal(recs[0]?.conceptSlug, 'binary-search');
  assert.equal(recs[0]?.urgency, 'due_now');
  assert.equal(recs[1]?.urgency, 'maintain');
  assert.ok(recs[0]!.priorityScore > recs[1]!.priorityScore);
  passed++;
  console.log('5. ✓ Spaced repetition recommends weak/overdue concepts before mastered ones');

  console.log(`\nALL BKT & INTELLIGENCE TESTS PASSED (${passed}/${passed})`);
}

runTests().catch((err) => {
  console.error('BKT TEST FAILED:', err);
  process.exit(1);
});
