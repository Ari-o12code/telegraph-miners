// An error whose message is safe to show a caller.
export class PublicError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badInput = (message) => new PublicError(400, "bad_input", message);
export const notCovered = (message) => new PublicError(422, "not_covered", message);
export const notFound = (message) => new PublicError(404, "not_found", message);
export const unavailable = (message) => new PublicError(503, "source_unavailable", message);
