import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SseEventSchema } from '@kora/shared';
import { createApp } from '../../src/app.js';
import { connectDb, disconnectDb } from '../../src/config/db.js';
import { connectRedis, disconnectRedis } from '../../src/config/redis.js';
import { ensureVectorIndexes } from '../../src/config/vectorIndexes.js';
import { ChatMemoryModel } from '../../src/models/ChatMemory.js';
import { DocumentModel } from '../../src/models/Document.js';
import { DocumentChunkModel } from '../../src/models/DocumentChunk.js';
import { MessageModel } from '../../src/models/Message.js';
import { ThreadModel } from '../../src/models/Thread.js';
import { UserModel } from '../../src/models/User.js';

describe('@kora/api integration', () => {
  const app = createApp();
  let server: http.Server;
  let baseUrl = '';

  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    await connectRedis();
    await ensureVectorIndexes({ maxAttempts: 1, retryDelayMs: 100 });

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await Promise.all([
        MessageModel.deleteMany({ userId: { $in: createdUserIds } }),
        ThreadModel.deleteMany({ userId: { $in: createdUserIds } }),
        ChatMemoryModel.deleteMany({ userId: { $in: createdUserIds } }),
        DocumentChunkModel.deleteMany({ userId: { $in: createdUserIds } }),
        DocumentModel.deleteMany({ userId: { $in: createdUserIds } }),
        UserModel.deleteMany({ _id: { $in: createdUserIds } }),
      ]);
    }

    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await Promise.allSettled([disconnectDb(), disconnectRedis()]);
  });

  it('supports auth lifecycle: register -> me -> refresh rotation -> logout', async () => {
    const email = `auth-test-${Date.now()}@example.com`;
    const agent = request.agent(app);

    const registerRes = await agent.post('/api/auth/register').send({
      name: 'Auth User',
      email,
      password: 'Password123!',
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.user.email).toBe(email);
    expect(registerRes.body.accessToken).toBeTypeOf('string');
    createdUserIds.push(registerRes.body.user.id);

    const setCookieHeader = registerRes.headers['set-cookie'];
    expect(setCookieHeader).toBeDefined();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${registerRes.body.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(email);

    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTypeOf('string');

    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);

    const afterLogoutRefresh = await agent.post('/api/auth/refresh');
    expect(afterLogoutRefresh.status).toBe(401);
  });

  it('handles document upload, hybrid search citations, SSE chat, cross-chat recall, and tenant isolation', async () => {
    const suffix = Date.now();

    const regA = await request(app).post('/api/auth/register').send({
      name: 'Alice Tenant',
      email: `alice-int-${suffix}@example.com`,
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    createdUserIds.push(regA.body.user.id);
    const tokenA: string = regA.body.accessToken;

    const regB = await request(app).post('/api/auth/register').send({
      name: 'Bob Tenant',
      email: `bob-int-${suffix}@example.com`,
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);
    createdUserIds.push(regB.body.user.id);
    const tokenB: string = regB.body.accessToken;

    // Upload document for User A
    const docBuffer = Buffer.from(
      '# Kora Storage\nKora AI uses Supabase Storage for uploaded files and MongoDB for vector chunks.\n',
      'utf8',
    );
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', docBuffer, {
        filename: 'storage-notes.md',
        contentType: 'text/markdown',
      });
    expect(uploadRes.status).toBe(202);
    const docId: string = uploadRes.body.document.id;

    // Wait for async ingestion to reach ready
    let docStatus = uploadRes.body.document.status;
    for (let i = 0; i < 30 && docStatus === 'processing'; i++) {
      await delay(200);
      const poll = await request(app)
        .get(`/api/documents/${docId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(poll.status).toBe(200);
      docStatus = poll.body.document.status;
    }
    expect(docStatus).toBe('ready');

    // Hybrid search by User A returns citations
    const searchA = await request(app)
      .post('/api/documents/search')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ query: 'Supabase Storage uploaded files', documentIds: [docId] });
    expect(searchA.status).toBe(200);
    expect(searchA.body.citations.length).toBeGreaterThan(0);

    // Tenant isolation: User B cannot view, delete, or search User A's doc
    const hijackGet = await request(app)
      .get(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(hijackGet.status).toBe(404);

    const hijackSearch = await request(app)
      .post('/api/documents/search')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ query: 'Supabase Storage', documentIds: [docId] });
    expect(hijackSearch.status).toBe(200);
    expect(hijackSearch.body.chunks).toHaveLength(0);

    // Helper for reading SSE events from real HTTP server
    const streamChat = async (
      token: string,
      payload: { threadId?: string; content: string; documentIds?: string[] },
    ) => {
      const res = await fetch(`${baseUrl}/api/chat/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(200);
      const raw = await res.text();
      return raw
        .split('\n\n')
        .flatMap((frame) => frame.split('\n'))
        .filter((line) => line.startsWith('data: '))
        .map((line) => SseEventSchema.parse(JSON.parse(line.slice(6))));
    };

    // Document Q&A SSE stream with citations
    const docEvents = await streamChat(tokenA, {
      content: 'Which storage backend does Kora AI use for uploaded files?',
      documentIds: [docId],
    });
    const docMeta = docEvents.find((e) => e.type === 'meta');
    const docDone = docEvents.find((e) => e.type === 'done');
    expect(docMeta).toBeDefined();
    expect(docMeta?.citations.length).toBeGreaterThan(0);
    expect(docDone).toBeDefined();

    // Thread 1: seed cross-chat memory
    const t1Events = await streamChat(tokenA, {
      content:
        'My deployment region is ap-south-1 and my primary database is MongoDB.',
    });
    const t1Meta = t1Events.find((e) => e.type === 'meta');
    expect(t1Meta).toBeDefined();

    // Wait for async indexTurnMemory
    let indexed = false;
    for (let i = 0; i < 25; i++) {
      const memRes = await request(app)
        .get('/api/chat/memories')
        .set('Authorization', `Bearer ${tokenA}`);
      if (
        memRes.body.memories.some(
          (m: { content: string }) =>
            m.content.includes('ap-south-1') && m.content.includes('MongoDB'),
        )
      ) {
        indexed = true;
        break;
      }
      await delay(150);
    }
    expect(indexed).toBe(true);

    // Thread 2: cross-chat recall
    const t2Events = await streamChat(tokenA, {
      content: 'Which deployment region and database did I mention earlier?',
    });
    const t2Meta = t2Events.find((e) => e.type === 'meta');
    const t2Text = t2Events
      .filter((e) => e.type === 'token')
      .map((e) => e.delta)
      .join('');
    expect(t2Meta).toBeDefined();
    expect(t2Meta?.recalledMemoriesCount).toBeGreaterThan(0);
    expect(t2Text).toContain('ap-south-1');
    expect(t2Text).toContain('MongoDB');

    // User B cannot access User A's threads
    const hijackThread = await request(app)
      .get(`/api/chat/threads/${t1Meta!.threadId}/messages`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(hijackThread.status).toBe(404);

    // Cleanup User A document cleanly
    const delDoc = await request(app)
      .delete(`/api/documents/${docId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(delDoc.status).toBe(200);
  });
});
