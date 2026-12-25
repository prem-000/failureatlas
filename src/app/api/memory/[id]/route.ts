import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveAuthenticatedStudentId, memoryUnauthorizedResponse } from '@/lib/auth/session-user';
import { memoryService } from '@/lib/memory/service';

export const dynamic = 'force-dynamic';

const patchMemorySchema = z.object({
  content: z.string().trim().min(3).max(1200),
  memoryType: z
    .enum(['short_term', 'episodic', 'semantic', 'procedural', 'preference', 'progress'])
    .optional(),
});

/**
 * PATCH /api/memory/[id]
 * Corrects a specific memory owned by the authenticated student.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchMemorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_MEMORY_CORRECTION',
            message: 'Content must be between 3 and 1200 characters.',
          },
        },
        { status: 400 }
      );
    }

    const result = await memoryService.correct(
      userId,
      id,
      parsed.data.content,
      parsed.data.memoryType
    );

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.error.includes('not found') ? 'NOT_FOUND' : 'CORRECTION_REJECTED',
            message: result.error,
          },
        },
        { status: result.error.includes('not found') ? 404 : 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { memory: result.memory },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_UPDATE_FAILED',
          message: error instanceof Error ? error.message : 'Failed to update memory.',
        },
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/memory/[id]
 * Deletes a single memory owned by the authenticated student and cancels related pending jobs.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const { id } = await context.params;
    const result = await memoryService.deleteOne(userId, id);
    if (!result.deleted) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: 'Memory not found or does not belong to authenticated student.',
          },
        },
        { status: 404 }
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
          code: 'MEMORY_DELETE_FAILED',
          message: error instanceof Error ? error.message : 'Failed to delete memory.',
        },
      },
      { status: 500 }
    );
  }
}
