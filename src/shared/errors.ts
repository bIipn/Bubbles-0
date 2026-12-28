/** An error whose message is already written for the person using the app. */
export class AppError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; retryable?: boolean; cause?: unknown } = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

/** The app's own server couldn't be reached. Trying again often works. */
export class NetworkError extends AppError {
  constructor(message: string, cause?: unknown) {
    super(message, { retryable: true, cause });
    this.name = "NetworkError";
  }
}

export function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(typeof e === "string" ? e : "Something went wrong.");
}

/** A sentence worth putting on the screen. */
export function messageOf(e: unknown, fallback = "Something went wrong. Try again."): string {
  const text = e instanceof Error ? e.message.trim() : "";
  return text || fallback;
}

/** When the server didn't send a sentence of its own. */
export function friendlyStatus(status: number): string {
  if (status === 401 || status === 403) return "This page isn't allowed to do that.";
  if (status === 404) return "That isn't here any more.";
  if (status === 409) return "That couldn't be done just now. Try again in a moment.";
  if (status === 413) return "That's too big to send.";
  if (status === 429) return "That's too many requests at once. Wait a moment and try again.";
  if (status >= 500) return "The app ran into a problem. Try again.";
  return `The app answered with an error (${status}).`;
}

/** Writes the failure with enough context to find it again. Never logs secrets on purpose. */
export function logProblem(where: string, e: unknown, extra?: Record<string, unknown>): void {
  const err = asError(e);
  if (extra) console.error(`[${where}] ${err.message}`, extra, err);
  else console.error(`[${where}] ${err.message}`, err);
}
