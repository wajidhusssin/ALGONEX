export type CTraderOAuthTokenValidation =
  | { valid: true; accessToken: string; refreshToken: string; expiresInSeconds: number }
  | { valid: false };

function ownDataField(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

/**
 * Validate the untrusted token endpoint payload before encrypting or persisting it.
 * OAuth access and refresh tokens are opaque strings; preserve their bytes exactly.
 */
export function validateCTraderOAuthTokenResponse(value: unknown): CTraderOAuthTokenValidation {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { valid: false };
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return { valid: false };

    const errorCode = ownDataField(value, 'errorCode');
    if (errorCode !== undefined && errorCode !== null && errorCode !== '') return { valid: false };

    const accessToken = ownDataField(value, 'accessToken');
    const refreshToken = ownDataField(value, 'refreshToken');
    const rawExpiry = ownDataField(value, 'expiresIn');
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' ||
        accessToken.length === 0 || refreshToken.length === 0 ||
        accessToken.length > 8192 || refreshToken.length > 8192 ||
        accessToken.trim() !== accessToken || refreshToken.trim() !== refreshToken ||
        /[\\u0000-\\u001f\\u007f]/.test(accessToken) ||
        /[\\u0000-\\u001f\\u007f]/.test(refreshToken)) return { valid: false };

    const expiresInSeconds = typeof rawExpiry === 'number'
      ? rawExpiry
      : typeof rawExpiry === 'string' && rawExpiry.trim() !== ''
        ? Number(rawExpiry)
        : NaN;
    if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds < 60 || expiresInSeconds > 5184000) {
      return { valid: false };
    }
    return { valid: true, accessToken, refreshToken, expiresInSeconds };
  } catch {
    return { valid: false };
  }
}
