import fs from 'node:fs/promises';
import path from 'node:path';
import { TwitterApi } from 'twitter-api-v2';
import { google } from 'googleapis';
import { ROOT_DIR, DATA_DIR } from '../store.js';

export const ENV_FILE = path.join(ROOT_DIR, '.env');
export const CONNECTIONS_FILE = path.join(DATA_DIR, 'connections.json');

export const PROVIDERS = {
  x: {
    label: 'X (Twitter)',
    fields: [
      { key: 'X_API_KEY', label: 'API Key (Consumer Key)', secret: true },
      { key: 'X_API_SECRET', label: 'API Secret (Consumer Secret)', secret: true },
      { key: 'X_ACCESS_TOKEN', label: 'Access Token (Read & Write)', secret: true },
      { key: 'X_ACCESS_SECRET', label: 'Access Token Secret', secret: true }
    ]
  },
  facebook: {
    label: 'Facebook Page',
    fields: [
      { key: 'META_PAGE_ID', label: 'Facebook Page ID', secret: false },
      { key: 'META_PAGE_ACCESS_TOKEN', label: 'Page Access Token', secret: true },
      { key: 'META_GRAPH_VERSION', label: 'Graph API Version', secret: false, defaultValue: 'v22.0' }
    ]
  },
  instagram: {
    label: 'Instagram Professional',
    fields: [
      { key: 'META_IG_USER_ID', label: 'Instagram Business/Creator User ID', secret: false },
      { key: 'META_PAGE_ACCESS_TOKEN', label: 'Meta Page Access Token (shared with FB)', secret: true }
    ]
  },
  youtube: {
    label: 'YouTube Data v3',
    fields: [
      { key: 'YOUTUBE_CLIENT_ID', label: 'Google OAuth Client ID', secret: false },
      { key: 'YOUTUBE_CLIENT_SECRET', label: 'Google OAuth Client Secret', secret: true },
      { key: 'YOUTUBE_REFRESH_TOKEN', label: 'OAuth Refresh Token (or use Connect Google)', secret: true },
      { key: 'YOUTUBE_DEFAULT_PRIVACY', label: 'Default Privacy (private/unlisted/public)', secret: false, defaultValue: 'private' }
    ]
  },
  gemini: {
    label: 'Gemini AI',
    fields: [
      { key: 'GEMINI_API_KEY', label: 'Gemini API Key', secret: true },
      { key: 'GEMINI_MODEL', label: 'Model', secret: false, defaultValue: 'gemini-2.5-flash' }
    ]
  },
  github: {
    label: 'GitHub (Offline Runner)',
    fields: [
      { key: 'GITHUB_TOKEN', label: 'GitHub Personal Access Token', secret: true },
      { key: 'GITHUB_REPO', label: 'Repository (owner/repo)', secret: false },
      { key: 'PUBLIC_BASE_URL', label: 'Public Media Base URL (optional)', secret: false }
    ]
  },
  drips: {
    label: 'Drips Account (Wave Phase 2)',
    fields: [
      { key: 'DRIPS_HANDLE', label: 'Drips / GitHub Handle', secret: false },
      { key: 'DRIPS_WALLET_ADDRESS', label: 'Wallet Address (0x...)', secret: false }
    ]
  }
};

function maskSecret(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (str.length <= 8) return '••••••••';
  return `${str.slice(0, 4)}••••${str.slice(-4)}`;
}

async function readConnectionsMeta() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(CONNECTIONS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return { verified: {} };
  }
}

async function saveConnectionsMeta(meta) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CONNECTIONS_FILE, JSON.stringify(meta, null, 2), 'utf8');
}

export async function updateEnvValues(updates, envFilePath = ENV_FILE) {
  let content = '';
  try {
    content = await fs.readFile(envFilePath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const lines = content ? content.split(/\r?\n/) : [];
  const handled = new Set();

  const updatedLines = lines.map((line) => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!match) return line;
    const key = match[1];
    if (!(key in updates)) return line;
    handled.add(key);
    const val = String(updates[key] ?? '').replace(/[\r\n]/g, '').trim();
    process.env[key] = val;
    return `${key}=${val}`;
  });

  for (const [key, rawVal] of Object.entries(updates)) {
    const val = String(rawVal ?? '').replace(/[\r\n]/g, '').trim();
    process.env[key] = val;
    if (!handled.has(key)) {
      updatedLines.push(`${key}=${val}`);
    }
  }

  const finalContent = updatedLines.join('\n').replace(/\n+$/, '') + '\n';
  await fs.writeFile(envFilePath, finalContent, 'utf8');
}

export async function getConnectionsSummary(env = process.env) {
  const meta = await readConnectionsMeta();
  const result = {};

  for (const [providerId, def] of Object.entries(PROVIDERS)) {
    const fields = {};
    let hasRequired = true;

    for (const f of def.fields) {
      const val = env[f.key]?.trim() || '';
      const effectiveVal = val || f.defaultValue || '';
      if (f.key !== 'PUBLIC_BASE_URL' && f.key !== 'GITHUB_REPO' && !effectiveVal) {
        hasRequired = false;
      }
      fields[f.key] = {
        label: f.label,
        secret: f.secret,
        configured: Boolean(val),
        value: f.secret ? maskSecret(val) : (val || f.defaultValue || '')
      };
    }

    result[providerId] = {
      id: providerId,
      label: def.label,
      configured: hasRequired,
      fields,
      verification: meta.verified?.[providerId] || null
    };
  }

  return result;
}

export async function verifyProviderConnection(providerId, { env = process.env, fetchImpl = fetch } = {}) {
  let verification;

  try {
    if (providerId === 'x') {
      const { X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET } = env;
      if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_SECRET) {
        throw new Error('Fill in all 4 X API keys/tokens first.');
      }
      const client = new TwitterApi({
        appKey: X_API_KEY.trim(),
        appSecret: X_API_SECRET.trim(),
        accessToken: X_ACCESS_TOKEN.trim(),
        accessSecret: X_ACCESS_SECRET.trim()
      });
      const me = await client.v2.me({ 'user.fields': ['username', 'name', 'profile_image_url'] });
      verification = {
        ok: true,
        accountName: `@${me.data.username} (${me.data.name})`,
        accountId: me.data.id,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'facebook') {
      const pageId = env.META_PAGE_ID?.trim();
      const token = env.META_PAGE_ACCESS_TOKEN?.trim();
      const ver = env.META_GRAPH_VERSION?.trim() || 'v22.0';
      if (!pageId || !token) throw new Error('Enter Facebook Page ID and Page Access Token.');
      const res = await fetchImpl(`https://graph.facebook.com/${ver}/${encodeURIComponent(pageId)}?fields=id,name,link&access_token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data?.error?.message || `Meta API error (${res.status})`);
      verification = {
        ok: true,
        accountName: data.name,
        accountId: data.id,
        url: data.link || null,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'instagram') {
      const igId = env.META_IG_USER_ID?.trim();
      const token = env.META_PAGE_ACCESS_TOKEN?.trim();
      const ver = env.META_GRAPH_VERSION?.trim() || 'v22.0';
      if (!igId || !token) throw new Error('Enter Instagram User ID and Meta Page Access Token.');
      const res = await fetchImpl(`https://graph.facebook.com/${ver}/${encodeURIComponent(igId)}?fields=id,username,name&access_token=${encodeURIComponent(token)}`);
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data?.error?.message || `Instagram API error (${res.status})`);
      verification = {
        ok: true,
        accountName: `@${data.username || data.name || data.id}`,
        accountId: data.id,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'youtube') {
      const cid = env.YOUTUBE_CLIENT_ID?.trim();
      const csec = env.YOUTUBE_CLIENT_SECRET?.trim();
      const rtok = env.YOUTUBE_REFRESH_TOKEN?.trim();
      if (!cid || !csec || !rtok) throw new Error('Enter Client ID, Client Secret, and Refresh Token (or click Authorize with Google).');
      const oauth2 = new google.auth.OAuth2(cid, csec);
      oauth2.setCredentials({ refresh_token: rtok });
      const yt = google.youtube({ version: 'v3', auth: oauth2 });
      const ch = await yt.channels.list({ part: ['snippet'], mine: true });
      const channel = ch.data.items?.[0];
      if (!channel) throw new Error('Authenticated, but no YouTube channel was found on this Google account.');
      verification = {
        ok: true,
        accountName: channel.snippet?.title || channel.id,
        accountId: channel.id,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'gemini') {
      const key = env.GEMINI_API_KEY?.trim();
      if (!key) throw new Error('Enter your Gemini API Key.');
      const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`);
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data?.error?.message || `Gemini API error (${res.status})`);
      verification = {
        ok: true,
        accountName: `Gemini Ready (${data.models?.length || 0} models available)`,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'github') {
      const token = env.GITHUB_TOKEN?.trim();
      if (!token) throw new Error('Enter a GitHub Personal Access Token.');
      const res = await fetchImpl('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'YogoWave-Bot'
        }
      });
      const user = await res.json();
      if (!res.ok) throw new Error(user?.message || `GitHub API error (${res.status})`);

      let repoStatus = '';
      const repo = env.GITHUB_REPO?.trim();
      if (repo) {
        const repoRes = await fetchImpl(`https://api.github.com/repos/${repo}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'YogoWave-Bot'
          }
        });
        if (!repoRes.ok) {
          throw new Error(`Connected as @${user.login}, but cannot access repo "${repo}".`);
        }
        repoStatus = ` · Repo: ${repo}`;
      }

      verification = {
        ok: true,
        accountName: `@${user.login}${repoStatus}`,
        accountId: String(user.id),
        url: user.html_url,
        checkedAt: new Date().toISOString()
      };
    } else if (providerId === 'drips') {
      const handle = env.DRIPS_HANDLE?.trim();
      const wallet = env.DRIPS_WALLET_ADDRESS?.trim();
      if (!handle && !wallet) throw new Error('Enter your Drips/GitHub handle or wallet address.');
      verification = {
        ok: true,
        accountName: handle || wallet,
        note: 'Saved for Wave Bot Phase 2',
        checkedAt: new Date().toISOString()
      };
    } else {
      throw new Error(`Unknown provider: ${providerId}`);
    }
  } catch (err) {
    verification = {
      ok: false,
      error: err?.message || String(err),
      checkedAt: new Date().toISOString()
    };
  }

  const meta = await readConnectionsMeta();
  meta.verified = meta.verified || {};
  meta.verified[providerId] = verification;
  await saveConnectionsMeta(meta);

  return verification;
}

export function buildYouTubeOAuthUrl({ clientId, clientSecret, redirectUri }) {
  if (!clientId || !clientSecret) {
    throw new Error('Save YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET first.');
  }
  const oauth2 = new google.auth.OAuth2(clientId.trim(), clientSecret.trim(), redirectUri);
  return oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly'
    ]
  });
}

export async function exchangeYouTubeOAuthCode({ code, clientId, clientSecret, redirectUri }) {
  const oauth2 = new google.auth.OAuth2(clientId.trim(), clientSecret.trim(), redirectUri);
  const { tokens } = await oauth2.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('Google did not return a refresh_token. Revoke previous app access in your Google Account and try again with prompt=consent.');
  }
  await updateEnvValues({ YOUTUBE_REFRESH_TOKEN: tokens.refresh_token });
  const verification = await verifyProviderConnection('youtube');
  return { tokens, verification };
}
