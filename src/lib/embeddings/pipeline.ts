import { prisma } from '@/lib/db/prisma';
import { computeSignedFeatureVector } from '@/lib/rag/retrieval-algorithms';
import { recordEmbeddingCall } from '@/lib/diagnosis/telemetry';

/**
 * Generate a zero-mean deterministic semantic/lexical embedding vector
 * via signed feature hashing over unigrams, bigrams, and character trigrams.
 * Unlike positive-orthant hashing, unrelated texts yield cosine similarity ~0.0.
 */
function generateMockEmbedding(text: string, dimensions: number = 1536): number[] {
  return computeSignedFeatureVector(text, dimensions);
}

/**
 * Generate semantic embedding using deterministic zero-mean signed feature hashing
 */
export async function generateEmbedding(
  text: string,
  model: string = 'text-embedding-3-small'
): Promise<number[] | null> {
  if (!text || !text.trim()) return null;
  recordEmbeddingCall(1);
  return generateMockEmbedding(text, model === 'text-embedding-3-large' ? 3072 : 1536);
}

/**
 * Preprocess failure description to optimize embedding generation
 */
export function buildFailureEmbeddingContent(
  problemTitle: string,
  difficulty: string,
  topics: string[],
  status: string,
  code: string,
  error?: string
): string {
  const parts = [
    `Problem: ${problemTitle} (${difficulty})`,
    `Topics: ${topics.join(', ')}`,
    `Status: ${status}`,
  ];

  if (error) {
    parts.push(`Error Context: ${error}`);
  }

  const codeLines = code.split('\n');
  const codeSnippet = codeLines.length > 20
    ? [...codeLines.slice(0, 10), '... [omitted lines] ...', ...codeLines.slice(-10)].join('\n')
    : code;

  parts.push(`Code structure: ${codeSnippet}`);
  return parts.join(' | ');
}

/**
 * Save an embedding to the database
 */
export async function saveTextEmbedding(
  content: string,
  sourceType: 'SubmissionEvent' | 'DiagnosisResult' | 'Problem',
  sourceId: string,
  model: string = 'text-embedding-3-small'
): Promise<void> {
  const embedding = await generateEmbedding(content, model);

  await prisma.textEmbedding.create({
    data: {
      content,
      embedding: embedding as any,
      embeddingModel: model,
      sourceType,
      sourceId
    }
  });
}
