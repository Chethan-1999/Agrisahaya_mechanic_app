export type HealthCheck = () => Promise<unknown>;

async function withTimeout(check: HealthCheck, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${timeoutMs} ms.`)), timeoutMs);
  });
  try {
    await Promise.race([check(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs every check at once and returns the ones that failed or timed out, by name. Empty means healthy. */
export async function failedChecks(checks: Record<string, HealthCheck>, timeoutMs: number): Promise<Record<string, unknown>> {
  const failures: Record<string, unknown> = {};
  await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      try {
        await withTimeout(check, timeoutMs);
      } catch (error) {
        failures[name] = error;
      }
    }),
  );
  return failures;
}
