import * as THREE from 'three';
import { StreamerRoom } from './scene/StreamerRoom.js';
import { AvatarController } from './scene/AvatarController.js';
import { MidjourneyEmbed } from './scene/MidjourneyEmbed.js';
import { AssetAttributionBar } from './scene/AssetAttribution.js';
import { AudioMixer } from './audio/AudioMixer.js';
import { LiveBridgeClient } from './services/LiveBridgeClient.js';
import { DemoSimulator } from './services/DemoSimulator.js';

const params = new URLSearchParams(window.location.search);
const isLiveMode = params.get('mode') === 'live';
const useIframeEmbed = params.get('tv') === 'embed';
const embedUrl = params.get('tvUrl') || 'https://www.midjourney.tv/';
const workerUrl = params.get('worker') || '';
const streamToken = params.get('token') || '';
const videoId = params.get('videoId') || '';

// DOM hooks
const css3dLayer = document.getElementById('css3d-layer');
const canvas = document.getElementById('scene-canvas');
const liveLinkBtn = document.getElementById('live-link-btn');
const demoControls = document.getElementById('demo-controls');
const demoStatus = document.getElementById('demo-status');
const trackTitleEl = document.getElementById('track-title');
const trackSourceEl = document.getElementById('track-source');
const eqBars = Array.from(document.querySelectorAll('#audio-eq span'));
const scBanner = document.getElementById('superchat-banner');
const scAuthorEl = document.getElementById('sc-author');
const scAmountEl = document.getElementById('sc-amount');
const scMsgEl = document.getElementById('sc-msg');

if (isLiveMode) {
  demoControls.classList.add('hidden');
  // In browser Window-Capture mode (?mode=live&capture=tab), show a tiny 1-click button
  // that auto-hides the moment your midjourney.tv tab is linked directly onto the 3D monitor!
  if (params.get('capture') === 'tab' && liveLinkBtn) {
    liveLinkBtn.classList.add('visible');
  }
}

// Renderer with alpha enabled for OBS transparent 16:9 monitor cutout
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.86;
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();

// Slightly isometric over-the-avatar's-right-shoulder medium shot (32° FOV):
// Avatar & keyboard sit squarely in front of the main 16:9 monitor; camera peeks over
// the avatar's right shoulder showing both monitors, half-size mounted key light,
// keyboard, part of desk, part of avatar, and part of chair.
const camera = new THREE.PerspectiveCamera(
  33,
  window.innerWidth / window.innerHeight,
  0.05,
  30
);
camera.position.set(1.50, 1.52, 1.28);
camera.lookAt(-0.02, 1.02, -0.15);

const attributionBar = new AssetAttributionBar('asset-attribution');
window.__urbanmasqueAttribution = attributionBar;

const room = new StreamerRoom(scene, attributionBar);
const midjourneyEmbed = new MidjourneyEmbed(css3dLayer, room.monitorCutout.mesh, {
  widthM: 0.75,
  heightM: 0.422,
  url: embedUrl,
});

function setMonitorMode(mode) {
  // 'demo' | 'embed' | 'obs-cutout'
  if (mode === 'embed') {
    room.monitorCutout.detachVideoStream();
    room.monitorCutout.setCutoutMode(true);
    midjourneyEmbed.setEnabled(true);
  } else if (mode === 'obs-cutout') {
    room.monitorCutout.detachVideoStream();
    room.monitorCutout.setCutoutMode(true);
    midjourneyEmbed.setEnabled(false);
  } else {
    room.monitorCutout.setCutoutMode(false);
    midjourneyEmbed.setEnabled(false);
  }
}

async function linkBrowserTabToMonitor() {
  if (room.monitorCutout.videoMode) {
    room.monitorCutout.detachVideoStream();
    if (demoStatus) demoStatus.textContent = 'Monitor: Unlinked tab (Demo Visual Reel)';
    if (liveLinkBtn && params.get('capture') === 'tab') liveLinkBtn.classList.add('visible');
    return;
  }
  if (!navigator.mediaDevices?.getDisplayMedia) {
    if (demoStatus) demoStatus.textContent = 'Monitor: Open in Chrome/Edge to link a browser tab';
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 60 } },
      audio: false,
      preferCurrentTab: false,
    });
    midjourneyEmbed.setEnabled(false);
    await room.monitorCutout.attachVideoStream(stream, () => {
      if (demoStatus) demoStatus.textContent = 'Monitor: Tab stream ended';
      if (liveLinkBtn && params.get('capture') === 'tab') liveLinkBtn.classList.add('visible');
    });
    liveLinkBtn?.classList.remove('visible');
    if (demoStatus) demoStatus.textContent = 'Monitor: Live Tab Mapped Directly in 3D!';
  } catch (err) {
    if (demoStatus) demoStatus.textContent = `Monitor: Tab capture cancelled (${err.name || 'canceled'})`;
  }
}

liveLinkBtn?.addEventListener('click', () => {
  linkBrowserTabToMonitor();
});

// Live Mode defaults to transparent OBS Cutout (or ?capture=tab for 1-click VideoTexture,
// or ?tv=embed for optional affine iframe test). Demo Mode defaults to built-in visual reel.
let activeMonitorMode = useIframeEmbed
  ? 'embed'
  : isLiveMode && params.get('capture') !== 'tab'
    ? 'obs-cutout'
    : 'demo';
setMonitorMode(activeMonitorMode);

const avatar = new AvatarController(scene, attributionBar);
avatar.load('./models/avatar.glb');

const audioMixer = new AudioMixer({
  onTrackChange: (track) => {
    const label = `${track.title}${track.artist ? ` — ${track.artist}` : ''}`;
    trackTitleEl.textContent = label;
    trackSourceEl.textContent =
      track.type === 'mp3'
        ? 'SUNO AI'
        : track.type === 'strudel'
          ? 'STRUDEL'
          : 'DEMO SYNTH';
    room.chatMonitor.setTrack(track.title);
  },
});

let toastHideTimer = null;
function showEventToast({ author, badge, message, isSubscriber = false }) {
  scBanner.classList.toggle('subscriber-theme', isSubscriber);
  scAuthorEl.textContent = isSubscriber ? `🎉 NEW SUBSCRIBER · ${author}` : `⚡ ${author}`;
  scAmountEl.textContent = badge || (isSubscriber ? 'WELCOME!' : '$5.00');
  scMsgEl.textContent = message || '';
  scBanner.classList.add('visible');
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => scBanner.classList.remove('visible'), 7500);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let activeSpeakSeq = 0;

async function handleAvatarSpeak(event) {
  const seqId = ++activeSpeakSeq;
  const {
    isSuperchat,
    isSubscriber: rawIsSub,
    isMention: rawIsMention,
    turnToCamera,
    useTtsStream,
    streamWorkerUrl,
    streamToken: replyStreamToken,
    eventType,
    author,
    amount,
    originalMessage,
    spokenText,
    chatText,
    replyText,
    audioBase64,
  } = event;
  const isSubscriber = Boolean(rawIsSub || eventType === 'subscriber');
  const isMention = Boolean(rawIsMention || eventType === 'mention');
  const isCelebration = Boolean(isSuperchat || isSubscriber || isMention || turnToCamera);
  const voiceLine = spokenText || replyText || '';
  const monitorLine = chatText || voiceLine;

  // Kick off streaming ElevenLabs TTS immediately in parallel with the 500ms head-turn
  // so first audio chunks arrive right as the avatar finishes turning to the camera!
  const effectiveWorkerUrl = streamWorkerUrl || workerUrl;
  const effectiveToken = replyStreamToken || streamToken;
  const streamPromise =
    !audioBase64 && (useTtsStream || (isLiveMode && effectiveWorkerUrl && effectiveToken))
      ? audioMixer.prefetchVoiceStream({
          workerUrl: effectiveWorkerUrl,
          token: effectiveToken,
          text: voiceLine,
        })
      : null;

  // 1) Move/turn avatar FIRST & show notification banner before speaking
  room.chatMonitor.addMessage({
    author: 'WARREN (AI)',
    text: monitorLine,
    type: 'avatar',
  });

  if (isSuperchat) {
    avatar.setState('SUPERCHAT_CAMERA');
    room.triggerSuperchatCelebration();
    room.chatMonitor.setStatus(`SUPERCHAT · THANKING ${author.toUpperCase()}`);
    showEventToast({
      author,
      badge: amount || '$5.00',
      message: originalMessage,
      isSubscriber: false,
    });
    if (demoStatus) demoStatus.textContent = `State: Superchat Camera Turn (${author})`;
  } else if (isSubscriber) {
    avatar.setState('SUPERCHAT_CAMERA');
    room.triggerSubscriberCelebration();
    room.chatMonitor.setStatus(`NEW SUB · WELCOMING ${author.toUpperCase()}`);
    showEventToast({
      author,
      badge: 'WELCOME!',
      message: originalMessage || 'Just subscribed to the channel!',
      isSubscriber: true,
    });
    if (demoStatus) demoStatus.textContent = `State: Welcoming New Subscriber (${author})`;
  } else if (isMention || turnToCamera) {
    avatar.setState('SUPERCHAT_CAMERA');
    room.triggerSuperchatCelebration();
    room.chatMonitor.setStatus(`@URBANMASQUE · REPLYING TO ${author.toUpperCase()}`);
    showEventToast({
      author,
      badge: '@URBANMASQUE',
      message: originalMessage,
      isSubscriber: false,
    });
    if (demoStatus) demoStatus.textContent = `State: @urbanmasque Camera Turn (${author})`;
  } else {
    // Turn over right shoulder toward camera for regular 1/min spoken chat replies too
    // so viewers always see the avatar's face, lip-sync, and reaction when he speaks!
    avatar.setState('SUPERCHAT_CAMERA');
    room.chatMonitor.setStatus(`REPLYING TO ${author.toUpperCase()}`);
    if (demoStatus) demoStatus.textContent = `State: Replying to ${author}`;
  }

  // Wait for BOTH the 0.5s camera turn AND decoded ElevenLabs audio (with 1 auto-retry)
  // so the avatar never starts moving his lips before real voice audio is ready!
  const estSpeechMs = Math.max(3800, Math.min(7600, String(voiceLine).length * 58));

  if (streamPromise) {
    const retryOpts = {
      workerUrl: effectiveWorkerUrl,
      token: effectiveToken,
      text: voiceLine,
    };
    const [, prepared] = await Promise.all([
      delay(500),
      audioMixer.prepareVoicePlayback(streamPromise, retryOpts),
    ]);
    if (seqId !== activeSpeakSeq) return;

    if (prepared.ok) {
      const exactSpeechMs = prepared.durationMs > 0 ? prepared.durationMs : estSpeechMs;
      avatar.startSpeech(voiceLine, exactSpeechMs, isCelebration);
      const playedOk = await audioMixer.playPreparedVoice(prepared);
      if (!playedOk) {
        console.warn('[handleAvatarSpeak] Voice playback failed even after decode');
        room.chatMonitor.setStatus('LIVE · TTS PLAYBACK ERROR');
      }
    } else {
      // Never silently mouth words via broken OBS speechSynthesis when ElevenLabs fails
      console.warn('[handleAvatarSpeak] ElevenLabs TTS unavailable after retry:', prepared.error);
      room.chatMonitor.setStatus(`LIVE · TTS ERROR (${prepared.error || 'RETRY'})`);
      await delay(1200);
    }
  } else {
    await delay(500);
    if (seqId !== activeSpeakSeq) return;
    avatar.startSpeech(voiceLine, estSpeechMs, isCelebration);
    if (audioBase64) {
      await audioMixer.playVoiceBase64(audioBase64);
    } else {
      await audioMixer.simulateDemoSpeech(voiceLine);
    }
  }
  if (seqId !== activeSpeakSeq) return;

  // 3) Finish speaking, hold warm gaze for 0.25s, then return smoothly to default stance
  avatar.stopSpeech();
  await delay(250);
  if (seqId !== activeSpeakSeq) return;

  avatar.setState('IDLE_CHILL');
  room.chatMonitor.setStatus(isLiveMode ? 'LIVE · WATCHING CHAT' : 'DEMO · CHILL VIBES');
  if (demoStatus) demoStatus.textContent = 'State: Idle · Listening to Lo-Fi Mix';
}

// Mode wiring: Live OBS Bridge vs. Safe Public Demo Simulator
if (isLiveMode) {
  // Unlock Web Audio automatically on first click/key if opened in a regular Chrome/Edge tab
  const unlockAudioOnce = () => {
    audioMixer.init().then(() => {
      if (!audioMixer.isPlaying) audioMixer.startOrNext().catch(() => {});
    }).catch(() => {});
  };
  window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
  window.addEventListener('keydown', unlockAudioOnce, { once: true });

  // OBS Browser Source allows autoplay without gesture
  audioMixer.startOrNext().catch(() => {});
  const bridge = new LiveBridgeClient({
    workerUrl,
    token: streamToken,
    videoId,
    onChatMessage: (msg) => room.chatMonitor.addMessage(msg),
    onAvatarSpeak: handleAvatarSpeak,
    onStatus: (status) => room.chatMonitor.setStatus(status),
  });
  bridge.start();
} else {
  const hasLiveWorker = Boolean(workerUrl && streamToken);
  const modeBadge = document.getElementById('mode-badge');
  if (hasLiveWorker && modeBadge) {
    modeBadge.textContent = 'LIVE API TEST';
    if (demoStatus) demoStatus.textContent = 'Live Worker Connected · Click Superchat / New Sub / Chat Reply';
  }

  async function speakViaLiveWorkerOrDemo(event) {
    if (!hasLiveWorker) {
      return handleAvatarSpeak(event);
    }
    try {
      if (demoStatus) demoStatus.textContent = `Calling Gemini + ElevenLabs for ${event.author}...`;
      const res = await fetch(`${workerUrl.replace(/\/$/, '')}/api/speak-test`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${streamToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          author: event.author,
          message: event.originalMessage,
          isSuperchat: Boolean(event.isSuperchat),
          isSubscriber: Boolean(event.isSubscriber || event.eventType === 'subscriber'),
          amount: event.amount || '$10.00',
        }),
      });
      if (!res.ok) throw new Error(`Worker HTTP ${res.status}`);
      const live = await res.json();
      if (live.skipReply || !live.spokenText) {
        if (demoStatus) demoStatus.textContent = `Skipped reply (${live.trollReason || 'filtered'})`;
        return;
      }
      return handleAvatarSpeak({
        ...event,
        spokenText: live.spokenText,
        chatText: live.chatText || live.spokenText,
        replyText: live.spokenText,
        audioBase64: live.audioBase64 || null,
      });
    } catch (err) {
      console.warn('[LiveRehearsal] Falling back to demo voice:', err.message);
      if (demoStatus) demoStatus.textContent = `Worker error (${err.message}) · Demo fallback`;
      return handleAvatarSpeak(event);
    }
  }

  const demo = new DemoSimulator({
    onChatMessage: (msg) => room.chatMonitor.addMessage(msg),
    onAvatarSpeak: speakViaLiveWorkerOrDemo,
  });
  demo.startAmbientChat();

  document.getElementById('btn-audio').addEventListener('click', () => {
    audioMixer.startOrNext();
    demoStatus.textContent = 'State: Playing Lo-Fi Audio';
  });
  document.getElementById('btn-superchat').addEventListener('click', () => {
    demo.triggerSuperchat();
  });
  document.getElementById('btn-sub').addEventListener('click', () => {
    demo.triggerSubscriber();
  });
  document.getElementById('btn-chat').addEventListener('click', () => {
    demo.triggerRegularReply();
  });
  document.getElementById('btn-link-tab').addEventListener('click', () => {
    linkBrowserTabToMonitor();
  });
  document.getElementById('btn-cutout').addEventListener('click', () => {
    activeMonitorMode = activeMonitorMode === 'obs-cutout' ? 'demo' : 'obs-cutout';
    setMonitorMode(activeMonitorMode);
    demoStatus.textContent =
      activeMonitorMode === 'obs-cutout'
        ? 'Monitor: OBS Transparent Cutout Active'
        : 'Monitor: Demo Visual Reel Active';
  });
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  midjourneyEmbed.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  const beatEnergy = audioMixer.getBeatEnergy();
  const voiceLevel = audioMixer.getVoiceLevel();

  // Live audio-signal meter so we visually verify Web Audio output is active
  if (eqBars.length === 3) {
    const lvl = Math.min(1, beatEnergy * 1.4);
    eqBars[0].style.height = `${Math.max(3, Math.round(3 + lvl * 11))}px`;
    eqBars[1].style.height = `${Math.max(3, Math.round(3 + lvl * 13 * (0.7 + 0.3 * Math.sin(elapsed * 9))))}px`;
    eqBars[2].style.height = `${Math.max(3, Math.round(3 + lvl * 9 * (0.7 + 0.3 * Math.cos(elapsed * 7))))}px`;
  }

  room.update(dt, elapsed, beatEnergy);
  avatar.update(dt, elapsed, beatEnergy, voiceLevel);

  midjourneyEmbed.render(camera);
  renderer.render(scene, camera);
}
animate();
