// InnerTube API client used by dashboard.html via background.js -> youtube.com MAIN world.

export async function callInnerTube(endpoint, body) {
  const res = await chrome.runtime.sendMessage({
    type: 'EXEC_INNERTUBE',
    payload: { endpoint, body }
  });
  if (!res || !res.ok) {
    throw new Error(res?.error || 'InnerTube request failed');
  }
  return res.data;
}

export async function fetchWatchLater(onProgress) {
  const videos = [];
  const seen = new Set();

  let data = await callInnerTube('browse', { browseId: 'VLWL' });
  let parsed = extractPlaylistItemsAndContinuation(data);

  for (const v of parsed.items) {
    const key = v.setVideoId || v.videoId;
    if (!seen.has(key)) {
      seen.add(key);
      videos.push(v);
    }
  }
  onProgress?.(videos.length);

  let continuation = parsed.continuation;
  let safetyCounter = 0;
  while (continuation && safetyCounter < 120) {
    safetyCounter += 1;
    data = await callInnerTube('browse', { continuation });
    parsed = extractPlaylistItemsAndContinuation(data);

    let addedThisPage = 0;
    for (const v of parsed.items) {
      const key = v.setVideoId || v.videoId;
      if (!seen.has(key)) {
        seen.add(key);
        videos.push(v);
        addedThisPage += 1;
      }
    }
    onProgress?.(videos.length);

    if (addedThisPage === 0 && !parsed.continuation) break;
    continuation = parsed.continuation;
    await sleep(250);
  }

  return videos;
}

function extractPlaylistItemsAndContinuation(root) {
  const items = [];
  let continuation = null;

  // Traverse JSON tree to handle both initial browse response and continuation actions.
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) {
        stack.push(node[i]);
      }
      continue;
    }

    if (node.playlistVideoRenderer) {
      const r = node.playlistVideoRenderer;
      if (r.videoId) {
        items.push({
          videoId: r.videoId,
          setVideoId: r.setVideoId || null,
          title: getText(r.title) || '(Untitled / Unavailable)',
          channel: getText(r.shortBylineText) || 'Unknown Channel',
          duration: getText(r.lengthText) || '',
          index: parseInt(getText(r.index) || String(items.length + 1), 10),
          watchedPercent: getWatchedPercent(r.thumbnailOverlays)
        });
      }
      continue;
    }

    if (node.continuationItemRenderer) {
      const token = findContinuationToken(node.continuationItemRenderer);
      if (token) continuation = token;
      continue;
    }

    if (node.nextContinuationData?.continuation) {
      continuation = node.nextContinuationData.continuation;
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }

  return { items, continuation };
}

function findContinuationToken(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }
    if (typeof node.continuationCommand?.token === 'string') {
      return node.continuationCommand.token;
    }
    if (typeof node.nextContinuationData?.continuation === 'string') {
      return node.nextContinuationData.continuation;
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return null;
}

function getText(obj) {
  if (!obj) return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r.text || '').join('');
  return '';
}

function getWatchedPercent(overlays) {
  if (!Array.isArray(overlays)) return 0;
  for (const o of overlays) {
    const p = o?.thumbnailOverlayResumePlaybackRenderer?.percentDurationWatched;
    if (typeof p === 'number') return p;
  }
  return 0;
}

export async function fetchUserPlaylists(sampleVideoId) {
  if (!sampleVideoId) return [];
  const data = await callInnerTube('playlist/get_add_to_playlist', {
    videoIds: [sampleVideoId],
    excludeWatchLater: true
  });

  const playlists = [];
  const stack = [data];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
      continue;
    }
    if (node.playlistAddToOptionRenderer) {
      const r = node.playlistAddToOptionRenderer;
      if (r.playlistId && r.playlistId !== 'WL') {
        playlists.push({
          playlistId: r.playlistId,
          title: getText(r.title) || r.playlistId
        });
      }
      continue;
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }

  // Deduplicate and sort alphabetically
  const unique = new Map();
  for (const p of playlists) {
    if (!unique.has(p.playlistId)) unique.set(p.playlistId, p);
  }
  return Array.from(unique.values()).sort((a, b) => a.title.localeCompare(b.title));
}

export async function createPlaylist(title, privacyStatus = 'PRIVATE') {
  const data = await callInnerTube('playlist/create', {
    title,
    privacyStatus
  });
  if (!data?.playlistId) {
    throw new Error('Failed to create playlist (no playlistId returned).');
  }
  return { playlistId: data.playlistId, title };
}

export async function addVideosToPlaylist(playlistId, videoIds, onProgress, shouldStop) {
  return runBatchWithFallback(
    playlistId,
    videoIds,
    (videoId) => ({
      action: 'ACTION_ADD_VIDEO',
      addedVideoId: videoId
    }),
    onProgress,
    shouldStop
  );
}

export async function removeVideosFromWatchLater(items, onProgress, shouldStop) {
  return runBatchWithFallback(
    'WL',
    items,
    (item) =>
      item.setVideoId
        ? { action: 'ACTION_REMOVE_VIDEO', setVideoId: item.setVideoId }
        : { action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID', removedVideoId: item.videoId },
    onProgress,
    shouldStop,
    (item) => ({
      action: 'ACTION_REMOVE_VIDEO_BY_VIDEO_ID',
      removedVideoId: item.videoId
    })
  );
}

async function runBatchWithFallback(playlistId, items, buildAction, onProgress, shouldStop, buildFallbackAction = null) {
  const BATCH_SIZE = 20;
  let processed = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    if (shouldStop?.()) break;
    const chunk = items.slice(i, i + BATCH_SIZE);
    const actions = chunk.map(buildAction);

    try {
      await callInnerTube('browse/edit_playlist', { playlistId, actions });
      processed += chunk.length;
      onProgress?.(processed, items.length);
    } catch (err) {
      const msg = String(err?.message || '');
      if (!msg.includes('Precondition') && !msg.includes('400')) {
        throw err;
      }

      // A single deleted/private/already-moved video fails the whole batch; retry 1-by-1 and skip bad ones.
      for (const item of chunk) {
        if (shouldStop?.()) break;
        try {
          await callInnerTube('browse/edit_playlist', {
            playlistId,
            actions: [buildAction(item)]
          });
        } catch (singleErr) {
          if (buildFallbackAction) {
            try {
              await callInnerTube('browse/edit_playlist', {
                playlistId,
                actions: [buildFallbackAction(item)]
              });
            } catch {
              console.warn('[WL Organizer] Skipping item after fallback failed:', item, singleErr?.message);
            }
          } else {
            console.warn('[WL Organizer] Skipping item after Precondition failure:', item, singleErr?.message);
          }
        }
        processed += 1;
        onProgress?.(processed, items.length);
        await sleep(150);
      }
    }

    if (i + BATCH_SIZE < items.length) {
      await sleep(650);
    }
  }

  return processed;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
