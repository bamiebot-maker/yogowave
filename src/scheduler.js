import { getPostsState, savePostsState } from './store.js';
import { publishPost } from './publishers/index.js';

export function isPostDue(post, now = new Date()) {
  if (!post || post.status !== 'pending') return false;
  const ts = new Date(post.scheduledAt).getTime();
  return !Number.isNaN(ts) && ts <= now.getTime();
}

export async function runSchedulerTick({ dryRun = false, now = new Date(), env = process.env } = {}) {
  const state = await getPostsState();
  const duePosts = state.posts.filter((p) => isPostDue(p, now));

  const summary = {
    checkedAt: now.toISOString(),
    dryRun,
    totalPosts: state.posts.length,
    dueCount: duePosts.length,
    processed: []
  };

  for (const post of duePosts) {
    const outcome = await publishPost(post, { dryRun, env });

    if (!dryRun) {
      post.status = outcome.status;
      post.postedAt = outcome.successCount > 0 ? new Date().toISOString() : null;
      post.results = outcome.results;
    }

    summary.processed.push({
      id: post.id,
      day: post.day,
      title: post.title,
      status: outcome.status,
      results: outcome.results
    });
  }

  state.logs.push({
    id: `tick-${Date.now()}`,
    timestamp: new Date().toISOString(),
    type: dryRun ? 'scheduler_dry_run' : 'scheduler_run',
    dueCount: duePosts.length,
    message: duePosts.length === 0
      ? 'No scheduled posts due at this time.'
      : `Processed ${duePosts.length} due post(s) (${dryRun ? 'dry-run' : 'live'}).`
  });

  await savePostsState(state);
  return summary;
}

export async function publishPostById(postId, { dryRun = false, env = process.env } = {}) {
  const state = await getPostsState();
  const post = state.posts.find((p) => p.id === postId);
  if (!post) {
    const err = new Error(`Post not found: ${postId}`);
    err.statusCode = 404;
    throw err;
  }

  const outcome = await publishPost(post, { dryRun, env });

  if (!dryRun) {
    post.status = outcome.status;
    post.postedAt = outcome.successCount > 0 ? new Date().toISOString() : null;
    post.results = outcome.results;
  }

  state.logs.push({
    id: `pub-${Date.now()}`,
    timestamp: new Date().toISOString(),
    type: dryRun ? 'post_dry_run' : 'post_publish',
    postId: post.id,
    message: `${dryRun ? '[Dry Run] ' : ''}Day ${post.day} "${post.title}" -> ${outcome.status} (${outcome.successCount} ok, ${outcome.failureCount} failed)`
  });

  await savePostsState(state);
  return { post, outcome };
}
