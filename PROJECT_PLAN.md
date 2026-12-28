# Project Plan: UrbanMasque Lo-Fi AI Streamer Room

- **Owner:** Warren Reid (`UrbanMasque.com`)
- **Repository:** `https://github.com/WarrenRe/urbanmasque-lofi-stream`
- **Live Demo URL:** `https://warrenre.github.io/urbanmasque-lofi-stream/`
- **Live Cloudflare Worker:** `https://urbanmasque-lofi-worker.warrencreid.workers.dev`
- **Status:** `Phase 4 Complete — LIVE ON AIR (GitHub Pages + Cloudflare Worker + YouTube Live Chat + Gemini Flash + ElevenLabs v4 + OBS Studio)`
- **Created:** 2026-12-27
- **Last Updated:** 2026-12-27 (v0.6.4 Ready for Phase 4 Deployment)

---

## 1. Goal & Concept
Build a web-based 3D lo-fi streamer room (inspired by Lo-Fi Girl and Warren's neon over-the-shoulder reference photo) where a rigged 3D likeness of Warren—wearing over-ear headphones at a glowing RGB desk—listens to his **Suno AI** (and future **Strudel**) music mix, watches **`midjourney.tv`** on his primary 16:9 monitor, reads **YouTube Live Chat** on a vertical **9:16 second monitor**, and responds aloud via **Gemini Flash + ElevenLabs**—smoothly turning to face the over-the-shoulder camera and thanking viewers by name on every **Superchat**.

---

## 2. Locked Design Decisions (From `/grill-me`)

| # | Area | Locked Decision | Notes / Rationale |
| :--- | :--- | :--- | :--- |
| D1 | **Architecture & Hosting** | **GitHub Pages** (static Three.js 3D frontend) + **Cloudflare Workers** (cloud API backend), captured in **OBS** to stream to YouTube. | Keeps all secrets (YouTube, Gemini, ElevenLabs) out of GitHub Pages; Cloudflare Workers free tier runs 24/7 with zero cold-start sleep. |
| D2 | **Live Mode vs. Demo Mode** | **Live Mode** (`?mode=live&token=...` in OBS): live YouTube/Gemini/ElevenLabs + transparent monitor cutout. **Demo Mode** (default public GitHub Pages URL): zero API usage, built-in visual reel on monitor, simulated chat + "Test Superchat" button. | Safe public showcase on GitHub Pages / `UrbanMasque.com` with zero risk of strangers burning API credits. |
| D3 | **Primary 16:9 Monitor (`midjourney.tv`)** | **Transparent WebGL alpha cutout** in OBS Live Mode (live `midjourney.tv` Browser Source layered underneath the 3D scene in OBS, naturally occluded by avatar/mic/bezel). Auto-falls back to a procedural/looping visual canvas in Demo Mode. | Eliminates `X-Frame-Options`/CORS blocks and green-screen color spill on neon lighting. |
| D4 | **Secondary 9:16 Vertical Monitor** | Native **Three.js dynamic CanvasTexture** rendering real-time YouTube Live Chat, Superchat highlight cards, avatar text replies, and "Now Playing" status. | Razor-sharp 3D perspective, zero iframe breakage, instant Superchat visual triggers. |
| D5 | **Avatar & Rigging** | Warren's unrigged static `.fbx` likeness -> rigged in **Blender** (seated pose, **over-ear headphones**, typing/mousing, beat-synced head-bob, smooth over-the-shoulder camera turn, jaw/viseme lip-sync, blinking) -> exported as optimized **`.glb`**. Start with a rigged stand-in `.glb` using identical bone/morph names so swapping in Warren's rigged `.fbx` is drop-in. | Non-destructive workflow; lets us build and verify the entire animation/lip-sync state machine immediately. |
| D6 | **AI Brain & Persona** | **Gemini Flash API** in Cloudflare Workers. Persona: chill **"Warren / UrbanMasque"** creative-tech host (warm, laid-back, 1–2 sentences / ~30 words max, strict anti-troll & prompt-injection guardrails). | Fast latency, low cost, keeps lo-fi stream vibe calm and safe on air. |
| D7 | **Chat Pacing & Voice (ElevenLabs)** | **Superchats:** Voice **ALL** immediately (priority queue -> duck music -> turn to camera -> thank username + respond via ElevenLabs -> highlight on 9:16 screen + subtle RGB pulse). **Regular Chat:** Voice selectively on a **~5-minute cooldown**; display all chat + replies on the 9:16 screen. Read-only YouTube Data API v3 key (no YouTube OAuth chat-posting needed). | Keeps music uninterrupted, protects ElevenLabs credit usage, eliminates YouTube OAuth token maintenance. |
| D8 | **Music Engine (Suno + Future Strudel)** | Unified **`AudioMixer`** driven by `public/music/playlist.json`. Supports **Suno `.mp3`** files stored in `public/music/` now AND drop-in **Strudel** (`strudel.cc`) pattern sources from Warren's future Strudel GitHub repo—all routed through one Web Audio Master Gain + AnalyserNode for unified shuffle/loop, auto-ducking, and beat-reactive head-bob. | Future-proofs the audio pipeline so live-coded Strudel mixes blend seamlessly with Suno tracks. |
| D9 | **3D Room Environment** | **Hybrid Blender + Three.js:** Hero props modeled cleanly in Blender as compressed `.glb` (gaming chair, warm wood desk, 3-fan RGB PC tower, boom-arm mic, ring light on tripod, bookshelf with books/plants, keyboard/mouse/desk mat, dual monitors) + live Three.js neon magenta/cyan lighting, spinning RGB fans, audio-reactive glow, and screen textures. | Matches the reference photo closely while staying lightweight for GitHub Pages and smooth 60fps in OBS. |
| D10 | **GitHub & Safety Protocol** | Build and verify locally first. **Ask First** (brief plain English) before creating/pushing to GitHub or making the repository public. Never commit `.env`, `.dev.vars`, or API keys. | Follows Global Agent Rules & Creative Tech secret hygiene. |

---

## 3. System Architecture

```
                         ┌─────────────────────────────────────┐
                         │      GitHub Pages (Static Web)      │
                         │  Three.js 3D Room + Avatar (.glb)   │
                         │  - AudioMixer (Suno MP3 + Strudel)  │
                         │  - 9:16 Chat Monitor CanvasTexture  │
                         │  - 16:9 Transparent Cutout (OBS)    │
                         │  - Demo Mode (no keys) / Live Mode  │
                         └──────────────────┬──────────────────┘
                                            │ HTTPS (Token-gated in Live Mode)
                                            ▼
                         ┌─────────────────────────────────────┐
                         │     Cloudflare Worker (Backend)     │
                         │  - GET /api/poll (YouTube Live Chat)│
                         │  - Gemini Flash (Persona + Safety)  │
                         │  - ElevenLabs TTS (MP3 + Timings)   │
                         │  - 5-min cooldown + Superchat queue │
                         └───────┬──────────┬──────────┬───────┘
                                 │          │          │
                                 ▼          ▼          ▼
                           YouTube API  Gemini API  ElevenLabs API

  OBS Studio Scene Stack (1920x1080 -> RTMP to YouTube Live):
    Layer 1 (Top):    Browser Source -> GitHub Pages (?mode=live&token=...) [transparent cutout over main monitor]
    Layer 2 (Bottom): Browser Source -> https://midjourney.tv [positioned behind the 16:9 monitor frame]
```

---

## 4. Project File Layout

```
urbanmasque-lofi-stream/
├── PROJECT_PLAN.md              # This living project plan & checklist
├── README.md                    # Setup, OBS layering guide, Strudel & asset drop-in instructions
├── package.json                 # Vite + Three.js frontend scripts
├── index.html                   # Entry page (transparent canvas support for OBS)
├── vite.config.js               # GitHub Pages base-path friendly build config
├── public/
│   ├── models/
│   │   ├── room.glb             # Streamer bedroom hero props (from Blender)
│   │   └── avatar.glb           # Rigged avatar + headphones (stand-in first, Warren's .fbx swap-in)
│   └── music/
│       ├── playlist.json        # Unified Suno MP3 + future Strudel pattern playlist manifest
│       └── README.md            # How to drop Suno .mp3s & link Strudel repo patterns
├── src/
│   ├── main.js                  # App bootstrap, URL mode/token parser, render loop
│   ├── scene/
│   │   ├── StreamerRoom.js      # Loads room.glb (with procedural fallback), neon RGB lights, spinning fans
│   │   ├── AvatarController.js  # Seated pose, beat head-bob, typing, smooth camera turn, lip-sync, blink
│   │   ├── MonitorCutout.js     # 16:9 transparent alpha occluder (OBS Live) + visual shader reel (Demo)
│   │   └── ChatMonitor9x16.js   # Live 9:16 CanvasTexture (chat feed, Superchat cards, Now Playing)
│   ├── audio/
│   │   ├── AudioMixer.js        # Web Audio master bus, auto-ducking, beat analyser, shuffle/loop
│   │   ├── SunoTrackSource.js   # MP3/WAV playback source
│   │   └── StrudelTrackSource.js# Future Strudel (@strudel/web / GitHub repo) adapter hook
│   └── services/
│       ├── LiveBridgeClient.js  # Polls Cloudflare Worker (/api/poll), plays ElevenLabs audio + triggers avatar
│       └── DemoSimulator.js     # Safe zero-key Demo Mode chat & Superchat trigger UI
├── worker/
│   ├── wrangler.toml            # Cloudflare Workers config (secrets via `wrangler secret put`)
│   ├── package.json
│   └── src/
│       ├── index.js             # Router (/api/health, /api/poll, /api/speak-test) + CORS + token auth
│       ├── youtube.js           # YouTube Live Chat v3 poller + Superchat detector
│       ├── brain.js             # Gemini Flash persona prompt + anti-troll/prompt-injection filter
│       └── elevenlabs.js        # ElevenLabs TTS synthesis -> base64 MP3 + amplitude/viseme envelope
└── blender/
    └── build_scene_and_standin.py # Reproducible Blender script (for hero props & avatar rig contract)
```

---

## 5. Master Checklist

### Phase 1 — Core Project & Architecture
- [x] Complete `/grill-me` design interview & lock all 10 architecture decisions
- [x] Create living `PROJECT_PLAN.md` inside workspace
- [x] Scaffold Vite + Three.js frontend (`package.json`, `vite.config.js`, `index.html`, GitHub Pages workflow)
- [x] Implement unified `AudioMixer` (Suno `.mp3` source + `StrudelTrackSource` adapter + smooth auto-ducking + beat analyser + built-in lo-fi Web Audio synth fallback for Demo Mode when no MP3s are dropped in yet)
- [x] Implement `ChatMonitor9x16` live CanvasTexture (YouTube chat scroll, Superchat highlight banner, avatar reply bubbles, Now Playing ticker)
- [x] Implement `MonitorCutout` (OBS transparent alpha cutout in Live Mode + procedural Midjourney-inspired generative visual reel in Demo Mode)
- [x] Implement `StreamerRoom` (reference-photo over-the-shoulder layout: warm wood desk, 3-fan RGB PC tower, ring light, boom mic, gaming chair, bookshelf + plants, neon purple/cyan lights, dual 16:9 + 9:16 monitors, optional `room.glb` loader)
- [x] Implement `AvatarController` (strict bone/morph rig contract: seated pose, over-ear headphones, beat head-bob, typing/mouse idle, smooth over-the-shoulder camera head/torso turn, jaw/viseme lip-sync, blinking, drop-in `avatar.glb` loader)
- [x] Implement `DemoSimulator` (safe public Demo Mode + "Test Superchat" / "Test Chat" / "Preview OBS Cutout" panel, auto-hidden in OBS Live Mode)

### Phase 2 — Cloudflare Workers Backend (YouTube + Gemini + ElevenLabs)
- [x] Scaffold `worker/` with `wrangler.toml`, CORS, and `STREAM_ACCESS_TOKEN` gate
- [x] Build `youtube.js` (resolve `liveChatId` from Video ID + poll `liveChatMessages.list`, detect Superchats & Super Stickers, respect `pollingIntervalMillis`)
- [x] Build `brain.js` (Gemini Flash integration, chill Warren/UrbanMasque persona, ~30-word cap, anti-troll & prompt-injection sanitizer, 5-minute regular-chat cooldown vs. immediate Superchat priority)
- [x] Build `elevenlabs.js` (ElevenLabs TTS call returning base64 MP3 + clean error fallback)
- [x] Connect `LiveBridgeClient.js` to the Cloudflare Worker (with graceful Demo Mode fallback)

### Phase 3 — Blender Modeling & Avatar Rigging
- [x] Document reproducible Blender rig contract (`blender/build_scene_and_standin.py`) and verify Blender 4.3 & 5.3 are installed locally
- [x] Refactor `StreamerRoom.js` into modular named replacement slots (`DeskSlot`, `PcTowerSlot`, `ChairSlot`, `BookshelfSlot`, `RingLightSlot`)
- [x] Add subtle translucent white bottom-left creator attribution overlay (`AssetAttribution.js`) supporting filename-based creator credits
- [x] Download all 35 assets from Google Drive (`3DSceneAssetsOBS`), optimize 14 `.glb` assets in Blender 4.3 (~18.5 MB total), wire Warren's 67-bone rigged likeness (`avatar.glb`) + standalone Neko headphones (`headphones_neko.glb`) + full phoneme lip-sync/blink/smile blendshapes, place `i_am_a_man_wall` as the facing wall inside `interior_8_bedroom`, and apply the 9:16 cyberpunk wallpaper + UrbanMasque crest logo

### Phase 4 — Assets, API Keys, GitHub & OBS Deployment
- [x] Verify full frontend build (`npm run build`) and Cloudflare Worker JS syntax (`node --check`)
- [x] Wire all **17 Low Fidelity Saints Suno `.mp3` tracks** into `public/music/` and `public/music/playlist.json` (ready for future Strudel repo mix-ins)
- [x] Initialize public GitHub repo (`WarrenRe/urbanmasque-lofi-stream`) + push to `main` + enable GitHub Pages auto-deploy
- [x] Deploy Cloudflare Worker (`https://urbanmasque-lofi-worker.warrencreid.workers.dev`)
- [x] Configure encrypted Cloudflare Worker secrets (`STREAM_ACCESS_TOKEN`, `YOUTUBE_API_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`) via `npx wrangler secret put`
- [x] Set up OBS Studio scene stack (`?mode=live` Browser Source + `midjourney.tv` layer) & verified live YouTube connection (`LIVE · WATCHING CHAT`)

### Future Enhancements (Post-Launch)
- Alternate mock-room dissolve transition scene for idle breaks
- Connect Warren's upcoming Strudel GitHub repo patterns into `public/music/playlist.json`

---

## 6. Changelog
- **2026-12-27 (v0.7.4 Gemini Thinking-Mode Auto-Negotiation & 503 Multi-Model Failover):** Fixed Gemini `INVALID_ARGUMENT` / timeout errors in `worker/src/brain.js` by auto-negotiating `thinkingLevel: "LOW"` -> `thinkingBudget: 0` -> omitting `thinkingConfig` (caching the working `{ model, thinkingMode }` combo), adding regex JSON extraction and `maxOutputTokens: 1024`, surfacing concise error codes on the status bar, and clearing `lastGeminiError` on success (`worker/src/index.js`). Added instant failover across `gemini-flash-lite-latest`, `gemini-2.5-flash-lite`, `gemini-2.5-flash`, `gemini-3.5-flash`, and `gemini-3.6-flash` on `429`/`500`/`502`/`503`/`504` responses, plus direct personal answer enforcement. Verified live on YouTube!
- **2026-12-27 (v0.7.3 Gemini JSON/Banter Hardening, 90s Refresh Window & Live Poll Telemetry):** Increased Gemini `maxOutputTokens` (`320 -> 700`) and added array-unwrap + non-empty fallback in `worker/src/brain.js`, clarified playful teasing ("yo you awake?") as friendly banter (never `isTroll`/`skipReply`), widened first-poll refresh window from `35s` to `90s`, and added structured `[POLL]` Worker + `[LiveBridge]` browser telemetry for instant debugging.
- **2026-12-27 (v0.7.2 Auto-Detect Active Live YouTube `videoId`):** Added quota-safe live broadcast auto-detection in `worker/src/youtube.js`, `worker/src/index.js`, `worker/wrangler.toml` (`SEED_VIDEO_ID = "Y3Wi-YVfOjA"` -> auto-resolves Channel ID once), and `LiveBridgeClient.js`. When `?videoId=` is omitted from the OBS URL, the Worker discovers the active broadcast automatically, caches it for the whole stream (with a 5-min negative cache when offline), and seamlessly re-discovers the next broadcast after a stream ends.
- **2026-12-27 (v0.7.1 Fix Suspended AudioContext Hang, MSE Fallback, Full Camera-Turn Replies & Live Diagnostics):** Fixed `AudioMixer.init()` so suspended Chrome/Edge `AudioContext` never blocks the speak queue (`250ms` timeout + auto-unlock on click/key), upgraded `playVoiceStreamResponse` to collect chunks and seamlessly fall back to `decodeAudioData`/Blob `<audio>` if MSE rejects an MP3 frame or autoplay blocks, enabled full `SUPERCHAT_CAMERA` turn on 1-per-minute regular chat replies too so the avatar always faces the viewer when speaking, widened `@urbanmasque` mention matching, and surfaced any Gemini/TTS error cleanly on the 9:16 footer.
- **2026-12-27 (v0.7.0 True ElevenLabs Audio Streaming + FIFO Priority Queues + 1/Min Timestamp Chat & <10 Viewers `@urbanmasque`):** Added `POST /api/tts-stream` (`worker/src/elevenlabs.js`, `worker/src/index.js`) piping ElevenLabs `/stream` audio/mpeg chunks directly to the browser's `MediaSource` (`AudioMixer.js`) overlapped with the avatar's 500ms head turn (eliminating base64 buffering delay inside `/api/poll`). Replaced single queue with strict FIFO tiered queues in `LiveBridgeClient.js` (`Superchats -> Subscribers -> <10-viewer @urbanmasque mentions -> 1-per-minute timestamped regular chat`), added live YouTube `concurrentViewers` polling (cached every 30s in `youtube.js`), and implemented first-message-per-clock-minute regular chat selection.
- **2026-12-27 (v0.6.9 Fixed 9:16 Chat Auto-Scroll & Message Deduplication):** Fixed `ChatMonitor9x16.js` so chat messages are measured newest-to-oldest to fit the visible area (eliminating the overflow `break;` bug that clipped new messages off the bottom of the 9:16 screen), added message-ID deduplication, and added pinned highlight cards for `@urbanmasque` mentions.
- **2026-12-27 (v0.6.8 Slow-Chat `@urbanmasque` Spotlight + Live Poll Fixes):** Added rolling 5-minute chat velocity tracking in `worker/src/index.js` (`SLOW_CHAT_MAX_PER_MIN = 1.5`, `MENTION_COOLDOWN_MS = 15000`). When chat averages <= ~1 msg/min, any chat message mentioning `@urbanmasque` bypasses the 5-minute regular cooldown and triggers the full Superchat experience (camera turn, RGB glow, top `@URBANMASQUE` toast, ElevenLabs voice, and 9:16 chat reply). Also fixed first-poll fresh-message drop (<35s), passed `request` to every `jsonResponse` for consistent CORS headers, and surfaced live Worker errors on the 9:16 status footer.
- **2026-12-27 (v0.6.7 ElevenLabs v4/v3 Inline Audio Tags & -20% Audio Mix Volume):** Upgraded ElevenLabs synthesis (`worker/src/elevenlabs.js`, `worker/wrangler.toml`) to `eleven_v4` (with clean automatic `eleven_v3` -> tag-stripped `eleven_flash_v2_5` fallback), updated Gemini persona prompt (`worker/src/brain.js`) to weave tasteful inline ElevenLabs audio tags (`[laughs]`, `[soft chuckle]`, `[sighs]`, `[exhales]`, `[sarcastic]`, `[curious]`, `[excited]`, `[whispers]`, `[woo]`, etc.) into `spokenText` while keeping `chatText` clean and stripping `[...]` tags before mouth viseme generation (`SpeechVisemeEngine.js`), and lowered playback volume by 20% across voice (`1.0 -> 0.80`) and music (`0.72 -> 0.58`) in `AudioMixer.js` and `public/music/playlist.json`.
- **2026-12-27 (v0.6.6 1-Click `THREE.VideoTexture` Live Tab Capture for Exact 3D `midjourney.tv` Monitor):** Added `attachVideoStream` / `detachVideoStream` in `MonitorCutout.js` + `📺 Link Tab` button (`getDisplayMedia` -> `THREE.VideoTexture`) and `?mode=live&capture=tab` auto-hiding button so Warren can pipe an open `midjourney.tv` Chrome/Edge tab directly onto the 3D monitor mesh with mathematically exact 3D tilt, native Blue Yeti mic/bezel occlusion, and zero OBS 3D tilt filters (avoiding Chromium's cross-origin `<iframe>` OOPIF compositor glitch).
- **2026-12-27 (v0.6.5 Warren Persona, Dual Spoken/Chat Output, $20+ Hype Tier & Troll Log Sheet):** Wired Warren's locked persona (`PERSONA_GUIDE.md`) into `worker/src/brain.js`, `worker/src/index.js`, `worker/wrangler.toml`, `src/main.js`, and `src/services/DemoSimulator.js` — structured dual JSON outputs (`spokenText` 1–2 sentences for ElevenLabs/lip-sync + casual abbreviated `chatText` for the 9:16 monitor), authentic slang (`no cap`, `fr fr`, `let's gooo`, never `bussin`), anti-sub-begging dry sarcasm, `@urbanmasque.tv` IG CTA, calm live-and-let-live politics stance, tiered Superchat energy (`<$20` chill gratitude, repeat-sender dry humor, `$20+` shock & hype), preserved subscriber announcements, and created dedicated Google Sheet `UrbanMasque_Stream_Troll_Log` (ID: `1Epy2VSiXo68KofOWjWSm7csL_A6MsrrA4OuOwBML5uo`, Apps Script webhook in `worker/troll-sheet-webhook.gs`) for logging troll usernames to block.
- **2026-12-27 (v0.6.4 Natural Beat Choreography — 500ms Turn-In & 250ms Hold-Out):** Updated `handleAvatarSpeak` in `src/main.js` so on every Superchat, New Subscriber, and Chat Reply the avatar moves/turns first for `500 ms` before starting facial visemes & voice playback, then holds its gaze for `250 ms` after finishing speech before smoothly returning to default idle stance (guarded with `activeSpeakSeq` against overlapping triggers).
- **2026-12-27 (v0.6.3 Matte Pink Tongue & Silky Syllable-Paced Viseme Blending):** Isolated the exact 680-vertex tongue island in Blender (`avatar.glb`) using `TongueUp` deformation + connected-mesh traversal and applied a natural matte pink PBR material (`Warren_Tongue_MattePink`, roughness `0.88`) while keeping teeth clean ivory. Reworked `SpeechVisemeEngine.js` to 1–2 dominant syllable peaks per word with cosine smoothstep cross-fading and relaxed glide smoothing (`lipLerp = dt * 9.5`, `exprLerp = dt * 3.8`) to eliminate rapid-fire mouth chatter.
- **2026-12-27 (v0.6.2 Locked Default Single-Cam Polish & Ready for Phase 4):** Streamlined back to the locked Default over-the-shoulder view (removed extra camera switcher & back-wall lights for crisp 60 FPS OBS performance) and logged Warren's future idea for an alternate mock-room dissolve transition. Ready for audio check & Phase 4 deployment.
- **2026-12-27 (v0.6.1 Multi-Cam Studio Switcher — 4 Broadcast Views + Idle Auto-Director):** Added `CameraRig.js` with 4 smooth-transition camera angles (`1 Default` over-shoulder, `2 Front` webcam with room/brick wall/bed behind, `3 Bed` cozy view facing the computer corner, `4 PC Tower` perched on top of the Corsair 200R facing Warren), Demo Controls switcher bar, `1`–`4` hotkeys, `?cam=` / `?autocam=1` query flags, optional `🔄 Auto Idle` director (automatically returns to Default during Superchats/Subscribers or OBS Cutout), and inward-facing moody bedroom backdrop walls so no angle sees an empty void.
- **2026-12-27 (v0.6.0 Full-Flexibility Viseme Mouth Engine & New Subscriber Announcements):** Upgraded `SpeechVisemeEngine.js` & `AvatarController.js` to syllable-paced co-articulation driving all 30+ active mouth/jaw/lip/tongue/cheek/brow morph targets (`Jaw_Down`, `MouthOpen`, `AI`, `O`, `E`, `U`, `WQ`, `CDGKNRST`, `L`, `MBP`, `FV`, `UpperLipUp_*`, `LowerLipDown_*`, `UpperLipIn/Out`, `LowerLipIn/Out`, `MouthNarrow_*`, `MouthWhistle_NarrowAdjust_*`, `TongueUp`, `Jaw_Left/Right`, `CheekPuff_*`, `NoseScrunch_*`, asymmetric `BrowsUp_*`) for unmistakably dynamic mouth openness, rounded O/U pucker, and crisp M/B/P closures. Added full **New Subscriber Announcements & Thank-Yous** end-to-end: emerald-teal celebration toast + room pulse + 9:16 pinned subscriber card + camera-turn welcome shoutout + `🎉 New Sub` Demo Controls button, plus Cloudflare Worker `newSponsorEvent`/`memberMilestoneChatEvent` detection and authenticated `POST /api/subscriber` webhook ingest for StreamElements/Streamlabs/OAuth alerts.
- **2026-12-27 (v0.5.9 Forward Eye Seating & Expressive 10-Viseme + ARKit Facial Engine):** Brought Warren's eyeballs `+3.8 mm` closer to the front of the eye sockets (`scale 0.81`) in Blender (`avatar.glb`) so they sit bright and flush behind the eyelids, and built `SpeechVisemeEngine.js` driving all 10 of `Head_Warren`'s real speech visemes (`AI`, `O`, `E`, `U`, `WQ`, `CDGKNRST`, `L`, `MBP`, `FV`, `MouthOpen`, lip narrowing/lifts) plus expressive eyebrow lifts, Duchenne smile eye-squints, and conversational head micro-nods/tilts during Superchats and chat replies.
- **2026-12-27 (v0.5.8 Natural Downward Finger Curl & -25% Mood Exposure):** Fixed finger bone axis to pure `+rx` across all 3 phalanges (Index–Pinky + relaxed thumb) so both hands curl naturally downward over the keyboard and mouse with zero sideways bend toward the thumb, and lowered scene exposure 25% (`1.15 -> 0.86`) for a richer late-night lo-fi mood.
- **2026-12-27 (v0.5.7 Spotless Desktop, Lying Soup Can & Zero-Clip Mouse/Keyboard Hands):** Pulled `bedroom.glb` bed footprint back from the desk, sloped Warren's thighs gently downward beneath the desk underside (eliminating knee clipping through the desktop), trimmed protruding sidewalk faces from `i_am_a_man_wall.glb`, laid `CannedSoup` flat on its side on the desk, and raised/pulled back both IK wrist targets so Warren's right hand rests cleanly on top of the mouse in a crisp L-bend with zero clipping.
- **2026-12-27 (v0.5.6 Mouse L-Bend, Relaxed Superchat Seat, Mic & Soup Can Swap):** Settled Warren 6.5 cm deeper into the gaming chair with neutral relaxed chest during Superchat turns, placed his right hand palm-down squarely on top of the mouse in a crisp L-shaped elbow bend (zero desk clipping), moved the Blue Yeti mic right closer to the Corsair 200R PC case, and placed the canned soup prop in the mic's previous spot between the keyboard and monitors.
- **2026-12-27 (v0.5.5 Warm Golden Key Light, Smooth Shadow Gradients, L-Bend Arms & Superchat Hand Gesture):** Shifted top-mounted ring light halo (`#ffd478`) and `ringKey` (`#ffcc6e`) to warm golden tungsten for crisp contrast against the mural, eliminated shadow-map ripple acne on Warren's face/jersey (`2048px` soft shadow map + disabled self-shadow receiving on avatar meshes), tuned 2-bone IK elbow pole + seating distance for a crisp L-shaped arm bend onto the keyboard near the mouse, and animated hands lifting off the keyboard into a conversational gesture during Superchats before returning cleanly to the keys.
- **2026-12-27 (v0.5.4 Analytical 2-Bone Arm IK, Reclined Posture & Wall Logo Polish):** Added an analytical 2-bone IK solver (`_solveArmIK`) in `AvatarController.js` placing Warren's right hand palm-down squarely on the right half of the white mechanical keyboard next to the mouse and spacing the left hand naturally ~27 cm apart with zero clustering or desk clipping. Re-exported `headphones_neko.glb` with raised dark-pink matte bridge, reclined Warren naturally into the gaming chair with level monitor gaze, and centered the softly lit gold UrbanMasque wall art cleanly on the left brick wall.
- **2026-12-27 (v0.5.3 Logo Placement, Vibrant 9:16 BG, OBS Cutout Depth & Typing Posture):** Moved UrbanMasque wall art flush into the brick corner spot and dimmed its spotlight 50%, boosted 9:16 cyberpunk wallpaper (+50% saturation / +25% brightness), fixed `MonitorCutout` vs Blue Yeti mic draw/depth order so OBS cutout stays cleanly behind the mic, and raised Warren's seated posture + elbow bend so hands rest cleanly above the desk over the mechanical keyboard.
- **2026-12-27 (v0.5.2 Realistic Pupils, Dark-Pink Matte Snug Headphones & Spotlighted Wall Art):** Generated realistic dark-brown iris + black pupil + catchlight eye texture mapped onto socket-seated `Eyes_Warren`, compressed Neko headphone top bridge smoothly onto Warren's crown while locking earcups over his ears and recoloring white parts to dark pink matte, shrunk `urbanmasque_wall_Art` by 30% flush onto the left brick wall, and added a soft dedicated gallery spotlight on it.
- **2026-12-27 (v0.5.1 Eye Socket Fix, Headphones Fit, Blue Yeti Mic & Mural Scale):** Resized & seated `Eyes_Warren` eyeballs cleanly inside eye sockets in Blender (`avatar.glb`), scaled up and lowered Neko headphones (`1.18x`) firmly onto Warren's crown/ears, placed `blue_mic_low_poly` (`jetx3d`) on the desk between the keyboard and main monitor, shrunk & lifted `i_am_a_man_wall` (`0.62x`) so more of the mural shows behind the monitors, and tucked the 9:16 chat monitor closer to the 16:9 monitor for unobstructed readability.
- **2026-12-27 (v0.5 Full Custom Assets, Rigged Warren Likeness & 17 Suno Tracks):** Downloaded all 35 files from `3DSceneAssetsOBS`. Optimized & integrated Warren's 67-bone rigged `.fbx` likeness (2K textures, phoneme lip-sync/blink/smile), standalone fitted Neko headphones (`miren_max`), `interior_8_bedroom` (`dasy444`), aligned `i_am_a_man_wall` behind the monitors, `urbanmasque_wall_Art`, `computer_desk` (`draakon_4d`), `gaming_chair`, `corsair_200r` (`Nick`), mechanical keyboard, mouse (`dnte`), bookbag, canned soup, skateboard, 9:16 cyberpunk wallpaper + logo, bottom-left creator attribution strip, and all 17 Low Fidelity Saints `.mp3` tracks. Added `blob:` to CSP `connect-src` and verified 0 console/network errors at `http://localhost:5173/`.
- **2026-12-27 (v0.4.2 Creator Attribution Ready):** Added small translucent white bottom-left creator attribution bar (`AssetAttribution.js`) with automatic filename attribution parsing (`<asset>__by_<creator>`, `<asset> - <creator>`, or `<asset> (<creator>)`), positioned cleanly beneath the Now Playing pill. Standing by for Warren's Google Drive asset folder & avatar `.fbx`.
- **2026-12-27 (v0.4.1 Perspective Locked):** Angled the 9:16 vertical chat monitor further inward toward the avatar (`rotation.y = 0.56`, `z = -0.11`) for ergonomic orientation and sharper readability; perspective approved by Warren.
- **2026-12-27 (v0.4 Key Light Mount, Monitor Alignment & Mic Removal):** Scaled ring key light to 50% and mounted it on top center of the main 16:9 monitor (moving the key light source with it), aligned avatar/chair/keyboard squarely in front of the main 16:9 monitor, repositioned the slightly isometric camera over the avatar's true right shoulder, and removed the microphone.
- **2026-12-27 (v0.3 Over-the-Right-Shoulder Isometric Framing & Monitor/PC Swap):** Swapped 9:16 live chat monitor (now left of primary 16:9 monitor) and 3-fan RGB PC tower (now right of primary monitor). Adjusted camera to a punched-in, slightly isometric (`30°` FOV) over-the-right-shoulder medium shot framing both monitors, keyboard, mic, part of desk, part of avatar, and part of chair. Updated Superchat over-the-right-shoulder head/chest turn angle and structured room props into named replacement slots for future asset swaps.
- **2026-12-27 (v0.2 Visual Polish & Preview Verified):** Re-staged room layout and 16:9 camera framing to match Warren's reference photo (avatar on left in profile, 3-fan RGB PC tower mid-left, unobstructed 16:9 monitor center, unobstructed 9:16 vertical chat monitor right, ring light far-right, compact Demo Controls bottom-right). Fixed Demo Mode Superchat speech hold timer and verified Superchat camera turn + lip-sync + pinned 9:16 card with 0 console/network errors at `http://localhost:5173/`.
- **2026-12-27 (v0.1 Build):** Built & verified Phase 1 (Three.js streamer room, rigged stand-in avatar with headphones, 16:9 OBS cutout/demo reel, 9:16 live chat monitor, unified Suno+Strudel `AudioMixer`, Demo Mode controls) and Phase 2 (Cloudflare Worker for YouTube Live Chat, Gemini Flash with 5-min cooldown + anti-troll guardrails, and ElevenLabs TTS). `npm run build` passed cleanly.
- **2026-12-27:** Created living `PROJECT_PLAN.md` with all locked `/grill-me` decisions, architecture, file layout, and phased checklist.
