import { publishToX } from './x.js';
import { publishToFacebook, publishToInstagram } from './meta.js';
import { publishToYouTube } from './youtube.js';

const PUBLISHERS = {
  x: publishToX,
  facebook: publishToFacebook,
  instagram: publishToInstagram,
  youtube: publishToYouTube
};

export async function publishPost(post, { dryRun = false, env = process.env } = {}) {
  const targets = Array.isArray(post.platforms) && post.platforms.length > 0
    ? post.platforms
    : ['x'];

  const results = {};
  let successCount = 0;
  let failureCount = 0;

  for (const platform of targets) {
    const handler = PUBLISHERS[platform];
    if (!handler) {
      results[platform] = { ok: false, platform, error: `Unsupported platform: ${platform}` };
      failureCount++;
      continue;
    }

    try {
      const outcome = await handler(post, { dryRun, env });
      results[platform] = outcome;
      if (outcome.ok) successCount++;
      else failureCount++;
    } catch (err) {
      results[platform] = {
        ok: false,
        platform,
        error: err?.message || String(err)
      };
      failureCount++;
    }
  }

  let status = 'failed';
  if (successCount > 0 && failureCount === 0) status = 'posted';
  else if (successCount > 0 && failureCount > 0) status = 'partial';

  return {
    dryRun,
    status,
    successCount,
    failureCount,
    results
  };
}
