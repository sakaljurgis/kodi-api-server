/** (the stack only: db and HTTP errors carry queries and requests with keys) */
export function logFailure(what: string, error: unknown): void {
  console.error(
    `${what} failed:`,
    error instanceof Error ? error.stack : error,
  );
}

/**
 * For a job nobody waits for: a failure is logged instead of becoming an
 * unhandled rejection.
 */
export function inBackground(what: string, job: Promise<unknown>): void {
  job.catch((error) => logFailure(what, error));
}
