import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveAuthenticatedStudentId, memoryUnauthorizedResponse } from '@/lib/auth/session-user';
import { normalizeMemoryKey } from '@/lib/memory/extraction';
import { memoryService } from '@/lib/memory/service';
import type { MemoryType } from '@/lib/memory/types';

export const dynamic = 'force-dynamic';

const VALID_MEMORY_TYPES: MemoryType[] = [
  'short_term',
  'episodic',
  'semantic',
  'procedural',
  'preference',
  'progress',
];

const createMemorySchema = z.object({
  memoryType: z.enum(['short_term', 'episodic', 'semantic', 'procedural', 'preference', 'progress']),
  content: z.string().trim().min(5).max(1200),
  normalizedKey: z.string().trim().min(2).max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

/**
 * GET /api/memory
 * Inspects authenticated student's active learning memories and counts.
 */
export async function GET(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const typeParam = request.nextUrl.searchParams.get('type') as MemoryType | null;
    const memoryType =
      typeParam && VALID_MEMORY_TYPES.includes(typeParam) ? typeParam : undefined;
    const limit = Number(request.nextUrl.searchParams.get('limit') || '50');
    const offset = Number(request.nextUrl.searchParams.get('offset') || '0');

    const result = await memoryService.inspect(userId, { memoryType, limit, offset });
    const health = memoryService.getHealthStatus();

    return NextResponse.json({
      success: true,
      data: {
        memories: result.memories,
        total: result.total,
        countsByType: result.countsByType,
        settings: result.settings,
        health,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_FETCH_FAILED',
          message: error instanceof Error ? error.message : 'Failed to load learning memories.',
        },
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/memory
 * Saves an explicit student preference or procedural learning note when opted in.
 */
export async function POST(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const body = await request.json();
    const parsed = createMemorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_MEMORY_PAYLOAD',
            message: 'Invalid memory payload.',
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const { memoryType, content, normalizedKey, metadata } = parsed.data;
    const sourceId = `student_manual:${Date.now()}`;
    const result = await memoryService.saveCandidate(userId, {
      memoryType,
      content,
      normalizedKey: normalizedKey
        ? normalizeMemoryKey(memoryType, normalizedKey)
        : normalizeMemoryKey(memoryType, content.slice(0, 48)),
      confidence: 0.95,
      importance: memoryType === 'preference' ? 0.85 : 0.75,
      source: 'user_correction',
      sourceId,
      metadata: metadata ?? {},
      evidences: [
        {
          evidenceType: 'user_statement',
          sourceId,
          summary: 'Explicit student-authored learning preference or note',
          confidence: 0.95,
        },
      ],
    });

    if (result.action === 'skipped_disabled') {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'MEMORY_DISABLED',
            message: 'Personal memory is disabled. Enable learning memory in settings first.',
          },
        },
        { status: 409 }
      );
    }

    if (result.action === 'skipped_validation' || result.action === 'skipped_tombstone') {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'MEMORY_REJECTED',
            message: result.reason || 'Memory rejected by validation or tombstone rule.',
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_SAVE_FAILED',
          message: error instanceof Error ? error.message : 'Failed to save memory.',
        },
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/memory
 * Deletes ALL personal memories for the authenticated student and cancels pending jobs.
 */
export async function DELETE(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const res = await memoryService.deleteAll(userId);
    return NextResponse.json({
      success: true,
      data: res,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_DELETE_ALL_FAILED',
          message: error instanceof Error ? error.message : 'Failed to delete memories.',
        },
      },
      { status: 500 }
    );
  }
}
