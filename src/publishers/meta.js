import fs from 'node:fs/promises';
import path from 'node:path';
import { formatCaption, getCredentialsStatus } from './format.js';
import { resolveLocalMediaPath, resolvePublicMediaUrl } from '../store.js';

function graphBase(env = process.env) {
  const version = env.META_GRAPH_VERSION?.trim() || 'v22.0';
  return `https://graph.facebook.com/${version}`;
}

async function graphRequest(url, options, fetchImpl = fetch) {
  const res = await fetchImpl(url, options);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const msg = json?.error?.message || `Meta Graph API error (${res.status})`;
    throw new Error(msg);
  }
  return json;
}

export async function publishToFacebook(post, { dryRun = false, env = process.env, fetchImpl = fetch } = {}) {
  const caption = formatCaption(post);
  const creds = getCredentialsStatus(env);
  const publicUrl = resolvePublicMediaUrl(post.media);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: 'facebook',
      configured: creds.facebook,
      preview: {
        message: caption,
        mediaType: post.media?.type || 'none',
        publicUrl
      }
    };
  }

  if (!creds.facebook) {
    return {
      ok: false,
      platform: 'facebook',
      error: 'Missing Facebook Page credentials (META_PAGE_ID, META_PAGE_ACCESS_TOKEN).'
    };
  }

  const pageId = env.META_PAGE_ID.trim();
  const token = env.META_PAGE_ACCESS_TOKEN.trim();
  const base = graphBase(env);
  const mediaType = post.media?.type || 'none';

  if (mediaType === 'video') {
    if (publicUrl) {
      const body = new URLSearchParams({
        file_url: publicUrl,
        description: caption,
        access_token: token
      });
      const data = await graphRequest(`${base}/${pageId}/videos`, { method: 'POST', body }, fetchImpl);
      return { ok: true, platform: 'facebook', id: data.id, url: `https://www.facebook.com/${data.id}` };
    }
    if (post.media?.localPath) {
      const filePath = resolveLocalMediaPath(post.media.localPath);
      const buffer = await fs.readFile(filePath);
      const form = new FormData();
      form.append('source', new Blob([buffer]), path.basename(filePath));
      form.append('description', caption);
      form.append('access_token', token);
      const data = await graphRequest(`${base}/${pageId}/videos`, { method: 'POST', body: form }, fetchImpl);
      return { ok: true, platform: 'facebook', id: data.id, url: `https://www.facebook.com/${data.id}` };
    }
  }

  if (mediaType === 'image') {
    if (publicUrl) {
      const body = new URLSearchParams({
        url: publicUrl,
        caption,
        access_token: token
      });
      const data = await graphRequest(`${base}/${pageId}/photos`, { method: 'POST', body }, fetchImpl);
      return { ok: true, platform: 'facebook', id: data.post_id || data.id };
    }
    if (post.media?.localPath) {
      const filePath = resolveLocalMediaPath(post.media.localPath);
      const buffer = await fs.readFile(filePath);
      const form = new FormData();
      form.append('source', new Blob([buffer]), path.basename(filePath));
      form.append('caption', caption);
      form.append('access_token', token);
      const data = await graphRequest(`${base}/${pageId}/photos`, { method: 'POST', body: form }, fetchImpl);
      return { ok: true, platform: 'facebook', id: data.post_id || data.id };
    }
  }

  const body = new URLSearchParams({ message: caption, access_token: token });
  const data = await graphRequest(`${base}/${pageId}/feed`, { method: 'POST', body }, fetchImpl);
  return { ok: true, platform: 'facebook', id: data.id };
}

export async function publishToInstagram(post, { dryRun = false, env = process.env, fetchImpl = fetch } = {}) {
  const caption = formatCaption(post, 2200);
  const creds = getCredentialsStatus(env);
  const mediaType = post.media?.type || 'none';
  const publicUrl = resolvePublicMediaUrl(post.media);

  if (mediaType === 'none' || !publicUrl) {
    return {
      ok: false,
      dryRun,
      platform: 'instagram',
      error: 'Instagram requires a public HTTPS image or video URL (set Media URL or PUBLIC_BASE_URL).'
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform: 'instagram',
      configured: creds.instagram,
      preview: { caption, mediaType, publicUrl }
    };
  }

  if (!creds.instagram) {
    return {
      ok: false,
      platform: 'instagram',
      error: 'Missing Instagram credentials (META_IG_USER_ID, META_PAGE_ACCESS_TOKEN).'
    };
  }

  const igUserId = env.META_IG_USER_ID.trim();
  const token = env.META_PAGE_ACCESS_TOKEN.trim();
  const base = graphBase(env);

  const createParams = new URLSearchParams({ caption, access_token: token });
  if (mediaType === 'video') {
    createParams.set('media_type', 'REELS');
    createParams.set('video_url', publicUrl);
  } else {
    createParams.set('image_url', publicUrl);
  }

  const container = await graphRequest(
    `${base}/${igUserId}/media`,
    { method: 'POST', body: createParams },
    fetchImpl
  );

  // Poll container readiness (especially required for Reels/video processing)
  for (let attempt = 0; attempt < 15; attempt++) {
    const statusRes = await graphRequest(
      `${base}/${container.id}?fields=status_code&access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
      fetchImpl
    );
    if (statusRes.status_code === 'FINISHED') break;
    if (statusRes.status_code === 'ERROR' || statusRes.status_code === 'EXPIRED') {
      throw new Error(`Instagram media processing failed (${statusRes.status_code})`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  const publishParams = new URLSearchParams({
    creation_id: container.id,
    access_token: token
  });
  const published = await graphRequest(
    `${base}/${igUserId}/media_publish`,
    { method: 'POST', body: publishParams },
    fetchImpl
  );

  return {
    ok: true,
    platform: 'instagram',
    id: published.id
  };
}
