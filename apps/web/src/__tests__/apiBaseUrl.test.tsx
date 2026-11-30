import { describe, expect, it } from 'vitest';
import { resolveApiBaseUrl } from '../store/apiSlice';

describe('resolveApiBaseUrl', () => {
  it('defaults to /api when VITE_API_BASE_URL is unset or blank', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api');
    expect(resolveApiBaseUrl('')).toBe('/api');
    expect(resolveApiBaseUrl('   ')).toBe('/api');
  });

  it('normalizes production backend URLs with or without trailing slash or /api suffix', () => {
    expect(resolveApiBaseUrl('https://kora-api.onrender.com/api')).toBe(
      'https://kora-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('https://kora-api.onrender.com/api/')).toBe(
      'https://kora-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('https://kora-api.onrender.com')).toBe(
      'https://kora-api.onrender.com/api',
    );
    expect(resolveApiBaseUrl('https://kora-api.onrender.com/')).toBe(
      'https://kora-api.onrender.com/api',
    );
  });
});
