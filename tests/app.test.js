import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { POSTS_FILE, WAVE_FILE } from '../src/store.js';
import { formatCaption } from '../src/publishers/format.js';
import { generateTemplateChallenge } from '../src/services/gemini.js';
import { publishPost } from '../src/publishers/index.js';
import { isPostDue } from '../src/scheduler.js';
import { createApp, startServer } from '../src/server.js';
import {
  ENV_FILE,
  CONNECTIONS_FILE,
  verifyProviderConnection
} from '../src/services/connections.js';

let postsBackup = null;
let waveBackup = null;
let envBackup = null;
let connectionsBackup = null;

async function readIfExists(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

before(async () => {
  postsBackup = await readIfExists(POSTS_FILE);
  waveBackup = await readIfExists(WAVE_FILE);
  envBackup = await readIfExists(ENV_FILE);
  connectionsBackup = await readIfExists(CONNECTIONS_FILE);
});

after(async () => {
  if (postsBackup !== null) await fs.writeFile(POSTS_FILE, postsBackup, 'utf8');
  else await fs.rm(POSTS_FILE, { force: true });

  if (waveBackup !== null) await fs.writeFile(WAVE_FILE, waveBackup, 'utf8');
  else await fs.rm(WAVE_FILE, { force: true });

  if (envBackup !== null) await fs.writeFile(ENV_FILE, envBackup, 'utf8');
  else await fs.rm(ENV_FILE, { force: true });

  if (connectionsBackup !== null) await fs.writeFile(CONNECTIONS_FILE, connectionsBackup, 'utf8');
  else await fs.rm(CONNECTIONS_FILE, { force: true });
});

test('formatCaption combines text and hashtags and respects maxLength', () => {
  const out = formatCaption({ text: 'Hello world', hashtags: ['dev', '#ai'] });
  assert.equal(out, 'Hello world\n\n#dev #ai');

  const short = formatCaption({ text: 'A'.repeat(300), hashtags: ['#test'] }, 280);
  assert.equal(short.length, 280);
  assert.ok(short.endsWith('…'));
});

test('generateTemplateChallenge creates 20 daily posts spaced 24h apart', () => {
  const start = '2026-12-10T09:00:00.000Z';
  const posts = generateTemplateChallenge({
    topic: '20 Days of Shipping AI Tools',
    days: 20,
    platforms: ['x', 'facebook', 'instagram', 'youtube'],
    startDate: start
  });
  assert.equal(posts.length, 20);
  assert.equal(posts[0].day, 1);
  assert.equal(posts[19].day, 20);
  assert.equal(posts[0].scheduledAt, start);
  assert.equal(posts[1].scheduledAt, '2026-12-11T09:00:00.000Z');
  assert.equal(posts[0].status, 'pending');
});

test('publishPost dry-run validates media requirements per platform', async () => {
  const textOnly = {
    day: 1,
    title: 'Day 1',
    text: 'Text only post',
    hashtags: ['#test'],
    platforms: ['x', 'facebook', 'instagram', 'youtube'],
    media: { type: 'none', localPath: '', publicUrl: '' }
  };
  const res1 = await publishPost(textOnly, { dryRun: true });
  assert.equal(res1.status, 'partial');
  assert.equal(res1.results.x.ok, true);
  assert.equal(res1.results.facebook.ok, true);
  assert.equal(res1.results.instagram.ok, false);
  assert.equal(res1.results.youtube.ok, false);

  const videoPost = {
    day: 2,
    title: 'Day 2 Video',
    text: 'Video demo post',
    hashtags: ['#video'],
    platforms: ['x', 'facebook', 'instagram', 'youtube'],
    media: { type: 'video', localPath: '', publicUrl: 'https://example.com/demo.mp4' }
  };
  const res2 = await publishPost(videoPost, { dryRun: true });
  assert.equal(res2.status, 'posted');
  assert.equal(res2.successCount, 4);
  assert.equal(res2.failureCount, 0);
});

test('isPostDue correctly evaluates scheduled timestamps and status', () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  assert.equal(isPostDue({ status: 'pending', scheduledAt: '2026-12-10T11:00:00.000Z' }, now), true);
  assert.equal(isPostDue({ status: 'pending', scheduledAt: '2026-12-10T13:00:00.000Z' }, now), false);
  assert.equal(isPostDue({ status: 'posted', scheduledAt: '2026-12-10T11:00:00.000Z' }, now), false);
});

test('HTTP API end-to-end: health, generate 20 posts, dry-run publish, wave config', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    const genRes = await fetch(`${base}/api/posts/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: 'Build in public Node.js bot',
        days: 20,
        mode: 'template',
        platforms: ['x', 'facebook', 'instagram', 'youtube']
      })
    });
    assert.equal(genRes.status, 200);
    const gen = await genRes.json();
    assert.equal(gen.count, 20);

    const createRes = await fetch(`${base}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        day: 21,
        title: 'Day 21 Video',
        text: 'Wrapping up the challenge!',
        platforms: ['x', 'facebook', 'instagram', 'youtube'],
        media: { type: 'video', localPath: '', publicUrl: 'https://example.com/final.mp4' }
      })
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const pubRes = await fetch(`${base}/api/posts/${created.post.id}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true })
    });
    assert.equal(pubRes.status, 200);
    const pub = await pubRes.json();
    assert.equal(pub.outcome.status, 'posted');
    assert.equal(pub.outcome.successCount, 4);

    const waveRes = await fetch(`${base}/api/wave`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ researchNotes: 'Checked Drips Wave UI' })
    });
    assert.equal(waveRes.status, 200);
    const wave = await waveRes.json();
    assert.equal(wave.wave.researchNotes, 'Checked Drips Wave UI');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('startServer falls back to next port when preferred port is in use', async () => {
  const blocker = await startServer(0, 0);
  const busyPort = blocker.address().port;
  let fallbackServer;
  try {
    fallbackServer = await startServer(busyPort, 5);
    assert.ok(fallbackServer.address().port > busyPort);
  } finally {
    await new Promise((resolve) => blocker.close(resolve));
    if (fallbackServer) {
      await new Promise((resolve) => fallbackServer.close(resolve));
    }
  }
});

test('connections API saves accounts, masks secrets, and Quick Post publishNow works', async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    const connSave = await fetch(`${base}/api/connections/drips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: { DRIPS_HANDLE: 'testdev', DRIPS_WALLET_ADDRESS: '0x1234' },
        verify: true
      })
    });
    assert.equal(connSave.status, 200);
    const savedData = await connSave.json();
    assert.equal(savedData.verification.ok, true);
    assert.equal(savedData.verification.accountName, 'testdev');
    assert.equal(savedData.connections.drips.fields.DRIPS_HANDLE.value, 'testdev');

    const secretSave = await fetch(`${base}/api/connections/gemini`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: { GEMINI_API_KEY: 'super-secret-gemini-key-9999' },
        verify: false
      })
    });
    assert.equal(secretSave.status, 200);
    const secData = await secretSave.json();
    assert.equal(secData.connections.gemini.configured, true);
    assert.ok(secData.connections.gemini.fields.GEMINI_API_KEY.value.includes('••••'));
    assert.ok(!secData.connections.gemini.fields.GEMINI_API_KEY.value.includes('super-secret'));

    const quickRes = await fetch(`${base}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Generic Live Test',
        text: 'Testing quick post flow',
        platforms: ['x', 'facebook'],
        publishNow: true,
        dryRun: true
      })
    });
    assert.equal(quickRes.status, 201);
    const quick = await quickRes.json();
    assert.equal(quick.outcome.status, 'posted');
    assert.equal(quick.outcome.successCount, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('verifyProviderConnection verifies GitHub user and repo via API', async () => {
  const mockFetch = async (url) => {
    if (url.endsWith('/user')) {
      return { ok: true, json: async () => ({ id: 42, login: 'octodev', html_url: 'https://github.com/octodev' }) };
    }
    if (url.includes('/repos/octodev/yogowave')) {
      return { ok: true, json: async () => ({ full_name: 'octodev/yogowave' }) };
    }
    return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
  };

  const res = await verifyProviderConnection('github', {
    env: { GITHUB_TOKEN: 'ghp_test', GITHUB_REPO: 'octodev/yogowave' },
    fetchImpl: mockFetch
  });
  assert.equal(res.ok, true);
  assert.match(res.accountName, /@octodev/);
  assert.match(res.accountName, /octodev\/yogowave/);
});
