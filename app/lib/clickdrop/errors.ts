export class ClickDropError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "ClickDropError";
  }

  /** 401: key revoked/regenerated (deleting the C&D API integration issues a new key). */
  get isAuthError() {
    return this.status === 401;
  }

  /** 403: feature not on this account type (e.g. labels are OBA-only). */
  get isForbidden() {
    return this.status === 403;
  }

  get isRetryable() {
    return this.status === null || this.status === 429 || this.status >= 500;
  }
}

/**
 * A write (POST /orders) failed in a way where we cannot know whether Click & Drop
 * processed it (network drop or 5xx after send). The caller MUST reconcile by
 * looking the order up by orderReference before retrying, or it risks duplicates.
 */
export class ClickDropUncertainWriteError extends ClickDropError {
  constructor(message: string, status: number | null, body?: unknown) {
    super(message, status, body);
    this.name = "ClickDropUncertainWriteError";
  }
}
