/**
 * Vercel Edge Function CORS & Audio-Range Proxy for Navidrome / Subsonic / Jellyfin.
 * Route: /api/proxy?url=<encoded_target_url>
 */
export const config = {
  runtime: 'edge',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Range, Authorization, X-Emby-Authorization, X-Emby-Token',
  'Access-Control-Expose-Headers':
    'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(req.url);
  const target = reqUrl.searchParams.get('url');
  if (!target) {
    return new Response(JSON.stringify({ error: 'Missing url parameter' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  let parsedTarget: URL;
  try {
    parsedTarget = new URL(target);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid target URL' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  if (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') {
    return new Response(JSON.stringify({ error: 'Unsupported protocol' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const forwardHeaders = new Headers();
  for (const key of [
    'accept',
    'content-type',
    'range',
    'authorization',
    'x-emby-authorization',
    'x-emby-token',
  ]) {
    const val = req.headers.get(key);
    if (val) forwardHeaders.set(key, val);
  }

  try {
    const upstream = await fetch(parsedTarget.toString(), {
      method: req.method,
      headers: forwardHeaders,
      body:
        req.method === 'GET' || req.method === 'HEAD'
          ? undefined
          : await req.arrayBuffer(),
    });

    const outHeaders = new Headers(CORS_HEADERS);
    for (const h of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'cache-control',
      'etag',
    ]) {
      const v = upstream.headers.get(h);
      if (v) outHeaders.set(h, v);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: outHeaders,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: 'Upstream request failed',
        detail: err instanceof Error ? err.message : String(err),
      }),
      {
        status: 502,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      },
    );
  }
}
