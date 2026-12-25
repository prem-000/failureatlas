import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  sanitizeMermaidSource,
  sanitizeRenderedMermaidSvg,
} from '../src/components/diagnosis/SafeMermaidDiagram';
import {
  parseMarkdownBlocks,
  stripMarkdownForPreview,
  hasMermaidBlock,
} from '../src/components/diagnosis/DiagnosisMarkdown';
import { synthesizeDeterministicExplanation } from '../src/lib/diagnosis/query-explainer';
import { validateAnswer } from '../src/lib/diagnosis/answer-verifier';
import { interpretDeterministically } from '../src/lib/diagnosis/query-interpreter';
import { generateDiagnosisV2 } from '../src/lib/diagnosis/generator-v2';

console.log('🧪 [Test] Running Diagnosis Chat Canvas Removal & Safe Mermaid Test Suite...\n');

// ─── 1. Structural Check: Interactive Canvas Removed from Diagnosis Chat ─────
console.log('1. Verifying Interactive Canvas component & imports are removed from Diagnosis Chat...');

const dynamicGraphPanelPath = path.resolve(
  __dirname,
  '../src/components/diagnosis/panels/DynamicGraphPanel.tsx'
);
assert.strictEqual(
  fs.existsSync(dynamicGraphPanelPath),
  false,
  'DynamicGraphPanel.tsx must be deleted'
);

const diagnosisUiFiles = [
  path.resolve(__dirname, '../src/app/diagnosis/page.tsx'),
  path.resolve(__dirname, '../src/components/diagnosis/ChatBubbleV2.tsx'),
  path.resolve(__dirname, '../src/components/diagnosis/DiagnosisMarkdown.tsx'),
  path.resolve(__dirname, '../src/components/diagnosis/SafeMermaidDiagram.tsx'),
  path.resolve(__dirname, '../src/components/diagnosis/panels/DynamicExplanationPanel.tsx'),
  path.resolve(__dirname, '../src/components/diagnosis/panels/PlanDiagramPanel.tsx'),
  path.resolve(__dirname, '../src/hooks/useDiagnosisData.ts'),
];

for (const filePath of diagnosisUiFiles) {
  const source = fs.readFileSync(filePath, 'utf8');
  assert(
    !/from\s+['"]reactflow['"]/.test(source) && !/reactflow\/dist\/style\.css/.test(source),
    `${path.basename(filePath)} must NOT import reactflow`
  );
  assert(
    !/DynamicGraphPanel/.test(source),
    `${path.basename(filePath)} must NOT reference DynamicGraphPanel`
  );
  assert(
    !/Interactive Canvas/i.test(source),
    `${path.basename(filePath)} must NOT contain Interactive Canvas controls`
  );
  assert(
    !/GraphLayoutEngine/.test(source),
    `${path.basename(filePath)} must NOT import GraphLayoutEngine`
  );
}

// Verify failure graph elsewhere in Praxis is preserved
const roadmapTabPath = path.resolve(__dirname, '../src/app/graph/components/RoadmapTab.tsx');
const pipelineGraphPath = path.resolve(__dirname, '../src/components/ui/PipelineGraph.tsx');
assert(fs.readFileSync(roadmapTabPath, 'utf8').includes("from 'reactflow'"), 'Graph page RoadmapTab must preserve reactflow');
assert(fs.readFileSync(pipelineGraphPath, 'utf8').includes("from 'reactflow'"), 'PipelineGraph must preserve reactflow');
console.log('  ✓ Pass: Interactive Canvas removed from Diagnosis Chat; failure graph elsewhere preserved.\n');

// ─── 2. Safe Mermaid Sanitization Tests ──────────────────────────────────────
console.log('2. Testing Mermaid strict source and SVG sanitization...');

const maliciousMermaid = `%%{init: {"securityLevel": "loose"}}%%
flowchart TD
  A["Start <img src=x onerror=alert(1)>"] --> B["<scr<script>ipt>evil</script>End"]
  click A "https://evil.example.com" "Open"
  href B "javascript:alert(1)"
  C["data:text/html,<script>alert(1)</script>"]`;

const sanitizedSrc = sanitizeMermaidSource(maliciousMermaid);
assert(!sanitizedSrc.code.includes('securityLevel'), 'Init directive must be stripped');
assert(!/^\s*click\b/im.test(sanitizedSrc.code), 'click directives must be stripped');
assert(!/^\s*href\b/im.test(sanitizedSrc.code), 'href directives must be stripped');
assert(!/javascript:/i.test(sanitizedSrc.code), 'javascript: URIs must be stripped');
assert(!/data\s*:/i.test(sanitizedSrc.code), 'data: URIs must be stripped');
assert(!/<img|<script|onerror/i.test(sanitizedSrc.code), 'Untrusted HTML tags must be stripped');
assert(sanitizedSrc.blockedConstructs.includes('init-directive'));
assert(sanitizedSrc.blockedConstructs.includes('interactive-link'));
assert(sanitizedSrc.blockedConstructs.includes('html-tag'));

const unsafeSvg = `<svg xmlns="http://www.w3.org/2000/svg">
  <style>@import url("https://evil.com/x.css"); .edge { marker-end: url(#arrow); }</style>
  <script>alert(1)</script>
  <foreignObject><div>html</div></foreignObject>
  <a href="https://evil.com" xlink:href="javascript:alert(1)" onclick="alert(2)">
    <g onclick="alert(3)"><text>Node</text></g>
  </a>
</svg>`;

const sanitizedSvg = sanitizeRenderedMermaidSvg(unsafeSvg);
assert(sanitizedSvg !== null, 'Valid SVG shell should remain renderable after stripping dangerous nodes');
assert(!/<script/i.test(sanitizedSvg), 'SVG <script> must be stripped');
assert(!/<foreignObject/i.test(sanitizedSvg), 'SVG <foreignObject> must be stripped');
assert(!/<a\b/i.test(sanitizedSvg), 'Interactive <a> tags must be removed');
assert(!/onclick=/i.test(sanitizedSvg), 'Inline event handlers must be stripped');
assert(!/href=/i.test(sanitizedSvg), 'href attributes must be stripped');
assert(!/@import/i.test(sanitizedSvg), '@import CSS rules must be stripped');
assert(sanitizedSvg.includes('url(#arrow)'), 'Local SVG marker url(#arrow) must be preserved');
assert(sanitizedSvg.includes('Node'), 'Node text must be preserved');
assert.strictEqual(sanitizeRenderedMermaidSvg('<div>not svg</div>'), null, 'Non-SVG markup must be rejected');
console.log('  ✓ Pass: Untrusted init directives, HTML, scripts, and interactive links neutralized.\n');

// ─── 3. Markdown, Code Block & Inline Mermaid Parsing Tests ──────────────────
console.log('3. Testing Markdown, code blocks, and inline Mermaid fenced block parsing...');

const mixedMarkdown = `# Traversal Overview

Use a queue to visit nodes level by level.

\`\`\`python
from collections import deque
def bfs(start):
    q = deque([start])
    return q
\`\`\`

\`\`\`mermaid
flowchart TD
  A["Start"] --> B["Visit"]
\`\`\`

See [safe link](https://cp-algorithms.com) or [unsafe link](javascript:alert(1)).`;

const blocks = parseMarkdownBlocks(mixedMarkdown);
assert.strictEqual(blocks[0]?.type, 'heading');
assert.strictEqual(blocks[1]?.type, 'paragraph');
assert.strictEqual(blocks[2]?.type, 'code');
if (blocks[2]?.type === 'code') {
  assert.strictEqual(blocks[2].language, 'python');
  assert(blocks[2].content.includes('deque'));
}
assert.strictEqual(blocks[3]?.type, 'mermaid');
if (blocks[3]?.type === 'mermaid') {
  assert.strictEqual(blocks[3].closed, true);
  assert(blocks[3].content.includes('flowchart TD'));
}
assert.strictEqual(hasMermaidBlock(mixedMarkdown), true);

const preview = stripMarkdownForPreview(mixedMarkdown);
assert(!preview.includes('```mermaid'), 'Preview must strip raw mermaid fences');
assert(!preview.includes('deque([start])'), 'Preview must strip fenced code blocks');
assert(preview.includes('Use a queue to visit nodes level by level.'), 'Preview must keep readable prose');

// Unclosed streaming mermaid block must not throw
const streamingBlocks = parseMarkdownBlocks('Explaining...\n```mermaid\nflowchart TD\n  A -->');
assert.strictEqual(streamingBlocks.length, 2);
assert.strictEqual(streamingBlocks[1]?.type, 'mermaid');
if (streamingBlocks[1]?.type === 'mermaid') {
  assert.strictEqual(streamingBlocks[1].closed, false);
}
console.log('  ✓ Pass: Markdown, code blocks, inline Mermaid, and streaming fences parsed cleanly.\n');

// ─── 4. Diagnosis Output Instructions & Verifier Tests ───────────────────────
console.log('4. Testing diagnosis output generation and verifier behavior...');

const simpleQuery = interpretDeterministically('What is a monotonic stack?', null, { hasCode: false });
const simpleExpl = synthesizeDeterministicExplanation({
  query: simpleQuery,
  historicalEvidence: [],
  webEvidence: [],
});
assert(!simpleExpl.explanation.includes('interactive execution diagram'), 'Must not mention removed interactive canvas');
assert(!hasMermaidBlock(simpleExpl.explanation), 'Must not force a Mermaid diagram on every answer');

const diagramExpl = synthesizeDeterministicExplanation({
  query: simpleQuery,
  historicalEvidence: [],
  webEvidence: [],
  diagramMermaid: 'flowchart TD\n  A["Push"] --> B["Pop Larger"]',
});
assert(hasMermaidBlock(diagramExpl.explanation), 'Should embed Mermaid fenced block when diagramMermaid is supplied');

async function verifyAsync() {
  const validation = await validateAnswer(simpleQuery, diagramExpl, [], []);
  assert.strictEqual(validation.isValid, true, 'Answer with inline Mermaid block must pass verifier checks');

  const diagV2 = await generateDiagnosisV2({
    userId: 'canvas_test_user',
    userQuery: 'Show me the flowchart of BFS traversal',
    allowLlm: false,
    preloadedHistoryGate: {
      status: 'eligible',
      userId: 'canvas_test_user',
      totalSubmissions: 1,
      distinctProblemsCount: 1,
      acceptedProblemsCount: 0,
      unresolvedProblemsCount: 1,
      problemSummaries: [
        {
          problemId: 'p1',
          slug: 'binary-tree-level-order-traversal',
          title: 'Binary Tree Level Order Traversal',
          platform: 'leetcode',
          difficulty: 'Medium',
          topics: ['Breadth-First Search', 'Tree'],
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
          id: 'sub_1',
          eventId: 'ev_1',
          userId: 'canvas_test_user',
          problemId: 'p1',
          platform: 'leetcode',
          status: 'Wrong Answer',
          language: 'python',
          code: 'from collections import deque\nq = deque([root])',
          failedTestCase: null,
          runtime: null,
          memory: null,
          testCasesPassed: null,
          totalTestCases: null,
          attemptNumber: 1,
          timestamp: new Date(),
          problem: {
            id: 'p1',
            slug: 'binary-tree-level-order-traversal',
            title: 'Binary Tree Level Order Traversal',
            platform: 'leetcode',
            difficulty: 'Medium',
            topics: ['Breadth-First Search', 'Tree'],
            url: 'https://leetcode.com/problems/binary-tree-level-order-traversal/',
          },
        },
      ],
    },
  });
  assert.strictEqual(diagV2.kind, 'dynamic_query');
  if (diagV2.kind === 'dynamic_query') {
    assert.strictEqual(diagV2.diagram, undefined, 'DynamicQueryDiagnosis must not attach interactive canvas diagram payload');
    assert(hasMermaidBlock(diagV2.explanation), 'Flowchart request should include an inline Mermaid fenced code block');
  }
  console.log('  ✓ Pass: Diagnosis output uses optional inline Mermaid fences without canvas payloads.\n');
  console.log('🎉 ALL DIAGNOSIS CANVAS REMOVAL TESTS PASSED!');
}

verifyAsync().catch((err) => {
  console.error('❌ Test suite failed:', err);
  process.exit(1);
});
