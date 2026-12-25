import { NextRequest, NextResponse } from 'next/server';
import { resolveAuthenticatedStudentId } from '@/lib/auth/session-user';
import { processUserMemoryJobs, processPendingMemoryJobsBatch } from '@/lib/memory/lifecycle';

export const dynamic = 'force-dynamic';

async function handleCronJobs(request: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');
    const isVercelCron = request.headers.get('x-vercel-cron') === '1';

    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
      const batch = await processPendingMemoryJobsBatch(25);
      return NextResponse.json({ success: true, scope: 'batch', data: batch });
    }

    if (!cronSecret && isVercelCron) {
      const batch = await processPendingMemoryJobsBatch(25);
      return NextResponse.json({ success: true, scope: 'vercel_cron', data: batch });
    }

    // Authenticated student can safely flush their own pending durable jobs
    const userId = await resolveAuthenticatedStudentId(request);
    if (!userId) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Valid CRON_SECRET or student authentication required.',
          },
        },
        { status: 401 }
      );
    }

    const userRes = await processUserMemoryJobs(userId, { maxJobs: 8, timeoutMs: 3500 });
    return NextResponse.json({ success: true, scope: 'student', data: userRes });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'MEMORY_JOBS_FAILED',
          message: error instanceof Error ? error.message : 'Failed to process memory update jobs.',
        },
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleCronJobs(request);
}

export async function POST(request: NextRequest) {
  return handleCronJobs(request);
}
