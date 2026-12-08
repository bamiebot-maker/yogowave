import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
export const POSTS_FILE = path.join(DATA_DIR, 'posts.json');
export const WAVE_FILE = path.join(DATA_DIR, 'wave.json');

const DEFAULT_POSTS_STATE = {
  campaign: {
    title: '20-Day Consistency Challenge',
    topic: '',
    createdAt: null
  },
  posts: [],
  logs: []
};

const DEFAULT_WAVE_STATE = {
  status: 'research_pending',
  preferences: {
    skills: ['JavaScript', 'TypeScript', 'Node.js', 'React'],
    maxDifficulty: 'medium',
    dailyCap: 25,
    mode: 'semi_auto'
  },
  researchNotes: '',
  endpoints: {
    issuesUrl: '',
    applyUrl: ''
  },
  queuedIssues: []
};

async function ensureDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

async function readJson(filePath, fallback) {
  await ensureDirs();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') {
      await fs.writeFile(filePath, JSON.stringify(fallback, null, 2), 'utf8');
      return structuredClone(fallback);
    }
    throw err;
  }
}

async function writeJson(filePath, data) {
  await ensureDirs();
  const tmpPath = `${filePath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function getPostsState() {
  return readJson(POSTS_FILE, DEFAULT_POSTS_STATE);
}

export async function savePostsState(state) {
  if (state.logs && state.logs.length > 200) {
    state.logs = state.logs.slice(-200);
  }
  await writeJson(POSTS_FILE, state);
  return state;
}

export async function appendLog(entry) {
  const state = await getPostsState();
  state.logs.push({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry
  });
  await savePostsState(state);
}

export async function getWaveState() {
  return readJson(WAVE_FILE, DEFAULT_WAVE_STATE);
}

export async function saveWaveState(state) {
  await writeJson(WAVE_FILE, state);
  return state;
}

export function resolveLocalMediaPath(localPath) {
  if (!localPath) return null;
  const normalized = localPath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(ROOT_DIR, normalized);
  if (!resolved.startsWith(ROOT_DIR)) {
    throw new Error('Invalid local media path');
  }
  return resolved;
}

export function resolvePublicMediaUrl(media) {
  if (!media) return null;
  if (media.publicUrl && /^https?:\/\//i.test(media.publicUrl)) {
    return media.publicUrl.trim();
  }
  const baseUrl = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '');
  if (baseUrl && media.localPath) {
    const rel = media.localPath.replace(/\\/g, '/').replace(/^\/+/, '');
    return `${baseUrl}/${rel}`;
  }
  return null;
}
