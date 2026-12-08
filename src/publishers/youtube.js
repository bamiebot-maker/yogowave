import fs from 'node:fs';
import { Readable } from 'node:stream';
import { google } from 'googleapis';
import { formatCaption, getCredentialsStatus } from './format.js';
import { resolveLocalMediaPath } from '../store.js';

export async function publishToYouTube(post, { dryRun = false, env = process.env } = {}) {
  const creds = getCredentialsStatus(env);
  const mediaType = post.media?.type || 'none';
  const title = (post.title || `Day ${post.day || 1} Update`).slice(0, 100);
  const description = [
    formatCaption(post),
    post.videoScript ? `\n---\n${post.videoScript}` : ''
  ].join('').trim();
  const privacyStatus = post.youtubePrivacy || env.YOUTUBE_DEFAULT_PRIVACY || 'private';

  if (mediaType !== 'video' || (!post.media?.localPath && !post.media?.publicUrl)) {
    return {
      ok: false,
      dryRun,
      platform: 'youtube',
      error: 'YouTube requires a video file (.mp4/.mov) or public video URL.'
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: 'youtube',
      configured: creds.youtube,
      preview: {
        title,
        description: description.slice(0, 200),
        privacyStatus,
        source: post.media.localPath || post.media.publicUrl
      }
    };
  }

  if (!creds.youtube) {
    return {
      ok: false,
      platform: 'youtube',
      error: 'Missing YouTube OAuth credentials (YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN).'
    };
  }

  const oauth2Client = new google.auth.OAuth2(
    env.YOUTUBE_CLIENT_ID.trim(),
    env.YOUTUBE_CLIENT_SECRET.trim()
  );
  oauth2Client.setCredentials({ refresh_token: env.YOUTUBE_REFRESH_TOKEN.trim() });

  const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

  let mediaStream;
  if (post.media.localPath) {
    const filePath = resolveLocalMediaPath(post.media.localPath);
    mediaStream = fs.createReadStream(filePath);
  } else {
    const res = await fetch(post.media.publicUrl);
    if (!res.ok || !res.body) {
      throw new Error(`Failed to fetch remote video for YouTube (${res.status})`);
    }
    mediaStream = Readable.fromWeb(res.body);
  }

  const tags = Array.isArray(post.hashtags)
    ? post.hashtags.map((t) => t.replace(/^#/, '')).filter(Boolean)
    : [];

  const inserted = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: {
        title,
        description,
        tags,
        categoryId: '28'
      },
      status: {
        privacyStatus
      }
    },
    media: {
      body: mediaStream
    }
  });

  const videoId = inserted?.data?.id;
  return {
    ok: true,
    platform: 'youtube',
    id: videoId,
    url: videoId ? `https://youtu.be/${videoId}` : null,
    privacyStatus
  };
}
