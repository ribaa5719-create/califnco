import type { DecodedIdToken } from 'firebase-admin/auth';

import { getFirebaseAdmin } from './firebase-admin';
import { HttpError } from './http';

export type IdTokenVerifier = (
  token: string,
  checkRevoked: boolean
) => Promise<DecodedIdToken>;

export async function authenticateRequest(
  request: Request,
  verifyIdToken?: IdTokenVerifier
): Promise<DecodedIdToken> {
  const authorization = request.headers.get('authorization');
  const match = authorization?.match(/^Bearer[ \t]+([^\s,]+)$/i);
  if (!match?.[1]) {
    throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  }

  try {
    const verifier =
      verifyIdToken ??
      ((token, checkRevoked) => getFirebaseAdmin().auth.verifyIdToken(token, checkRevoked));
    return await verifier(match[1], true);
  } catch {
    throw new HttpError(401, 'unauthenticated', 'Your sign-in is invalid or expired.');
  }
}
