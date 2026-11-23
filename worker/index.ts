import { createCbtApp } from './app';
import type { WorkerEnv } from './types';

const app = createCbtApp();

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    // Route all /api/* requests to Hono REST API
    if (url.pathname.startsWith('/api/')) {
      return app.fetch(request, env);
    }

    // Serve media from R2 if configured and requested
    if (url.pathname.startsWith('/media/') && env.MEDIA_BUCKET) {
      const key = url.pathname.replace(/^\/media\//, '');
      const obj = await env.MEDIA_BUCKET.get(key);
      if (!obj) {
        return new Response('Media tidak ditemukan', { status: 404 });
      }
      const headers = new Headers();
      headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/webp');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(await obj.arrayBuffer(), { headers });
    }

    // Fallback to Cloudflare Workers Static Assets (SPA routing handled by wrangler.toml)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('CBT Asesmen Madrasah — MTsN 3 Bombana Worker Active', { status: 200 });
  },
};
