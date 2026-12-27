# UrbanMasque Lo-Fi AI Streamer Room

Interactive 3D lo-fi streamer room built with **Three.js + Blender + Cloudflare Workers** for **GitHub Pages** and **OBS Studio -> YouTube Live**.

## Quick Start (Local Demo Mode — Zero API Keys Needed)

```powershell
npm install
npm run dev
```

Open the local URL in your browser to test:
- **Start Lo-Fi Audio & Next Track** (built-in lo-fi synth until you drop Suno `.mp3` files or Strudel patterns into `public/music/`)
- **Simulate Superchat ($10)** (ducks music, turns avatar to the over-the-shoulder camera, lip-syncs, pulses RGB room lights, pins Superchat card on the 9:16 vertical monitor)
- **Simulate Regular Chat Reply**
- **Preview OBS Transparent Cutout** (switches the primary 16:9 monitor to transparent alpha cutout for `midjourney.tv`)

## OBS Studio Live Stream Setup (Layering `midjourney.tv`)

1. Create a 1920x1080 scene in OBS Studio.
2. **Bottom Layer:** Add a **Browser Source** pointing to `https://midjourney.tv` (resize/position behind the 16:9 monitor cutout).
3. **Top Layer:** Add a **Browser Source** pointing to your GitHub Pages URL with Live Mode parameters:
   ```
   https://<your-user>.github.io/<repo>/?mode=live&worker=https://<your-worker>.workers.dev&token=<YOUR_STREAM_TOKEN>&videoId=<YOUTUBE_LIVE_VIDEO_ID>
   ```
   - Check **"Control audio via OBS"** and ensure custom CSS leaves `body { background-color: rgba(0,0,0,0); }` transparent.
   - The Demo Mode panel hides automatically in `?mode=live`, and the primary 16:9 monitor becomes a clean transparent cutout so `midjourney.tv` shines through behind the avatar and boom mic.

## Cloudflare Worker Deployment (YouTube + Gemini Flash + ElevenLabs)

```powershell
cd worker
npm install
npx wrangler secret put STREAM_ACCESS_TOKEN
npx wrangler secret put YOUTUBE_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ELEVENLABS_API_KEY
npx wrangler secret put ELEVENLABS_VOICE_ID
npm run deploy
```

## Swapping In Your Rigged `.fbx` Likeness & Suno/Strudel Music

- **Avatar:** Drop your rigged `.glb` (preserving bone names `Chest`, `Neck`, `Head`, `Jaw`, `LeftForeArm`, `RightForeArm`, and optional `jawOpen`/`viseme_aa` morph targets) into `public/models/avatar.glb`.
- **Music:** Drop Suno `.mp3` files into `public/music/` and register them (plus future Strudel GitHub repo URLs) in `public/music/playlist.json`.
