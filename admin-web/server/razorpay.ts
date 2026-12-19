import { HttpError, isRecord, requireString } from './http';

const paymentLinksEndpoint = 'https://api.razorpay.com/v1/payment_links';

export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

export interface CreatedPaymentLink {
  id: string;
  shortUrl: string;
}

export class RazorpayRequestError extends Error {
  constructor(
    message: string,
    readonly definitiveFailure: boolean
  ) {
    super(message);
    this.name = 'RazorpayRequestError';
  }
}

export function getRazorpayCredentials(): RazorpayCredentials {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error('Razorpay server credentials are not configured.');
  }
  if (!keyId.startsWith('rzp_test_')) {
    throw new HttpError(
      503,
      'test-mode-required',
      'Checkout is restricted to Razorpay Test Mode.'
    );
  }
  return { keyId, keySecret };
}

function getEndpoint(): string {
  const mockUrl = process.env.RAZORPAY_MOCK_URL;
  if (process.env.NODE_ENV !== 'test' || !mockUrl) {
    return paymentLinksEndpoint;
  }

  let parsed: URL;
  try {
    parsed = new URL(mockUrl);
  } catch {
    throw new Error('The Razorpay mock URL is invalid.');
  }
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/v1/payment_links'
  ) {
    throw new Error('The Razorpay mock must use the loopback payment-links endpoint.');
  }
  return parsed.toString();
}

export async function createPaymentLink(
  credentials: RazorpayCredentials,
  body: Record<string, unknown>
): Promise<CreatedPaymentLink> {
  let response: Response;
  try {
    response = await fetch(getEndpoint(), {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${credentials.keyId}:${credentials.keySecret}`
        ).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new RazorpayRequestError(
      'Razorpay request outcome is unknown.',
      false
    );
  }

  if (!response.ok) {
    const definitiveFailure =
      response.status >= 400 &&
      response.status < 500 &&
      ![408, 409, 429].includes(response.status);
    throw new RazorpayRequestError(
      `Razorpay returned HTTP ${response.status}.`,
      definitiveFailure
    );
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new RazorpayRequestError(
      'Razorpay returned an unreadable response.',
      false
    );
  }
  if (!isRecord(result)) {
    throw new RazorpayRequestError('Razorpay response is invalid.', false);
  }

  const id = requireString(result.id, 'Payment Link ID', { maxLength: 128 });
  const shortUrl = requireString(result.short_url, 'Payment Link URL', {
    maxLength: 2048,
  });
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(shortUrl);
  } catch {
    throw new RazorpayRequestError('Razorpay returned an invalid URL.', false);
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.username ||
    parsedUrl.password ||
    !(parsedUrl.hostname === 'rzp.io' || parsedUrl.hostname.endsWith('.razorpay.com'))
  ) {
    throw new RazorpayRequestError('Razorpay returned an untrusted URL.', false);
  }

  return { id, shortUrl };
}
