import { createHash } from 'node:crypto';

import { Timestamp } from 'firebase-admin/firestore';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { HttpsError } from 'firebase-functions/v2/https';

import { db } from './firebaseAdmin';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Fixed one-hour window per caller network address, stored in the server-only `rateLimits` collection (the rules'
 * catch-all denies it to clients). The address is stored only as a salted hash. Each document carries `expireAt`, so a
 * Firestore TTL policy on that field (see README) can delete old windows; without one they are simply overwritten.
 *
 * Mobile networks put many phones behind one address, so the limit (a business setting) is set well above what one
 * person needs. Its job is to stop a script from checking or guessing across thousands of numbers.
 */
export async function enforceIpRateLimit(request: CallableRequest, bucket: string, maxPerHour: number): Promise<void> {
  const ip = request.rawRequest.ip ?? request.rawRequest.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const key = createHash('sha256').update(`${process.env.GCLOUD_PROJECT}:${bucket}:${ip}`).digest('hex');
  const ref = db.collection('rateLimits').doc(key);
  const now = Date.now();

  const allowed = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    const fresh = !data || typeof data.windowStart !== 'number' || now - data.windowStart >= HOUR_MS;
    const count = fresh ? 1 : Number(data.count ?? 0) + 1;

    if (!fresh && count > maxPerHour) return false;

    tx.set(ref, {
      bucket,
      windowStart: fresh ? now : data.windowStart,
      count,
      expireAt: Timestamp.fromMillis((fresh ? now : data.windowStart) + 2 * HOUR_MS),
    });
    return true;
  });

  if (!allowed) {
    throw new HttpsError('resource-exhausted', 'Too many attempts from this network. Please try again in an hour.');
  }
}
