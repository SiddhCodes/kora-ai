import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env, parseClientOrigins } from '../../src/config/env.js';
import { getRefreshCookieOptions } from '../../src/controllers/auth.controller.js';

describe('deployment configuration', () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalClientUrl = env.CLIENT_URL;

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
    env.CLIENT_URL = originalClientUrl;
  });

  it('parses single and comma-separated CLIENT_URL origins', () => {
    expect(parseClientOrigins('http://localhost:5173')).toEqual([
      'http://localhost:5173',
    ]);
    expect(
      parseClientOrigins(
        'https://kora-ai.vercel.app/, https://preview-kora.vercel.app ',
      ),
    ).toEqual([
      'https://kora-ai.vercel.app',
      'https://preview-kora.vercel.app',
    ]);
  });

  it('sets cross-origin secure cookie options in production and lax in non-production', () => {
    env.NODE_ENV = 'development';
    expect(getRefreshCookieOptions()).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/auth',
    });

    env.NODE_ENV = 'test';
    expect(getRefreshCookieOptions()).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/auth',
    });

    env.NODE_ENV = 'production';
    expect(getRefreshCookieOptions()).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/api/auth',
    });
  });

  it('enables trust proxy and allows comma-separated CORS origins with credentials', async () => {
    env.CLIENT_URL =
      'https://kora-ai.vercel.app,https://kora-ai-git-main.vercel.app';
    const app = createApp();

    expect(app.get('trust proxy')).toBe(1);

    const allowedRes = await request(app)
      .options('/api/auth/refresh')
      .set('Origin', 'https://kora-ai-git-main.vercel.app')
      .set('Access-Control-Request-Method', 'POST');

    expect(allowedRes.status).toBe(204);
    expect(allowedRes.headers['access-control-allow-origin']).toBe(
      'https://kora-ai-git-main.vercel.app',
    );
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    const disallowedRes = await request(app)
      .options('/api/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');

    expect(
      disallowedRes.headers['access-control-allow-origin'],
    ).toBeUndefined();
  });
});
