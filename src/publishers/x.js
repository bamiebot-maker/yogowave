import fs from 'node:fs/promises';
import path from 'node:path';
import { TwitterApi } from 'twitter-api-v2';
import { formatCaption, getCredentialsStatus } from './format.js';
import { resolveLocalMediaPath } from '../store.js';

function guessMimeType(filePathOrUrl, mediaType) {
  const lower = (filePathOrUrl || '').toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return mediaType === 'video' ? 'video/mp4' : 'image/jpeg';
}

function getMediaCategory(mimeType, mediaType) {
  if (mimeType === 'image/gif') return 'tweet_gif';
  if (mediaType === 'video' || mimeType.startsWith('video/')) return 'tweet_video';
  return 'tweet_image';
}

export async function publishToX(post, { dryRun = false, env = process.env } = {}) {
  const text = formatCaption(post, 280);
  const creds = getCredentialsStatus(env);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: 'x',
      configured: creds.x,
      preview: { text, mediaType: post.media?.type || 'none' }
    };
  }

  if (!creds.x) {
    return {
      ok: false,
      platform: 'x',
      error: 'Missing X API credentials (X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET).'
    };
  }

  const client = new TwitterApi({
    appKey: env.X_API_KEY.trim(),
    appSecret: env.X_API_SECRET.trim(),
    accessToken: env.X_ACCESS_TOKEN.trim(),
    accessSecret: env.X_ACCESS_SECRET.trim()
  });

  let mediaId = null;
  if (post.media && post.media.type !== 'none') {
    if (post.media.localPath) {
      const filePath = resolveLocalMediaPath(post.media.localPath);
      await fs.access(filePath);
      const mimeType = guessMimeType(filePath, post.media.type);
      mediaId = await client.v2.uploadMedia(filePath, {
        media_type: mimeType,
        media_category: getMediaCategory(mimeType, post.media.type)
      });
    } else if (post.media.publicUrl) {
      const res = await fetch(post.media.publicUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch media URL for X (${res.status})`);
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      const rawType = (res.headers.get('content-type') || '').split(';')[0].trim();
      const mimeType = rawType || guessMimeType(path.basename(post.media.publicUrl), post.media.type);
      mediaId = await client.v2.uploadMedia(buffer, {
        media_type: mimeType,
        media_category: getMediaCategory(mimeType, post.media.type)
      });
    }
  }

  const tweetPayload = mediaId
    ? { text, media: { media_ids: [mediaId] } }
    : { text };

  const created = await client.v2.tweet(tweetPayload);
  const tweetId = created?.data?.id;

  return {
    ok: true,
    platform: 'x',
    id: tweetId,
    url: tweetId ? `https://x.com/i/web/status/${tweetId}` : null
  };
}
