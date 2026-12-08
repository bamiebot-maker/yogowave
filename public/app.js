const state = {
  postsData: null,
  health: null,
  wave: null,
  connections: {},
  pendingUploadedMedia: null,
  quickUploadedMedia: null
};

const PROVIDER_GUIDES = {
  x: 'Create an app at <a href="https://developer.x.com/en/portal/dashboard" target="_blank" rel="noopener">developer.x.com ↗</a> → User Auth Settings → Read & Write → Generate API Key/Secret & Access Token/Secret.',
  facebook: 'Open <a href="https://developers.facebook.com" target="_blank" rel="noopener">Meta Developers ↗</a> (Log In / Get Started) → My Apps → Graph API Explorer → Select your Page + <code>pages_manage_posts</code> → Copy Page ID & Token.',
  instagram: 'Link an Instagram Business/Creator account to your Facebook Page in <a href="https://developers.facebook.com" target="_blank" rel="noopener">Meta Developers ↗</a>. Media posts require a public HTTPS URL.',
  youtube: `In <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console ↗</a>, enable YouTube Data API v3, add <code>${escapeHtml(window.location.origin)}/api/oauth/youtube/callback</code> as Redirect URI, save Client ID & Secret, then click <strong>Connect Google OAuth</strong>.`,
  gemini: 'Get a free API key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio ↗</a>.',
  github: 'Create a Personal Access Token (<code>repo</code> + <code>workflow</code>) at <a href="https://github.com/settings/tokens" target="_blank" rel="noopener">GitHub Tokens ↗</a> to link your repo for offline GitHub Actions.',
  drips: 'Save your Drips/GitHub handle and wallet address now so Phase 2 (<a href="https://www.drips.network" target="_blank" rel="noopener">drips.network ↗</a>) is pre-linked.'
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const toast = $('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 3500);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toggleSidebar(forceOpen = null) {
  const sidebar = $('sidebar');
  const shell = document.querySelector('.app-shell');
  const shouldCollapse = forceOpen === null
    ? !sidebar.classList.contains('collapsed')
    : !forceOpen;
  sidebar.classList.toggle('collapsed', shouldCollapse);
  shell.classList.toggle('sidebar-hidden', shouldCollapse);
}

function setActiveView(viewId) {
  document.querySelectorAll('.view-section').forEach((el) => el.classList.remove('active'));
  $(`view-${viewId}`)?.classList.add('active');

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewId);
  });

  if ($('featureSwitcher').value !== viewId) {
    $('featureSwitcher').value = viewId;
  }

  if (window.innerWidth <= 900) {
    toggleSidebar(false);
  }
}

function toLocalInputValue(iso) {
  const d = iso ? new Date(iso) : new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

function formatDateNice(iso) {
  if (!iso) return 'Unscheduled';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function updateDryRunUI() {
  const isDry = $('dryRunToggle').checked;
  $('dryRunText').textContent = isDry ? 'Dry Run (Safe)' : 'LIVE POSTING';
  $('dryRunLabel').classList.toggle('live-mode', !isDry);
}

function renderPostCard(post) {
  const mediaLabel = post.media?.type && post.media.type !== 'none'
    ? `${post.media.type.toUpperCase()}${post.media.localPath ? ' (Local)' : ''}${post.media.publicUrl ? ' (URL)' : ''}`
    : 'Text only';

  const plats = (post.platforms || []).map((p) => p.toUpperCase()).join(' · ');

  return `
    <article class="post-card" data-id="${escapeHtml(post.id)}">
      <div class="post-card-top">
        <div class="post-day-title">
          <span class="day-chip">POST ${post.day}</span>
          <span>${escapeHtml(post.title)}</span>
        </div>
        <span class="status-badge status-${escapeHtml(post.status)}">${escapeHtml(post.status)}</span>
      </div>
      <p class="post-body-text">${escapeHtml(post.text)}</p>
      <div class="post-meta-row">
        <div>
          <strong>${formatDateNice(post.scheduledAt)}</strong> · ${plats} · Media: <strong>${mediaLabel}</strong>
        </div>
        <div class="post-actions">
          <button class="tiny-btn" onclick="openEditPost('${escapeHtml(post.id)}')">Edit / Video</button>
          <button class="tiny-btn lime" onclick="publishOne('${escapeHtml(post.id)}')">${$('dryRunToggle').checked ? 'Test Dry-Run' : 'Post Live'}</button>
          <button class="tiny-btn" onclick="deletePost('${escapeHtml(post.id)}')">Delete</button>
        </div>
      </div>
    </article>
  `;
}

function renderConnectionsGrid() {
  const entries = Object.values(state.connections || {});
  const connectedCount = entries.filter((c) => c.verification?.ok || c.configured).length;
  $('sidebarConnCount').textContent = `${connectedCount}/${entries.length || 7}`;

  const socialReady = ['x', 'facebook', 'instagram', 'youtube'].some(
    (id) => state.connections?.[id]?.configured || state.connections?.[id]?.verification?.ok
  );
  $('setupBanner').style.display = socialReady ? 'none' : 'flex';

  if (entries.length === 0) {
    $('connectionsGrid').innerHTML = `
      <article class="conn-card" style="grid-column: 1 / -1;">
        <div class="conn-card-header">
          <h3>Connections endpoint unavailable</h3>
          <span class="status-badge status-failed">Restart Needed</span>
        </div>
        <p class="post-body-text">
          ${escapeHtml(state.connectionsError || 'Could not load /api/connections. If you had an older server running, stop it (Ctrl+C) and run npm start again.')}
        </p>
        <button class="btn-primary-dark" onclick="refreshAll()" style="width:fit-content;">Retry Connection Load</button>
      </article>
    `;
    return;
  }

  $('connectionsGrid').innerHTML = entries.map((conn) => {
    const v = conn.verification;
    let badgeClass = 'status-pending';
    let badgeText = conn.configured ? 'Saved (Unverified)' : 'Not Connected';
    if (v?.ok) {
      badgeClass = 'status-posted';
      badgeText = 'Verified';
    } else if (v && !v.ok) {
      badgeClass = 'status-failed';
      badgeText = 'Error';
    }

    const noteHtml = v?.ok
      ? `<div class="conn-verified-note ok">Connected: <strong>${escapeHtml(v.accountName)}</strong></div>`
      : v?.error
        ? `<div class="conn-verified-note err">${escapeHtml(v.error)}</div>`
        : '';

    const fieldsHtml = Object.entries(conn.fields).map(([key, f]) => `
      <div>
        <label class="field-label">${escapeHtml(f.label)}</label>
        <input
          type="${f.secret ? 'password' : 'text'}"
          class="text-input conn-input"
          data-provider="${escapeHtml(conn.id)}"
          data-key="${escapeHtml(key)}"
          value="${escapeHtml(f.value || '')}"
          placeholder="${f.configured ? 'Saved (leave unchanged or enter new value)' : `Enter ${f.label}...`}"
        />
      </div>
    `).join('');

    const youtubeOAuthBtn = conn.id === 'youtube'
      ? `<a class="tiny-btn lime" style="text-decoration:none;display:inline-flex;align-items:center;" href="/api/oauth/youtube/start">Connect Google OAuth</a>`
      : '';

    return `
      <article class="conn-card" id="conn-card-${escapeHtml(conn.id)}">
        <div class="conn-card-header">
          <h3>${escapeHtml(conn.label)}</h3>
          <span class="status-badge ${badgeClass}">${badgeText}</span>
        </div>
        ${noteHtml}
        ${fieldsHtml}
        <div class="conn-actions">
          <button class="btn-primary-dark" onclick="saveAndVerifyConnection('${escapeHtml(conn.id)}', true)">Save & Test</button>
          <button class="btn-secondary" onclick="verifyConnectionOnly('${escapeHtml(conn.id)}')">Test Only</button>
          ${youtubeOAuthBtn}
        </div>
        <div class="conn-guide">${PROVIDER_GUIDES[conn.id] || ''}</div>
      </article>
    `;
  }).join('');
}

function renderLiveResultBox(outcome, title = 'Dispatch Result') {
  const box = $('liveResultBox');
  const rows = Object.entries(outcome.results || {}).map(([plat, r]) => {
    const linkHtml = r.url
      ? `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener" style="font-weight:600;">Open Post ↗</a>`
      : '';
    const detail = r.ok
      ? (r.dryRun ? `Dry-Run OK (Configured: ${r.configured ? 'Yes' : 'No'})` : `Published! ID: ${r.id || 'OK'}`)
      : `Failed: ${r.error}`;
    return `
      <div class="live-result-row">
        <div><strong>${plat.toUpperCase()}</strong> — ${escapeHtml(detail)}</div>
        <div>${linkHtml}</div>
      </div>
    `;
  }).join('');

  box.innerHTML = `
    <div class="post-card-top">
      <strong>${escapeHtml(title)} (${outcome.dryRun ? 'Dry Run' : 'LIVE'})</strong>
      <span class="status-badge status-${escapeHtml(outcome.status)}">${escapeHtml(outcome.status)}</span>
    </div>
    ${rows}
  `;
  box.style.display = 'block';
}

function renderAll() {
  const posts = state.postsData?.posts || [];
  const pendingCount = posts.filter((p) => p.status === 'pending').length;
  const postedCount = posts.filter((p) => p.status === 'posted').length;

  $('sidebarQueueCount').textContent = String(posts.length);
  $('sidebarCardTitle').textContent = posts.length
    ? `${pendingCount} Pending · ${postedCount} Posted`
    : 'Ready to Dispatch';
  $('sidebarCardDesc').textContent = posts.length
    ? 'Queue stored in data/posts.json. Dispatch live now or via GitHub Actions offline.'
    : 'Send a Quick Test Post above or generate a multi-day schedule.';

  const previewHtml = posts.length
    ? `<div class="section-topbar"><h3>Recent Queue (${posts.length} posts)</h3><button class="tiny-btn" onclick="setActiveView('queue')">View All →</button></div>` +
      posts.slice(0, 3).map(renderPostCard).join('')
    : '';
  $('inlineQueuePreview').innerHTML = previewHtml;

  $('queueList').innerHTML = posts.length
    ? posts.map(renderPostCard).join('')
    : '<div class="post-card"><p class="post-body-text">No posts scheduled yet. Use Quick Post / Live Test or click "+ Add Video / Post".</p></div>';

  renderConnectionsGrid();
}

async function refreshAll() {
  const [postsRes, healthRes, waveRes, connRes] = await Promise.allSettled([
    api('/api/posts'),
    api('/api/health'),
    api('/api/wave'),
    api('/api/connections')
  ]);

  if (postsRes.status === 'fulfilled') state.postsData = postsRes.value;
  if (healthRes.status === 'fulfilled') state.health = healthRes.value;
  if (waveRes.status === 'fulfilled') {
    const wave = waveRes.value;
    state.wave = wave;
    $('waveSkillsInput').value = (wave.preferences?.skills || []).join(', ');
    $('waveDifficultySelect').value = wave.preferences?.maxDifficulty || 'medium';
    $('waveDailyCapInput').value = wave.preferences?.dailyCap || 25;
    $('waveIssuesUrlInput').value = wave.endpoints?.issuesUrl || '';
    $('waveApplyUrlInput').value = wave.endpoints?.applyUrl || '';
    $('waveNotesInput').value = wave.researchNotes || '';
  }

  if (connRes.status === 'fulfilled') {
    state.connections = connRes.value.connections || {};
    state.connectionsError = null;
  } else {
    state.connections = {};
    state.connectionsError = connRes.reason?.message || 'Failed to load /api/connections';
    showToast(state.connectionsError);
  }

  renderAll();
}

window.saveAndVerifyConnection = async (providerId, verify = true) => {
  const inputs = document.querySelectorAll(`.conn-input[data-provider="${providerId}"]`);
  const values = {};
  inputs.forEach((inp) => {
    values[inp.dataset.key] = inp.value;
  });

  showToast(`Saving & testing ${providerId.toUpperCase()}...`);
  try {
    const res = await api(`/api/connections/${encodeURIComponent(providerId)}`, {
      method: 'POST',
      body: JSON.stringify({ values, verify })
    });
    state.connections = res.connections;
    renderAll();
    if (res.verification?.ok) {
      showToast(`${providerId.toUpperCase()} verified: ${res.verification.accountName}`);
    } else {
      showToast(res.verification?.error || `${providerId.toUpperCase()} saved.`);
    }
  } catch (err) {
    showToast(err.message);
  }
};

window.verifyConnectionOnly = async (providerId) => {
  showToast(`Testing ${providerId.toUpperCase()} connection...`);
  try {
    const res = await api(`/api/connections/${encodeURIComponent(providerId)}/verify`, {
      method: 'POST'
    });
    state.connections = res.connections;
    renderAll();
    showToast(res.verification?.ok
      ? `${providerId.toUpperCase()} OK: ${res.verification.accountName}`
      : res.verification?.error || 'Verification failed');
  } catch (err) {
    showToast(err.message);
  }
};

async function handleQuickPost(publishNow) {
  const text = $('quickTextInput').value.trim();
  if (!text) {
    showToast('Write a post caption first.');
    $('quickTextInput').focus();
    return;
  }

  const platforms = Array.from(document.querySelectorAll('#quickPlatforms input:checked')).map((el) => el.value);
  if (platforms.length === 0) {
    showToast('Select at least one platform (X, FB, IG, or YT).');
    return;
  }

  const dryRun = $('dryRunToggle').checked;
  const publicUrl = $('quickPublicUrl').value.trim();
  const baseMedia = state.quickUploadedMedia || { type: 'none', localPath: '', publicUrl: '' };
  let mediaType = baseMedia.type || 'none';
  if (publicUrl && mediaType === 'none') {
    mediaType = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(publicUrl) ? 'image' : 'video';
  }

  const payload = {
    title: $('quickTitleInput').value.trim() || text.slice(0, 60),
    text,
    platforms,
    media: {
      type: mediaType,
      localPath: baseMedia.localPath || '',
      publicUrl
    },
    publishNow,
    dryRun
  };

  showToast(publishNow ? (dryRun ? 'Running dry-run test...' : 'Publishing LIVE...') : 'Adding to queue...');
  try {
    const res = await api('/api/posts', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    await refreshAll();
    if (res.outcome) {
      renderLiveResultBox(res.outcome, 'Quick Post Result');
      showToast(`Done (${res.outcome.status})`);
    } else {
      showToast('Saved to scheduled queue.');
    }
  } catch (err) {
    showToast(err.message);
  }
}

async function generatePlan(mode = 'auto') {
  const topic = $('topicInput').value.trim();
  if (!topic) {
    showToast('Enter a campaign topic first.');
    $('topicInput').focus();
    return;
  }

  const platforms = Array.from(document.querySelectorAll('#composerPlatforms input:checked')).map((el) => el.value);
  const days = Number($('daysCountSelect').value) || 20;
  const startVal = $('startDateInput').value;
  const startDate = startVal ? new Date(startVal).toISOString() : new Date().toISOString();

  showToast(mode === 'template' ? 'Generating template plan...' : 'Generating schedule...');
  try {
    const res = await api('/api/posts/generate', {
      method: 'POST',
      body: JSON.stringify({ topic, days, platforms, startDate, mode })
    });
    state.postsData = res.state;
    renderAll();
    showToast(`Generated ${res.count} posts (${res.generator}).`);
  } catch (err) {
    showToast(err.message);
  }
}

window.openEditPost = (id = null) => {
  state.pendingUploadedMedia = null;
  $('postForm').reset();

  const posts = state.postsData?.posts || [];
  const existing = id ? posts.find((p) => p.id === id) : null;

  $('postModalTitle').textContent = existing ? `Edit Post #${existing.day}` : 'Add Video / Scheduled Post';
  $('editPostId').value = existing ? existing.id : '';
  $('editDay').value = existing ? existing.day : posts.length + 1;
  $('editScheduledAt').value = toLocalInputValue(existing?.scheduledAt);
  $('editTitle').value = existing ? existing.title : '';
  $('editText').value = existing ? existing.text : '';
  $('editVideoScript').value = existing ? existing.videoScript || '' : '';
  $('editHashtags').value = existing ? (existing.hashtags || []).join(', ') : '#BuildInPublic';
  $('editPublicUrl').value = existing?.media?.publicUrl || '';
  $('editYoutubePrivacy').value = existing?.youtubePrivacy || 'private';

  const activePlats = existing?.platforms || ['x'];
  document.querySelectorAll('#editPlatforms input').forEach((cb) => {
    cb.checked = activePlats.includes(cb.value);
  });

  if (existing?.media?.localPath) {
    $('editMediaStatus').textContent = `Attached: ${existing.media.type} (${existing.media.localPath})`;
    state.pendingUploadedMedia = existing.media;
  } else if (existing?.media?.publicUrl) {
    $('editMediaStatus').textContent = `Linked URL: ${existing.media.publicUrl}`;
  } else {
    $('editMediaStatus').textContent = 'No media attached yet';
  }

  $('postModal').classList.add('open');
};

window.publishOne = async (id) => {
  const dryRun = $('dryRunToggle').checked;
  try {
    const res = await api(`/api/posts/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ dryRun })
    });
    await refreshAll();
    renderLiveResultBox(res.outcome, `Post #${res.post.day} Result`);
    openInfoModal(
      dryRun ? 'Dry-Run Result' : 'Live Publish Result',
      `<pre style="white-space:pre-wrap;font-size:12px;">${escapeHtml(JSON.stringify(res.outcome, null, 2))}</pre>`
    );
  } catch (err) {
    showToast(err.message);
  }
};

window.deletePost = async (id) => {
  try {
    await api(`/api/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await refreshAll();
    showToast('Post deleted.');
  } catch (err) {
    showToast(err.message);
  }
};

function openInfoModal(title, html) {
  $('infoModalTitle').textContent = title;
  $('infoModalBody').innerHTML = html;
  $('infoModal').classList.add('open');
}

// Event bindings
$('toggleSidebarBtn').addEventListener('click', () => toggleSidebar());
$('reopenSidebarBtn').addEventListener('click', () => toggleSidebar());
$('featureSwitcher').addEventListener('change', (e) => setActiveView(e.target.value));
$('avatarConnectionsBtn').addEventListener('click', () => setActiveView('connections'));

document.querySelectorAll('[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => setActiveView(btn.dataset.view));
});

document.querySelectorAll('[data-composer-mode]').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('[data-composer-mode]').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    const mode = tab.dataset.composerMode;
    $('composerQuickBox').style.display = mode === 'quick' ? 'block' : 'none';
    $('composerCampaignBox').style.display = mode === 'campaign' ? 'block' : 'none';
  });
});

$('newPostFocusBtn').addEventListener('click', () => {
  setActiveView('social-studio');
  $('quickTextInput').focus();
});

$('dryRunToggle').addEventListener('change', updateDryRunUI);
$('quickPublishNowBtn').addEventListener('click', () => handleQuickPost(true));
$('quickScheduleBtn').addEventListener('click', () => handleQuickPost(false));
$('generatePlanBtn').addEventListener('click', () => generatePlan('auto'));
$('generateTemplateBtn').addEventListener('click', () => generatePlan('template'));
$('openNewPostModalBtn').addEventListener('click', () => openEditPost(null));
$('queueAddPostBtn').addEventListener('click', () => openEditPost(null));
$('cardAddVideo').addEventListener('click', () => setActiveView('queue'));
$('refreshAllBtn').addEventListener('click', refreshAll);

$('quickMediaFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('media', file);
  showToast('Uploading media...');
  try {
    const res = await api('/api/upload', { method: 'POST', body: fd });
    state.quickUploadedMedia = res.media;
    $('quickMediaPreview').style.display = 'flex';
    $('quickMediaPreview').innerHTML = `
      <span>Attached <strong>${escapeHtml(res.media.type.toUpperCase())}</strong>: ${escapeHtml(res.media.filename)}</span>
      <button type="button" class="tiny-btn" onclick="clearQuickMedia()">Remove</button>
    `;
    showToast('Media ready to publish.');
  } catch (err) {
    showToast(err.message);
  }
});

window.clearQuickMedia = () => {
  state.quickUploadedMedia = null;
  $('quickMediaFile').value = '';
  $('quickMediaPreview').style.display = 'none';
  $('quickMediaPreview').innerHTML = '';
};

$('mediaFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('media', file);
  $('editMediaStatus').textContent = 'Uploading media...';
  try {
    const res = await api('/api/upload', { method: 'POST', body: fd });
    state.pendingUploadedMedia = res.media;
    $('editMediaStatus').textContent = `Uploaded ${res.media.type}: ${res.media.localPath}`;
    showToast('Media uploaded.');
  } catch (err) {
    $('editMediaStatus').textContent = 'Upload failed';
    showToast(err.message);
  }
});

$('postForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('editPostId').value;
  const platforms = Array.from(document.querySelectorAll('#editPlatforms input:checked')).map((c) => c.value);
  const publicUrl = $('editPublicUrl').value.trim();
  const baseMedia = state.pendingUploadedMedia || { type: 'none', localPath: '', publicUrl: '' };

  let mediaType = baseMedia.type || 'none';
  if (publicUrl && mediaType === 'none') {
    mediaType = /\.(png|jpe?g|webp|gif)(\?|$)/i.test(publicUrl) ? 'image' : 'video';
  }

  const payload = {
    day: Number($('editDay').value),
    scheduledAt: new Date($('editScheduledAt').value).toISOString(),
    title: $('editTitle').value.trim(),
    text: $('editText').value.trim(),
    videoScript: $('editVideoScript').value.trim(),
    hashtags: $('editHashtags').value.split(',').map((s) => s.trim()).filter(Boolean),
    platforms,
    youtubePrivacy: $('editYoutubePrivacy').value,
    media: {
      type: mediaType,
      localPath: baseMedia.localPath || '',
      publicUrl
    }
  };

  try {
    if (id) {
      await api(`/api/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
      showToast('Post updated.');
    } else {
      await api('/api/posts', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Post added to queue.');
    }
    $('postModal').classList.remove('open');
    await refreshAll();
  } catch (err) {
    showToast(err.message);
  }
});

$('verifyAllBtn').addEventListener('click', async () => {
  const configured = Object.values(state.connections).filter((c) => c.configured);
  if (!configured.length) {
    showToast('Save at least one account first.');
    return;
  }
  for (const conn of configured) {
    await window.verifyConnectionOnly(conn.id);
  }
});

async function runDuePosts() {
  const dryRun = $('dryRunToggle').checked;
  try {
    const res = await api('/api/runner/tick', {
      method: 'POST',
      body: JSON.stringify({ dryRun })
    });
    await refreshAll();
    openInfoModal(
      dryRun ? 'Scheduler Tick (Dry Run)' : 'Scheduler Tick (Live)',
      `<pre style="white-space:pre-wrap;font-size:12px;">${escapeHtml(JSON.stringify(res.summary, null, 2))}</pre>`
    );
  } catch (err) {
    showToast(err.message);
  }
}

$('runSchedulerBtn').addEventListener('click', runDuePosts);
$('queueRunDueBtn').addEventListener('click', runDuePosts);

$('exportQueueBtn').addEventListener('click', () => {
  if (!state.postsData) return;
  const blob = new Blob([JSON.stringify(state.postsData, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'posts.json';
  a.click();
});

$('openGithubModalBtn').addEventListener('click', () => {
  openInfoModal(
    'Offline GitHub Actions Setup',
    `<p class="muted-text" style="margin-bottom:10px;">Your workflow lives at <code>.github/workflows/social-scheduler.yml</code>. It runs hourly even when your PC is off.</p>
     <ol style="font-size:13px;line-height:1.6;padding-left:18px;">
       <li>Connect your GitHub account in the <strong>Connections</strong> tab.</li>
       <li>Push this project to your GitHub repository.</li>
       <li>Add the same API keys from <code>.env</code> into <strong>GitHub Repo → Settings → Secrets and variables → Actions</strong>.</li>
       <li>Commit your scheduled <code>data/posts.json</code> and test with <strong>Actions → Run workflow (dry_run=true)</strong>.</li>
     </ol>`
  );
});

$('openLogsModalBtn').addEventListener('click', () => {
  const logs = (state.postsData?.logs || []).slice().reverse().slice(0, 25);
  const html = logs.length
    ? logs.map((l) => `<div class="cred-row"><div><strong>${escapeHtml(l.type)}</strong><div>${escapeHtml(l.message)}</div></div><span class="muted-text">${formatDateNice(l.timestamp)}</span></div>`).join('')
    : '<p class="muted-text">No logs recorded yet.</p>';
  openInfoModal('Recent Activity Logs', html);
});

$('saveWaveConfigBtn').addEventListener('click', async () => {
  try {
    await api('/api/wave', {
      method: 'PATCH',
      body: JSON.stringify({
        preferences: {
          skills: $('waveSkillsInput').value.split(',').map((s) => s.trim()).filter(Boolean),
          maxDifficulty: $('waveDifficultySelect').value,
          dailyCap: Number($('waveDailyCapInput').value) || 25
        },
        endpoints: {
          issuesUrl: $('waveIssuesUrlInput').value.trim(),
          applyUrl: $('waveApplyUrlInput').value.trim()
        },
        researchNotes: $('waveNotesInput').value
      })
    });
    showToast('Wave Hunter config saved.');
  } catch (err) {
    showToast(err.message);
  }
});

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => $(btn.dataset.closeModal).classList.remove('open'));
});

$('startDateInput').value = toLocalInputValue(new Date().toISOString());
updateDryRunUI();

// Support ?view=connections redirect after YouTube OAuth
const urlParams = new URLSearchParams(window.location.search);
const initialView = urlParams.get('view');
if (initialView && $(`view-${initialView}`)) {
  setActiveView(initialView);
}
if (urlParams.get('youtube') === 'connected') {
  showToast('YouTube connected via Google OAuth!');
}

refreshAll();
