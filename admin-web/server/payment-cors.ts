import { jsonResponse } from './http';

const allowedMethods = new Set(['POST']);
const allowedHeaders = new Set(['authorization', 'content-type']);

function configuredOrigins(): Set<string> {
  const values = process.env.PAYMENTS_ALLOWED_ORIGINS?.split(',') ?? [];
  const origins = new Set<string>();
  for (const value of values) {
    const configured = value.trim();
    if (!configured) {
      continue;
    }
    let url: URL;
    try {
      url = new URL(configured);
    } catch {
      throw new Error('PAYMENTS_ALLOWED_ORIGINS contains an invalid origin.');
    }
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.origin !== configured ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error('PAYMENTS_ALLOWED_ORIGINS must contain exact origins only.');
    }
    origins.add(url.origin);
  }
  return origins;
}

function corsHeaders(origin: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  });
}

function forbiddenOrigin(): Response {
  return jsonResponse(403, {
    error: { code: 'origin-not-allowed', message: 'This origin is not allowed.' },
  });
}

export async function withPaymentCors(
  request: Request,
  handler: () => Promise<Response>
): Promise<Response> {
  const origins = configuredOrigins();
  const origin = request.headers.get('origin');

  if (request.method === 'OPTIONS') {
    if (!origin || !origins.has(origin)) {
      return forbiddenOrigin();
    }
    const requestedMethod = request.headers
      .get('access-control-request-method')
      ?.toUpperCase();
    const requestedHeaders = (request.headers.get('access-control-request-headers') ?? '')
      .split(',')
      .map((header) => header.trim().toLowerCase())
      .filter(Boolean);
    if (
      !requestedMethod ||
      !allowedMethods.has(requestedMethod) ||
      requestedHeaders.some((header) => !allowedHeaders.has(header))
    ) {
      return jsonResponse(403, {
        error: { code: 'preflight-not-allowed', message: 'This request is not allowed.' },
      });
    }
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (origin && !origins.has(origin)) {
    return forbiddenOrigin();
  }

  const response = await handler();
  if (!origin) {
    return response;
  }
  const headers = new Headers(response.headers);
  for (const [name, value] of corsHeaders(origin)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
