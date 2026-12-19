export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {}
): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

export function errorResponse(error: unknown, scope: string): Response {
  if (error instanceof HttpError) {
    return jsonResponse(error.status, {
      error: { code: error.code, message: error.message },
    });
  }

  console.error(`[${scope}]`, error instanceof Error ? error.message : 'Unknown error');
  return jsonResponse(500, {
    error: { code: 'internal-error', message: 'The request could not be completed.' },
  });
}

export async function readJsonObject(
  request: Request,
  maxBytes = 32 * 1024
): Promise<Record<string, unknown>> {
  const raw = await readRawBody(request, maxBytes);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new HttpError(400, 'invalid-json', 'Request body must be valid JSON.');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'invalid-request', 'Request body must be an object.');
  }
  return value as Record<string, unknown>;
}

export async function readRawBody(
  request: Request,
  maxBytes: number
): Promise<Buffer> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new HttpError(413, 'request-too-large', 'Request body is too large.');
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return Buffer.alloc(0);
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'request-too-large', 'Request body is too large.');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes);
}

export function requireString(
  value: unknown,
  label: string,
  { minLength = 1, maxLength = 500 }: { minLength?: number; maxLength?: number } = {}
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length < minLength ||
    value.length > maxLength
  ) {
    throw new HttpError(400, 'invalid-request', `${label} is invalid.`);
  }
  return value.trim();
}

export function requireDocumentId(value: unknown, label: string): string {
  const id = requireString(value, label, { maxLength: 128 });
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new HttpError(400, 'invalid-request', `${label} is invalid.`);
  }
  return id;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
