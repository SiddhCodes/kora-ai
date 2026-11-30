import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    env: {
      GEMINI_API_KEY: 'your-gemini-api-key',
      SUPABASE_URL: 'your-supabase-url',
      SUPABASE_SERVICE_ROLE_KEY: 'your-supabase-service-role-key',
    },
  },
});
