import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_FALLBACK_ROOT = path.resolve(__dirname, '../../../../.tmp/uploads');

function isPlaceholder(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith('your-');
}

export function isSupabaseStorageConfigured(): boolean {
  return (
    !isPlaceholder(env.SUPABASE_URL) &&
    !isPlaceholder(env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

let supabaseClient: SupabaseClient | null = null;
let loggedFallbackNotice = false;

function normalizeSupabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.origin;
  } catch {
    return rawUrl.trim().replace(/\/rest\/v1\/?$/, '');
  }
}

function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseStorageConfigured()) {
    if (!loggedFallbackNotice) {
      loggedFallbackNotice = true;
      console.warn(
        `[storage] Placeholder or missing Supabase Storage credentials detected; using local disk fallback at "${LOCAL_FALLBACK_ROOT}"`,
      );
    }
    return null;
  }

  if (!supabaseClient) {
    supabaseClient = createClient(
      normalizeSupabaseUrl(env.SUPABASE_URL!),
      env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          persistSession: false,
        },
      },
    );
  }

  return supabaseClient;
}

function resolveLocalPath(storageKey: string): string {
  const normalizedKey = storageKey.replace(/^\/+/, '');
  const resolved = path.resolve(LOCAL_FALLBACK_ROOT, normalizedKey);
  if (
    resolved !== LOCAL_FALLBACK_ROOT &&
    !resolved.startsWith(`${LOCAL_FALLBACK_ROOT}${path.sep}`)
  ) {
    throw new Error(`Invalid storage key path: ${storageKey}`);
  }
  return resolved;
}

export async function uploadFileToStorage(
  storageKey: string,
  buffer: Buffer,
  mimeType: string,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    const filePath = resolveLocalPath(storageKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);
    return;
  }

  const { error } = await client.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .upload(storageKey, buffer, {
      contentType: mimeType,
      upsert: true,
    });

  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }
}

export async function getFileBufferFromStorage(
  storageKey: string,
): Promise<Buffer> {
  const client = getSupabaseClient();
  if (!client) {
    const filePath = resolveLocalPath(storageKey);
    return fs.readFile(filePath);
  }

  const { data, error } = await client.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .download(storageKey);

  if (error || !data) {
    throw new Error(
      `Supabase Storage download failed for key "${storageKey}": ${
        error?.message ?? 'Empty response'
      }`,
    );
  }

  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function deleteFileFromStorage(storageKey: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    const filePath = resolveLocalPath(storageKey);
    try {
      await fs.unlink(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
    return;
  }

  const { error } = await client.storage
    .from(env.SUPABASE_STORAGE_BUCKET)
    .remove([storageKey]);

  if (error) {
    throw new Error(`Supabase Storage delete failed: ${error.message}`);
  }
}
