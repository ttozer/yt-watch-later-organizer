# Watch Later Organizer (Chrome Extension)

A lightweight, local-first Chrome Extension (Manifest V3) to scan your YouTube **Watch Later** playlist (up to the 5,000-video cap), organize older videos into playlists, and bulk-clear Watch Later while protecting your most recent $N$ saves.

> **Why a Chrome Extension?**  
> Google's official YouTube Data API v3 blocks access to the `WL` (Watch Later) playlist (`403 watchLaterNotAccessible`). This extension runs inside your existing signed-in `youtube.com` browser session using YouTube's internal web client endpoints.

## Features
- **Full Watch Later Scan:** Paginates through all saved Watch Later videos and caches them locally in `chrome.storage.local`.
- **JSON Backup Export:** Download a complete JSON backup of your Watch Later list before making any changes.
- **Protect Recent $N$ Videos:** Lock the first or last $N$ videos (default `500`) so they are never moved or deleted during bulk actions.
- **Channel & Keyword Filtering:** Browse a channel sidebar sorted by video count, search with comma-separated OR keywords, or filter by watched/unavailable status.
- **Batch Move & Remove:** Create playlists, move selected videos, or bulk-clear unprotected videos with throttled requests and automatic 1-by-1 fallback for deleted/private videos.
- **Import Plan JSON:** Load a `{ "Playlist Name": ["videoId", ...] }` file (see `playlist-plan.example.json`) to create playlists and move thousands of videos automatically.

## Installation (Unpacked Extension)
1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select this folder.
5. Make sure you have a signed-in `https://www.youtube.com` tab open in Chrome.
6. Click the **Watch Later Organizer** extension icon to open the dashboard.

## Usage
1. Click **Scan Watch Later** to fetch your list.
2. Click **Export JSON Backup** to save a local copy.
3. Check the **Top (#1) — Bottom (#...)** preview line to confirm whether your newest videos are at the top (**Keep First N**) or bottom (**Keep Last N**), and adjust the protected count if desired.
4. Organize videos by channel/keyword, or import a `playlist-plan.json` via **Import Plan JSON** and click **Apply Plan**.
5. Use **Clear All Unprotected** to remove any remaining older videos from Watch Later.

## Disclaimer
This project uses YouTube's internal web client endpoints (`youtubei/v1`). It is not affiliated with or endorsed by Google/YouTube, and YouTube updates may occasionally require endpoint adjustments. Use at your own risk and always export a backup first.
