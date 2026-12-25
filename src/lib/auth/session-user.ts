import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getTokenFromHeader, verifyToken } from '@/lib/auth/jwt';
import { resolveUserId } from '@/lib/auth/resolve-user';

/**
 * Resolves the authenticated student identity from verified credentials ONLY
 * (Authorization Bearer JWT, X-API-Key, or verified auth-token cookie).
 * Never trusts userId in URL params or JSON bodies.
 */
export async function resolveAuthenticatedStudentId(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get('authorization');
  const token = getTokenFromHeader(authHeader || undefined);
  if (token) {
    const payload = await verifyToken(token);
    if (payload?.userId) {
      return String(payload.userId);
    }
  }

  const resolved = await resolveUserId(request);
  if (resolved.userId) {
    return resolved.userId;
  }

  const cookieUser = await auth(request);
  if (cookieUser?.id) {
    return cookieUser.id;
  }

  return null;
}

export function memoryUnauthorizedResponse() {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication required to access student learning memory.',
      },
    },
    { status: 401 }
  );
}
