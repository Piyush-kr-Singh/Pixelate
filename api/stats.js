import { Redis } from '@upstash/redis';

const PHOTOS_KEY = 'pixelate:photos';
const USERS_KEY = 'pixelate:users';
const HEADERS = { 'Cache-Control': 'no-store' };

function getRedis({ readOnly = false } = {}) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    (readOnly ? process.env.KV_REST_API_READ_ONLY_TOKEN : undefined);
  if (!url || !token) return null;
  return new Redis({ url, token });
}

function isSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    new URL(request.url).host
  )
    .split(',')[0]
    .trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function GET() {
  const redis = getRedis({ readOnly: true });
  if (!redis) {
    console.error('Stats endpoint missing Redis REST env vars');
    return Response.json({ error: 'Stats store not configured' }, { status: 503, headers: HEADERS });
  }

  try {
    const [photos, users] = await redis.mget(PHOTOS_KEY, USERS_KEY);
    return Response.json(
      { photos: Number(photos) || 0, users: Number(users) || 0 },
      { headers: HEADERS }
    );
  } catch (err) {
    console.error('Failed to read Pixelate stats:', err);
    return Response.json({ error: 'Failed to read stats' }, { status: 500, headers: HEADERS });
  }
}

export async function POST(request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403, headers: HEADERS });
  }

  const redis = getRedis();
  if (!redis) {
    console.error('Stats endpoint missing Redis REST env vars');
    return Response.json({ error: 'Stats store not configured' }, { status: 503, headers: HEADERS });
  }

  let newUser = false;
  try {
    const body = await request.json();
    newUser = body?.newUser === true;
  } catch {
    // Allow empty POST bodies to increment photo count safely.
  }

  try {
    const p = redis.pipeline();
    p.incr(PHOTOS_KEY);
    if (newUser) p.incr(USERS_KEY);
    else p.get(USERS_KEY);
    const [photos, users] = await p.exec();

    return Response.json(
      { photos: Number(photos) || 0, users: Number(users) || 0 },
      { headers: HEADERS }
    );
  } catch (err) {
    console.error('Failed to increment Pixelate stats:', err);
    return Response.json({ error: 'Failed to update stats' }, { status: 500, headers: HEADERS });
  }
}
