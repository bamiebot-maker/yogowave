import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import {
  UPLOADS_DIR,
  getPostsState,
  savePostsState,
  getWaveState,
  saveWaveState
} from './store.js';
import {
  generateChallengeWithGemini,
  generateTemplateChallenge
} from './services/gemini.js';
import { getCredentialsStatus } from './publishers/format.js';
import { runSchedulerTick, publishPostById } from './scheduler.js';
import {
  PROVIDERS,
  getConnectionsSummary,
  updateEnvValues,
  verifyProviderConnection,
  buildYouTubeOAuthUrl,
  exchangeYouTubeOAuthCode
} from './services/connections.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 250 * 1024 * 1024 }
});

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use(express.static(PUBLIC_DIR));

  app.get('/api/health', async (_req, res) => {
    const state = await getPostsState();
    const wave = await getWaveState();
    res.json({
      ok: true,
      now: new Date().toISOString(),
      credentials: getCredentialsStatus(),
      stats: {
        totalPosts: state.posts.length,
        pending: state.posts.filter((p) => p.status === 'pending').length,
        posted: state.posts.filter((p) => p.status === 'posted').length,
        failed: state.posts.filter((p) => p.status === 'failed' || p.status === 'partial').length
      },
      waveStatus: wave.status
    });
  });

  app.get('/api/posts', async (_req, res) => {
    const state = await getPostsState();
    res.json(state);
  });

  app.post('/api/posts/generate', async (req, res) => {
    try {
      const {
        topic,
        days = 20,
        tone = 'authentic, practical, builder-focused',
        platforms = ['x', 'facebook', 'instagram', 'youtube'],
        startDate = new Date().toISOString(),
        mode = 'auto',
        replaceQueue = true
      } = req.body || {};

      if (!topic || !String(topic).trim()) {
        return res.status(400).json({ error: 'Please enter a challenge topic or prompt.' });
      }

      const dayCount = Math.min(Math.max(Number(days) || 20, 1), 60);
      const creds = getCredentialsStatus();
      const shouldUseGemini = mode === 'gemini' || (mode === 'auto' && creds.gemini);

      const generated = shouldUseGemini
        ? await generateChallengeWithGemini({ topic, days: dayCount, tone, platforms, startDate })
        : generateTemplateChallenge({ topic, days: dayCount, platforms, startDate });

      const state = await getPostsState();
      state.campaign = {
        title: `${dayCount}-Day Consistency Challenge`,
        topic: String(topic).trim(),
        generator: shouldUseGemini ? 'gemini' : 'template',
        createdAt: new Date().toISOString()
      };
      state.posts = replaceQueue ? generated : [...state.posts, ...generated];
      state.logs.push({
        id: `gen-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: 'generate_plan',
        message: `Generated ${generated.length} posts using ${shouldUseGemini ? 'Gemini AI' : 'Template Planner'} for "${state.campaign.topic}".`
      });
      await savePostsState(state);

      res.json({
        ok: true,
        generator: shouldUseGemini ? 'gemini' : 'template',
        count: generated.length,
        state
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to generate posts' });
    }
  });

  app.post('/api/posts', async (req, res) => {
    try {
      const body = req.body || {};
      const state = await getPostsState();
      const nextDay = body.day || state.posts.length + 1;
      const newPost = {
        id: `post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        day: Number(nextDay),
        title: String(body.title || `Day ${nextDay} Update`).slice(0, 100),
        text: String(body.text || '').trim(),
        videoScript: String(body.videoScript || '').trim(),
        hashtags: Array.isArray(body.hashtags) ? body.hashtags : [],
        platforms: Array.isArray(body.platforms) && body.platforms.length ? body.platforms : ['x'],
        media: body.media || { type: 'none', localPath: '', publicUrl: '' },
        youtubePrivacy: body.youtubePrivacy || process.env.YOUTUBE_DEFAULT_PRIVACY || 'private',
        scheduledAt: body.scheduledAt || new Date().toISOString(),
        status: 'pending',
        postedAt: null,
        results: {}
      };

      if (!newPost.text) {
        return res.status(400).json({ error: 'Post caption text is required.' });
      }

      state.posts.push(newPost);
      state.posts.sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt));
      await savePostsState(state);

      if (body.publishNow) {
        const dryRun = body.dryRun !== false;
        const result = await publishPostById(newPost.id, { dryRun });
        return res.status(201).json({ ok: true, ...result });
      }

      res.status(201).json({ ok: true, post: newPost });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.patch('/api/posts/:id', async (req, res) => {
    try {
      const state = await getPostsState();
      const post = state.posts.find((p) => p.id === req.params.id);
      if (!post) return res.status(404).json({ error: 'Post not found' });

      const allowed = ['day', 'title', 'text', 'videoScript', 'hashtags', 'platforms', 'media', 'youtubePrivacy', 'scheduledAt', 'status'];
      for (const key of allowed) {
        if (req.body && key in req.body) {
          post[key] = req.body[key];
        }
      }
      await savePostsState(state);
      res.json({ ok: true, post });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete('/api/posts/:id', async (req, res) => {
    const state = await getPostsState();
    const before = state.posts.length;
    state.posts = state.posts.filter((p) => p.id !== req.params.id);
    if (state.posts.length === before) {
      return res.status(404).json({ error: 'Post not found' });
    }
    await savePostsState(state);
    res.json({ ok: true });
  });

  app.post('/api/upload', upload.single('media'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No media file uploaded.' });
    }
    const mime = req.file.mimetype || '';
    const mediaType = mime.startsWith('video/') ? 'video' : 'image';
    res.json({
      ok: true,
      media: {
        type: mediaType,
        localPath: `uploads/${req.file.filename}`,
        filename: req.file.originalname,
        size: req.file.size,
        mimetype: mime
      }
    });
  });

  app.post('/api/posts/:id/publish', async (req, res) => {
    try {
      const dryRun = req.body?.dryRun !== false;
      const result = await publishPostById(req.params.id, { dryRun });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post('/api/runner/tick', async (req, res) => {
    try {
      const dryRun = req.body?.dryRun !== false;
      const summary = await runSchedulerTick({ dryRun });
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Feature 1 Scaffold: Drips Wave Bot (ready for user's research)
  app.get('/api/wave', async (_req, res) => {
    const wave = await getWaveState();
    res.json(wave);
  });

  app.patch('/api/wave', async (req, res) => {
    const current = await getWaveState();
    const updated = {
      ...current,
      ...req.body,
      preferences: { ...current.preferences, ...(req.body?.preferences || {}) },
      endpoints: { ...current.endpoints, ...(req.body?.endpoints || {}) }
    };
    await saveWaveState(updated);
    res.json({ ok: true, wave: updated });
  });

  // Account Connections & Live Verification
  app.get('/api/connections', async (_req, res) => {
    try {
      const connections = await getConnectionsSummary();
      res.json({ ok: true, connections });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/connections/:provider', async (req, res) => {
    try {
      const { provider } = req.params;
      const def = PROVIDERS[provider];
      if (!def) {
        return res.status(404).json({ error: `Unknown provider: ${provider}` });
      }

      const incoming = req.body?.values || {};
      const updates = {};
      for (const field of def.fields) {
        if (!(field.key in incoming)) continue;
        const raw = String(incoming[field.key] ?? '').trim();
        // Skip masked placeholders so untouched secrets remain intact
        if (field.secret && (!raw || raw.includes('••••'))) continue;
        updates[field.key] = raw;
      }

      if (Object.keys(updates).length > 0) {
        await updateEnvValues(updates);
      }

      const verification = req.body?.verify !== false
        ? await verifyProviderConnection(provider)
        : null;
      const connections = await getConnectionsSummary();

      res.json({
        ok: true,
        verification,
        credentials: getCredentialsStatus(),
        connections
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/connections/:provider/verify', async (req, res) => {
    try {
      const { provider } = req.params;
      if (!PROVIDERS[provider]) {
        return res.status(404).json({ error: `Unknown provider: ${provider}` });
      }
      const verification = await verifyProviderConnection(provider);
      const connections = await getConnectionsSummary();
      res.json({
        ok: verification.ok,
        verification,
        credentials: getCredentialsStatus(),
        connections
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // YouTube 1-Click OAuth Helper
  app.get('/api/oauth/youtube/start', (req, res) => {
    try {
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/oauth/youtube/callback`;
      const url = buildYouTubeOAuthUrl({
        clientId: process.env.YOUTUBE_CLIENT_ID,
        clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
        redirectUri
      });
      res.redirect(url);
    } catch (err) {
      res.status(400).send(`<p>${err.message}</p><p><a href="/?view=connections">Back to Connections</a></p>`);
    }
  });

  app.get('/api/oauth/youtube/callback', async (req, res) => {
    try {
      const code = req.query.code;
      if (!code) throw new Error(req.query.error || 'Missing OAuth authorization code.');
      const origin = `${req.protocol}://${req.get('host')}`;
      const redirectUri = `${origin}/api/oauth/youtube/callback`;
      await exchangeYouTubeOAuthCode({
        code: String(code),
        clientId: process.env.YOUTUBE_CLIENT_ID,
        clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
        redirectUri
      });
      res.redirect('/?view=connections&youtube=connected');
    } catch (err) {
      res.status(500).send(`<h3>YouTube OAuth Error</h3><pre>${err.message}</pre><p><a href="/?view=connections">Back to YogoWave</a></p>`);
    }
  });

  return app;
}

export function startServer(preferredPort = Number(process.env.PORT) || 3030, maxAttempts = 10) {
  const app = createApp();
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const tryListen = (port) => {
      const server = app.listen(port, '0.0.0.0', () => {
        console.log(`YogoWave Bot Studio running at http://localhost:${port}`);
        resolve(server);
      });
      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && attempts < maxAttempts) {
          attempts++;
          console.warn(`Port ${port} is already in use, trying ${port + 1}...`);
          tryListen(port + 1);
        } else {
          reject(err);
        }
      });
    };
    tryListen(preferredPort);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exitCode = 1;
  });
}
