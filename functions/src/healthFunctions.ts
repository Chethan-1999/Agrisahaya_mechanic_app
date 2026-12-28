import { logger } from 'firebase-functions/v2';
import { onRequest } from 'firebase-functions/v2/https';

import { auth, db } from './lib/firebaseAdmin';
import { failedChecks } from './lib/health';
import { SETTINGS_DOC_PATH } from './shared/settings';

// Shorter than an uptime monitor's own timeout (usually 30 s), so an outage is reported as a 503, not as no answer.
const CHECK_TIMEOUT_MS = 8_000;

/**
 * Public URL for an uptime monitor (docs/monitoring.md): 200 when Firestore and Auth both answer, 503 when either does
 * not. When Functions itself is down the URL fails too. Plain HTTP, not a callable, because monitors send GET or HEAD.
 *
 * Anyone can call it, so the response never says what failed (the logs do) and maxInstances limits what a flood costs.
 */
export const health = onRequest({ region: 'asia-south1', invoker: 'public', maxInstances: 2 }, async (request, response) => {
  response.set('Cache-Control', 'no-store');

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.set('Allow', 'GET, HEAD').status(405).json({ status: 'error' });
    return;
  }

  const failures = await failedChecks(
    {
      firestore: () => db.doc(SETTINGS_DOC_PATH).get(),
      auth: () => auth.listUsers(1),
    },
    CHECK_TIMEOUT_MS,
  );

  const names = Object.keys(failures);
  for (const name of names) logger.error(`Health check failed: ${name}`, failures[name]);

  response.status(names.length ? 503 : 200).json({ status: names.length ? 'error' : 'ok' });
});
