import {
  fetchWatchLater,
  fetchUserPlaylists,
  createPlaylist,
  addVideosToPlaylist,
  removeVideosFromWatchLater
} from './innertube.js';

const DEFAULT_KEEP_COUNT = 500;
const STORAGE_KEY = 'wl_organizer_state_v1';

const state = {
  videos: [],
  playlists: [],
  keepCount: DEFAULT_KEEP_COUNT,
  keepMode: 'first', // 'first' | 'last'
  hideProtected: true,
  selectedChannel: null,
  channelFilterText: '',
  videoSearchText: '',
  quickFilter: 'all',
  selectedIds: new Set(),
  importedPlan: null,
  busy: false,
  stopRequested: false
};

const el = {
  scanBtn: document.getElementById('scanBtn'),
  exportBtn: document.getElementById('exportBtn'),
  importPlanInput: document.getElementById('importPlanInput'),
  planCard: document.getElementById('planCard'),
  planSummary: document.getElementById('planSummary'),
  planPreview: document.getElementById('planPreview'),
  applyPlanBtn: document.getElementById('applyPlanBtn'),
  discardPlanBtn: document.getElementById('discardPlanBtn'),
  statsText: document.getElementById('statsText'),
  errorBanner: document.getElementById('errorBanner'),
  progressWrap: document.getElementById('progressWrap'),
  progressLabel: document.getElementById('progressLabel'),
  progressBar: document.getElementById('progressBar'),
  stopBtn: document.getElementById('stopBtn'),
  keepCount: document.getElementById('keepCount'),
  keepMode: document.getElementById('keepMode'),
  hideProtected: document.getElementById('hideProtected'),
  orderPreview: document.getElementById('orderPreview'),
  clearUnprotectedBtn: document.getElementById('clearUnprotectedBtn'),
  channelSearch: document.getElementById('channelSearch'),
  clearChannelFilterBtn: document.getElementById('clearChannelFilterBtn'),
  channelList: document.getElementById('channelList'),
  videoSearch: document.getElementById('videoSearch'),
  quickFilter: document.getElementById('quickFilter'),
  selectVisibleBtn: document.getElementById('selectVisibleBtn'),
  deselectAllBtn: document.getElementById('deselectAllBtn'),
  selectedCount: document.getElementById('selectedCount'),
  targetPlaylistSelect: document.getElementById('targetPlaylistSelect'),
  newPlaylistName: document.getElementById('newPlaylistName'),
  createPlaylistBtn: document.getElementById('createPlaylistBtn'),
  moveSelectedBtn: document.getElementById('moveSelectedBtn'),
  removeSelectedBtn: document.getElementById('removeSelectedBtn'),
  videoList: document.getElementById('videoList')
};

init();

async function init() {
  const saved = await chrome.storage.local.get(STORAGE_KEY);
  if (saved[STORAGE_KEY]) {
    const data = saved[STORAGE_KEY];
    state.videos = data.videos || [];
    state.playlists = data.playlists || [];
    state.keepCount = Number.isInteger(data.keepCount) ? data.keepCount : DEFAULT_KEEP_COUNT;
    state.keepMode = data.keepMode || 'first';
    el.keepCount.value = state.keepCount;
    el.keepMode.value = state.keepMode;
  }

  bindEvents();
  render();
}

function bindEvents() {
  el.scanBtn.addEventListener('click', handleScan);
  el.exportBtn.addEventListener('click', handleExport);
  el.importPlanInput.addEventListener('change', handleImportPlan);
  el.applyPlanBtn.addEventListener('click', handleApplyPlan);
  el.discardPlanBtn.addEventListener('click', () => {
    state.importedPlan = null;
    el.planCard.style.display = 'none';
    el.importPlanInput.value = '';
  });
  el.stopBtn.addEventListener('click', () => { state.stopRequested = true; });

  el.keepCount.addEventListener('change', () => {
    const val = parseInt(el.keepCount.value, 10);
    state.keepCount = Number.isFinite(val) && val >= 0 ? val : DEFAULT_KEEP_COUNT;
    el.keepCount.value = state.keepCount;
    state.selectedIds.clear();
    persist();
    render();
  });

  el.keepMode.addEventListener('change', () => {
    state.keepMode = el.keepMode.value;
    state.selectedIds.clear();
    persist();
    render();
  });

  el.hideProtected.addEventListener('change', () => {
    state.hideProtected = el.hideProtected.checked;
    render();
  });

  el.channelSearch.addEventListener('input', () => {
    state.channelFilterText = el.channelSearch.value.trim().toLowerCase();
    renderChannels();
  });

  el.clearChannelFilterBtn.addEventListener('click', () => {
    state.selectedChannel = null;
    render();
  });

  el.videoSearch.addEventListener('input', () => {
    state.videoSearchText = el.videoSearch.value.trim().toLowerCase();
    renderVideos();
  });

  el.quickFilter.addEventListener('change', () => {
    state.quickFilter = el.quickFilter.value;
    renderVideos();
  });

  el.selectVisibleBtn.addEventListener('click', () => {
    for (const v of getVisibleVideos()) {
      if (!isProtected(v)) state.selectedIds.add(getItemKey(v));
    }
    renderVideos();
    updateActionButtons();
  });

  el.deselectAllBtn.addEventListener('click', () => {
    state.selectedIds.clear();
    renderVideos();
    updateActionButtons();
  });

  el.createPlaylistBtn.addEventListener('click', handleCreatePlaylist);
  el.targetPlaylistSelect.addEventListener('change', updateActionButtons);
  el.moveSelectedBtn.addEventListener('click', handleMoveSelected);
  el.removeSelectedBtn.addEventListener('click', handleRemoveSelected);
  el.clearUnprotectedBtn.addEventListener('click', handleClearAllUnprotected);
}

function getItemKey(v) {
  return v.setVideoId || v.videoId;
}

function getProtectedSet() {
  const set = new Set();
  const total = state.videos.length;
  if (total === 0) return set;

  const slice = state.keepMode === 'first'
    ? state.videos.slice(0, state.keepCount)
    : state.videos.slice(Math.max(0, total - state.keepCount));

  for (const v of slice) set.add(getItemKey(v));
  return set;
}

function isProtected(v, protectedSet = getProtectedSet()) {
  return protectedSet.has(getItemKey(v));
}

function getVisibleVideos() {
  const protectedSet = getProtectedSet();
  const terms = state.videoSearchText
    ? state.videoSearchText.split(',').map((t) => t.trim()).filter(Boolean)
    : [];

  return state.videos.filter((v) => {
    if (state.hideProtected && protectedSet.has(getItemKey(v))) return false;
    if (state.selectedChannel && v.channel !== state.selectedChannel) return false;
    if (state.quickFilter === 'watched' && v.watchedPercent < 80) return false;
    if (state.quickFilter === 'unavailable' && !v.title.startsWith('(Untitled')) return false;

    if (terms.length > 0) {
      const hay = `${v.title} ${v.channel}`.toLowerCase();
      if (!terms.some((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

async function handleScan() {
  clearError();
  setBusy(true, 'Scanning Watch Later...', 0, 100);
  try {
    const videos = await fetchWatchLater((count) => {
      el.progressLabel.textContent = `Scanning Watch Later... (${count} videos found)`;
      el.progressBar.value = Math.min(95, Math.round((count / 5000) * 100));
    });

    state.videos = videos;
    state.selectedIds.clear();

    if (videos.length > 0) {
      el.progressLabel.textContent = 'Loading your playlists...';
      state.playlists = await fetchUserPlaylists(videos[0].videoId);
    }

    await persist();
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy(false);
  }
}

function handleExport() {
  const blob = new Blob([JSON.stringify(state.videos, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `watch-later-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function handleImportPlan(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  clearError();

  try {
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Plan JSON must be an object mapping playlist names to arrays of videoId strings.');
    }

    const protectedSet = getProtectedSet();
    const unprotectedByVideoId = new Map();
    for (const v of state.videos) {
      if (!protectedSet.has(getItemKey(v))) {
        unprotectedByVideoId.set(v.videoId, v);
      }
    }

    const plan = [];
    let totalMatched = 0;
    for (const [playlistName, ids] of Object.entries(raw)) {
      if (!Array.isArray(ids)) continue;
      const items = [];
      const seen = new Set();
      for (const vid of ids) {
        const match = unprotectedByVideoId.get(vid);
        if (match && !seen.has(vid)) {
          seen.add(vid);
          items.push(match);
        }
      }
      if (items.length > 0) {
        plan.push({ playlistName, items });
        totalMatched += items.length;
      }
    }

    if (plan.length === 0) {
      throw new Error('No unprotected videos in your current Watch Later scan matched the imported plan.');
    }

    state.importedPlan = plan;
    el.planSummary.textContent = `${plan.length} playlists, ${totalMatched} unprotected videos matched (protected 500 excluded).`;
    el.planPreview.textContent = plan.map((p) => `${p.playlistName} (${p.items.length})`).join(' · ');
    el.planCard.style.display = 'block';
  } catch (err) {
    showError(err.message);
  }
}

async function handleApplyPlan() {
  if (!state.importedPlan || state.importedPlan.length === 0) return;
  const totalVideos = state.importedPlan.reduce((sum, p) => sum + p.items.length, 0);
  if (!confirm(`Apply plan across ${state.importedPlan.length} playlists (${totalVideos} videos)? This will create any missing playlists, add the videos, and remove them from Watch Later.`)) {
    return;
  }

  clearError();
  setBusy(true, 'Applying categorization plan...', 0, totalVideos * 2);
  let progressSoFar = 0;

  try {
    if (state.videos.length > 0) {
      el.progressLabel.textContent = 'Refreshing existing playlists...';
      state.playlists = await fetchUserPlaylists(state.videos[0].videoId);
    }

    const existingByTitle = new Map(
      state.playlists.map((p) => [p.title.trim().toLowerCase(), p])
    );

    for (const group of state.importedPlan) {
      if (state.stopRequested) break;

      let target = existingByTitle.get(group.playlistName.trim().toLowerCase());
      if (!target) {
        el.progressLabel.textContent = `Creating playlist "${group.playlistName}"...`;
        target = await createPlaylist(group.playlistName, 'PRIVATE');
        state.playlists.push(target);
        existingByTitle.set(target.title.trim().toLowerCase(), target);
      }

      const addedCount = await addVideosToPlaylist(
        target.playlistId,
        group.items.map((v) => v.videoId),
        (done) => {
          el.progressLabel.textContent = `[${group.playlistName}] Adding ${done}/${group.items.length}...`;
          el.progressBar.value = progressSoFar + done;
        },
        () => state.stopRequested
      );
      progressSoFar += addedCount;
      if (state.stopRequested) break;

      const removedCount = await removeVideosFromWatchLater(
        group.items,
        (done) => {
          el.progressLabel.textContent = `[${group.playlistName}] Removing from WL ${done}/${group.items.length}...`;
          el.progressBar.value = progressSoFar + done;
        },
        () => state.stopRequested
      );
      progressSoFar += removedCount;

      const removedKeys = new Set(group.items.slice(0, removedCount).map(getItemKey));
      state.videos = state.videos.filter((v) => !removedKeys.has(getItemKey(v)));
      await persist();
    }

    if (!state.stopRequested) {
      state.importedPlan = null;
      el.planCard.style.display = 'none';
      el.importPlanInput.value = '';
    }
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy(false);
  }
}

async function handleCreatePlaylist() {
  const name = el.newPlaylistName.value.trim();
  if (!name) return;
  clearError();
  setBusy(true, `Creating playlist "${name}"...`, 20, 100);
  try {
    const created = await createPlaylist(name, 'PRIVATE');
    state.playlists.push(created);
    state.playlists.sort((a, b) => a.title.localeCompare(b.title));
    el.newPlaylistName.value = '';
    await persist();
    renderPlaylists();
    el.targetPlaylistSelect.value = created.playlistId;
    updateActionButtons();
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy(false);
  }
}

async function handleMoveSelected() {
  const playlistId = el.targetPlaylistSelect.value;
  if (!playlistId) return;

  const protectedSet = getProtectedSet();
  const targets = state.videos.filter((v) => state.selectedIds.has(getItemKey(v)) && !protectedSet.has(getItemKey(v)));
  if (targets.length === 0) return;

  const playlistTitle = state.playlists.find((p) => p.playlistId === playlistId)?.title || playlistId;
  clearError();
  setBusy(true, `Adding ${targets.length} videos to "${playlistTitle}"...`, 0, targets.length * 2);

  try {
    const addedCount = await addVideosToPlaylist(
      playlistId,
      targets.map((v) => v.videoId),
      (done) => {
        el.progressLabel.textContent = `Adding to "${playlistTitle}": ${done}/${targets.length}`;
        el.progressBar.value = done;
      },
      () => state.stopRequested
    );

    if (state.stopRequested) {
      showError(`Stopped after adding ${addedCount} videos. Watch Later was not modified yet.`);
      return;
    }

    el.progressLabel.textContent = `Removing ${targets.length} videos from Watch Later...`;
    const removedCount = await removeVideosFromWatchLater(
      targets,
      (done) => {
        el.progressLabel.textContent = `Removing from Watch Later: ${done}/${targets.length}`;
        el.progressBar.value = targets.length + done;
      },
      () => state.stopRequested
    );

    const removedKeys = new Set(targets.slice(0, removedCount).map(getItemKey));
    state.videos = state.videos.filter((v) => !removedKeys.has(getItemKey(v)));
    for (const k of removedKeys) state.selectedIds.delete(k);

    await persist();
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy(false);
  }
}

async function handleRemoveSelected() {
  const protectedSet = getProtectedSet();
  const targets = state.videos.filter((v) => state.selectedIds.has(getItemKey(v)) && !protectedSet.has(getItemKey(v)));
  if (targets.length === 0) return;

  if (!confirm(`Remove ${targets.length} selected videos from Watch Later? (Make sure you exported a backup first!)`)) {
    return;
  }

  await runWatchLaterRemoval(targets);
}

async function handleClearAllUnprotected() {
  const protectedSet = getProtectedSet();
  const targets = state.videos.filter((v) => !protectedSet.has(getItemKey(v)));
  if (targets.length === 0) return;

  if (!confirm(`Remove ALL ${targets.length} unprotected videos from Watch Later and keep only the ${Math.min(state.keepCount, state.videos.length)} protected videos?`)) {
    return;
  }

  await runWatchLaterRemoval(targets);
}

async function runWatchLaterRemoval(targets) {
  clearError();
  setBusy(true, `Removing ${targets.length} videos from Watch Later...`, 0, targets.length);
  try {
    const removedCount = await removeVideosFromWatchLater(
      targets,
      (done) => {
        el.progressLabel.textContent = `Removing from Watch Later: ${done}/${targets.length}`;
        el.progressBar.value = done;
      },
      () => state.stopRequested
    );

    const removedKeys = new Set(targets.slice(0, removedCount).map(getItemKey));
    state.videos = state.videos.filter((v) => !removedKeys.has(getItemKey(v)));
    for (const k of removedKeys) state.selectedIds.delete(k);

    await persist();
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    setBusy(false);
  }
}

function render() {
  const total = state.videos.length;
  const protectedCount = Math.min(state.keepCount, total);
  const unprotectedCount = Math.max(0, total - protectedCount);

  el.statsText.innerHTML = total === 0
    ? 'No scan loaded yet.'
    : `Total: <strong>${total}</strong> &nbsp;|&nbsp; Protected: <strong>${protectedCount}</strong> &nbsp;|&nbsp; Unprotected: <strong>${unprotectedCount}</strong>`;

  el.exportBtn.disabled = total === 0 || state.busy;
  el.clearUnprotectedBtn.disabled = unprotectedCount === 0 || state.busy;

  if (total > 0) {
    const first = state.videos[0];
    const last = state.videos[total - 1];
    el.orderPreview.textContent = `Top (#1): "${first.title}" (${first.channel})  —  Bottom (#${total}): "${last.title}" (${last.channel})`;
  } else {
    el.orderPreview.textContent = 'Scan Watch Later to verify whether your newest videos are at the top or bottom of the list.';
  }

  renderPlaylists();
  renderChannels();
  renderVideos();
  updateActionButtons();
}

function renderPlaylists() {
  const current = el.targetPlaylistSelect.value;
  el.targetPlaylistSelect.innerHTML = '<option value="">-- Select Target Playlist --</option>';
  for (const p of state.playlists) {
    const opt = document.createElement('option');
    opt.value = p.playlistId;
    opt.textContent = p.title;
    el.targetPlaylistSelect.appendChild(opt);
  }
  if (current) el.targetPlaylistSelect.value = current;
}

function renderChannels() {
  const protectedSet = getProtectedSet();
  const counts = new Map();
  for (const v of state.videos) {
    if (state.hideProtected && protectedSet.has(getItemKey(v))) continue;
    counts.set(v.channel, (counts.get(v.channel) || 0) + 1);
  }

  const entries = Array.from(counts.entries())
    .filter(([name]) => !state.channelFilterText || name.toLowerCase().includes(state.channelFilterText))
    .sort((a, b) => b[1] - a[1]);

  el.channelList.innerHTML = '';
  for (const [channel, count] of entries.slice(0, 200)) {
    const btn = document.createElement('button');
    btn.className = `channel-item${state.selectedChannel === channel ? ' active' : ''}`;
    btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(channel)}</span><span class="badge">${count}</span>`;
    btn.addEventListener('click', () => {
      state.selectedChannel = state.selectedChannel === channel ? null : channel;
      renderChannels();
      renderVideos();
    });
    el.channelList.appendChild(btn);
  }
}

function renderVideos() {
  const visible = getVisibleVideos();
  const protectedSet = getProtectedSet();

  el.videoList.innerHTML = '';
  if (visible.length === 0) {
    el.videoList.innerHTML = '<div style="padding:20px;color:#9a9aa6;font-size:13px;">No videos match the current filter.</div>';
    return;
  }

  // Render up to 500 rows at a time to keep DOM snappy
  const frag = document.createDocumentFragment();
  const limit = Math.min(visible.length, 500);
  for (let i = 0; i < limit; i += 1) {
    const v = visible[i];
    const key = getItemKey(v);
    const prot = protectedSet.has(key);

    const row = document.createElement('div');
    row.className = `video-row${prot ? ' protected' : ''}`;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.disabled = prot;
    cb.checked = state.selectedIds.has(key);
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedIds.add(key);
      else state.selectedIds.delete(key);
      updateActionButtons();
    });

    const idx = document.createElement('span');
    idx.className = 'muted';
    idx.textContent = `#${v.index}`;

    const title = document.createElement('div');
    title.className = 'video-title';
    title.innerHTML = `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}" target="_blank" rel="noreferrer">${escapeHtml(v.title)}</a>`;

    const channel = document.createElement('span');
    channel.className = 'muted';
    channel.textContent = v.channel;

    const dur = document.createElement('span');
    dur.className = 'muted';
    dur.textContent = v.duration || (v.watchedPercent >= 80 ? 'Watched' : '');

    row.append(cb, idx, title, channel, dur);
    frag.appendChild(row);
  }

  if (visible.length > limit) {
    const note = document.createElement('div');
    note.style.cssText = 'padding:10px 12px;color:#9a9aa6;font-size:12px;';
    note.textContent = `Showing first ${limit} of ${visible.length} matching videos. Use channel or keyword filters to narrow down.`;
    frag.appendChild(note);
  }

  el.videoList.appendChild(frag);
}

function updateActionButtons() {
  const count = state.selectedIds.size;
  el.selectedCount.textContent = `${count} selected`;
  el.moveSelectedBtn.disabled = state.busy || count === 0 || !el.targetPlaylistSelect.value;
  el.removeSelectedBtn.disabled = state.busy || count === 0;
}

function setBusy(busy, label = '', val = 0, max = 100) {
  state.busy = busy;
  state.stopRequested = false;
  el.progressWrap.classList.toggle('active', busy);
  el.progressLabel.textContent = label;
  el.progressBar.max = max;
  el.progressBar.value = val;
  el.scanBtn.disabled = busy;
  el.exportBtn.disabled = busy || state.videos.length === 0;
  el.createPlaylistBtn.disabled = busy;
  updateActionButtons();
  el.clearUnprotectedBtn.disabled = busy || state.videos.length <= state.keepCount;
}

function showError(msg) {
  el.errorBanner.textContent = msg;
  el.errorBanner.classList.add('active');
}

function clearError() {
  el.errorBanner.textContent = '';
  el.errorBanner.classList.remove('active');
}

async function persist() {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      videos: state.videos,
      playlists: state.playlists,
      keepCount: state.keepCount,
      keepMode: state.keepMode
    }
  });
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}
