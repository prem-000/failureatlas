import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveAuthenticatedStudentId, memoryUnauthorizedResponse } from '@/lib/auth/session-user';
import { memoryService } from '@/lib/memory/service';

export const dynamic = 'force-dynamic';

const settingsPatchSchema = z.object({
  memoryEnabled: z.boolean().optional(),
  shortTermEnabled: z.boolean().optional(),
  episodicEnabled: z.boolean().optional(),
  semanticEnabled: z.boolean().optional(),
  proceduralEnabled: z.boolean().optional(),
  preferenceEnabled: z.boolean().optional(),
  progressEnabled: z.boolean().optional(),
  retentionDays: z.number().int().min(7).max(730).optional(),
  consentVersion: z.string().trim().min(1).max(24).optional(),
});

/**
 * GET /api/memory/settings
 * Returns opt-in consent status, type controls, and memory provider compatibility health.
 */
export async function GET(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const [settings, health] = await Promise.all([
      memoryService.getSettings(userId),
      Promise.resolve(memoryService.getHealthStatus()),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        settings,
        health,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_SETTINGS_FETCH_FAILED',
          message: error instanceof Error ? error.message : 'Failed to read memory settings.',
        },
      },
      { status: 500 }
    );
  }
}

async function handleUpdate(request: NextRequest) {
  const userId = await resolveAuthenticatedStudentId(request);
  if (!userId) return memoryUnauthorizedResponse();

  try {
    const body = await request.json();
    const parsed = settingsPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'INVALID_SETTINGS_PAYLOAD',
            message: 'Invalid memory settings values.',
            details: parsed.error.flatten(),
          },
        },
        { status: 400 }
      );
    }

    const updated = await memoryService.updateSettings(userId, parsed.data);
    return NextResponse.json({
      success: true,
      data: {
        settings: updated,
        health: memoryService.getHealthStatus(),
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_SETTINGS_UPDATE_FAILED',
          message: error instanceof Error ? error.message : 'Failed to update memory settings.',
        },
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  return handleUpdate(request);
}

export async function POST(request: NextRequest) {
  return handleUpdate(request);
}
