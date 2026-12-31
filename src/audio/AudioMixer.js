/**
 * Unified Web Audio Mixer for Suno AI (.mp3), future Strudel live-coded patterns,
 * built-in Demo Mode lo-fi synth fallback, and ElevenLabs voice playback with
 * smooth auto-ducking and real-time beat/lip-sync amplitude analysis.
 */
import { SunoTrackSource } from './SunoTrackSource.js';
import { StrudelTrackSource } from './StrudelTrackSource.js';

export class AudioMixer {
  constructor({ onTrackChange = () => {} } = {}) {
    this.onTrackChange = onTrackChange;
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.voiceGain = null;
    this.musicAnalyser = null;
    this.voiceAnalyser = null;
    this.musicData = null;
    this.voiceData = null;

    this.playlist = null;
    this.queue = [];
    this.currentIndex = -1;
    this.currentTrack = null;
    this.isPlaying = false;
    this.isDucked = false;

    this.defaultMusicVolume = 0.58;
    this.duckedMusicVolume = 0.13;
    this.voiceVolume = 0.80;

    this.sunoSource = null;
    this.strudelSource = null;
    this.synthTimer = null;
    this.synthStep = 0;

    // Synthetic lip-sync envelope for Demo Mode when ElevenLabs isn't called
    this.syntheticVoiceLevel = 0;
    this.syntheticSpeechUntil = 0;
  }

  _buildAudioGraph() {
    if (this.masterGain) return;
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 1.0;
    this.masterGain.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.defaultMusicVolume;

    this.musicAnalyser = this.ctx.createAnalyser();
    this.musicAnalyser.fftSize = 256;
    this.musicData = new Uint8Array(this.musicAnalyser.frequencyBinCount);

    this.musicGain.connect(this.musicAnalyser);
    this.musicAnalyser.connect(this.masterGain);

    this.voiceGain = this.ctx.createGain();
    this.voiceGain.gain.value = this.voiceVolume;

    this.voiceAnalyser = this.ctx.createAnalyser();
    this.voiceAnalyser.fftSize = 256;
    this.voiceData = new Uint8Array(this.voiceAnalyser.frequencyBinCount);

    this.voiceGain.connect(this.voiceAnalyser);
    this.voiceAnalyser.connect(this.masterGain);

    this.sunoSource = new SunoTrackSource(this.ctx, this.musicGain);
    this.strudelSource = new StrudelTrackSource(this.ctx, this.musicGain);
  }

  async init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    this._buildAudioGraph();

    // Never hang indefinitely on Chrome autoplay policy if AudioContext is suspended
    if (this.ctx.state === 'suspended') {
      await Promise.race([
        this.ctx.resume().catch(() => {}),
        new Promise((r) => setTimeout(r, 250)),
      ]);
    }

    if (!this.playlist) {
      await this.loadPlaylist();
    }
  }

  async loadPlaylist(url = './music/playlist.json') {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.playlist = await res.json();
    } catch {
      this.playlist = {
        shuffle: true,
        loop: true,
        defaultMusicVolume: 0.72,
        duckedMusicVolume: 0.16,
        tracks: [
          {
            id: 'demo-lofi-1',
            title: 'Midnight Masque (Built-In Synth)',
            artist: 'UrbanMasque',
            type: 'synth-fallback',
            bpm: 78,
          },
        ],
      };
    }

    this.defaultMusicVolume = this.playlist.defaultMusicVolume ?? 0.72;
    this.duckedMusicVolume = this.playlist.duckedMusicVolume ?? 0.16;

    // Prefer real Suno MP3 / Strudel tracks whenever present; otherwise keep synth fallbacks
    const realTracks = (this.playlist.tracks || []).filter(
      (t) => t.type === 'mp3' || t.type === 'strudel'
    );
    const activeTracks = realTracks.length > 0 ? realTracks : this.playlist.tracks || [];
    this.queue = [...activeTracks];
    if (this.playlist.shuffle) {
      this._shuffle(this.queue);
    }
  }

  _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  async startOrNext() {
    // Unlock/create AudioContext synchronously inside user click gesture BEFORE any async fetch!
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this._buildAudioGraph();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    await this.init();
    this.stopCurrentTrack();
    if (!this.queue.length) return;

    this.currentIndex = (this.currentIndex + 1) % this.queue.length;
    if (this.currentIndex === 0 && this.playlist?.shuffle && this.isPlaying) {
      this._shuffle(this.queue);
    }

    const track = this.queue[this.currentIndex];
    this.currentTrack = track;
    this.isPlaying = true;
    this.onTrackChange(track);

    if (track.type === 'mp3') {
      await this.sunoSource.play(track, () => this.startOrNext());
    } else if (track.type === 'strudel') {
      const ok = await this.strudelSource.play(
        track,
        this.playlist?.strudelRepoBaseUrl || '',
        () => this.startOrNext()
      );
      if (!ok) {
        // Fallback smoothly to lo-fi synth if external Strudel pattern isn't reachable yet
        this._startLoFiSynth(track.bpm || 80);
      }
    } else {
      this._startLoFiSynth(track.bpm || 78);
    }
  }

  stopCurrentTrack() {
    this.sunoSource?.stop();
    this.strudelSource?.stop();
    if (this.synthTimer) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }

  /**
   * Built-in warm lo-fi Rhodes chord + soft kick loop for instant Demo Mode ambiance
   * before Suno .mp3 files or Strudel repo patterns are dropped in.
   */
  _startLoFiSynth(bpm = 78) {
    const stepMs = (60 / bpm / 2) * 1000; // eighth notes
    const chords = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 349.23], // G7
    ];
    this.synthStep = 0;

    const playStep = () => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const step = this.synthStep % 16;

      // Warm electric piano chord on steps 0 and 8
      if (step === 0 || step === 8) {
        const chordIdx = Math.floor(this.synthStep / 8) % chords.length;
        const notes = chords[chordIdx];
        notes.forEach((freq, idx) => {
          const osc = this.ctx.createOscillator();
          const filter = this.ctx.createBiquadFilter();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + idx * 0.025);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(950, now);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.025);
          gain.gain.exponentialRampToValueAtTime(0.065, now + idx * 0.025 + 0.08);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.musicGain);
          osc.start(now + idx * 0.025);
          osc.stop(now + 2.5);
        });
      }

      // Soft lo-fi kick on beats 0, 6, 10
      if (step === 0 || step === 6 || step === 10) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(115, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.24);
      }

      this.synthStep += 1;
    };

    playStep();
    this.synthTimer = setInterval(playStep, stepMs);
  }

  duckMusic(duck) {
    this.isDucked = duck;
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const target = duck ? this.duckedMusicVolume : this.defaultMusicVolume;
    const ramp = duck ? 0.35 : 0.85;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
    this.musicGain.gain.linearRampToValueAtTime(target, now + ramp);
  }

  /**
   * Starts the ElevenLabs request immediately (can be called BEFORE the
   * 500ms avatar camera-turn so audio is already downloading as he turns).
   */
  prefetchVoiceStream({ workerUrl, token, text }) {
    if (!workerUrl || !token || !text) return null;
    const url = `${workerUrl.replace(/\/$/, '')}/api/tts-stream`;
    return fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({ text }),
    }).catch((err) => {
      console.warn('[AudioMixer] TTS stream fetch failed:', err.message);
      return null;
    });
  }

  /**
   * Downloads and validates full MP3 audio bytes from /api/tts-stream (with 1 automatic
   * retry on transient errors / empty bodies), then decodes into a Web Audio AudioBuffer.
   * Avoids Chromium/OBS CEF MediaSource MP3 frame-boundary glitches and silent truncation.
   */
  async prepareVoicePlayback(responsePromise, retryOpts = null) {
    await this.init();

    const readMp3Bytes = async (resPromise) => {
      const res = await resPromise;
      if (!res || !res.ok) {
        const status = res?.status || 'NET';
        const errBody = res ? await res.text().catch(() => '') : '';
        console.warn(`[AudioMixer] /api/tts-stream failed (${status}):`, errBody.slice(0, 160));
        return { bytes: null, status };
      }
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength < 256) {
        console.warn('[AudioMixer] /api/tts-stream returned empty/tiny audio:', buf?.byteLength || 0);
        return { bytes: null, status: 'EMPTY' };
      }
      return { bytes: buf, status: 200 };
    };

    let result = await readMp3Bytes(responsePromise);

    // One fast retry if the first request hit a transient 429/5xx/network/empty glitch
    if (!result.bytes && retryOpts?.workerUrl && retryOpts?.token && retryOpts?.text) {
      await new Promise((r) => setTimeout(r, 350));
      result = await readMp3Bytes(this.prefetchVoiceStream(retryOpts));
    }

    if (!result.bytes) {
      return { ok: false, error: result.status, audioBuffer: null, arrayBuffer: null, durationMs: 0 };
    }

    // Decode into AudioBuffer so lip-sync matches exact real audio duration
    if (this.ctx && this.ctx.state === 'running') {
      try {
        const audioBuffer = await this.ctx.decodeAudioData(result.bytes.slice(0));
        return {
          ok: true,
          audioBuffer,
          arrayBuffer: result.bytes,
          durationMs: Math.round(audioBuffer.duration * 1000),
        };
      } catch (err) {
        console.warn('[AudioMixer] decodeAudioData failed, keeping raw MP3 fallback:', err?.message);
      }
    }

    return {
      ok: true,
      audioBuffer: null,
      arrayBuffer: result.bytes,
      durationMs: 0,
    };
  }

  /**
   * Plays a prepared AudioBuffer (or raw MP3 fallback if AudioContext isn't running)
   * with automatic music ducking and real-time voiceAnalyser lip-sync levels.
   */
  async playPreparedVoice(prepared) {
    if (!prepared?.ok) return false;
    await this.init();
    this.duckMusic(true);

    try {
      if (prepared.audioBuffer && this.ctx && this.ctx.state === 'running') {
        await new Promise((resolve) => {
          const src = this.ctx.createBufferSource();
          src.buffer = prepared.audioBuffer;
          src.connect(this.voiceGain);
          src.onended = resolve;
          src.start(0);
        });
        return true;
      }
      if (prepared.arrayBuffer) {
        return await this._playMp3ArrayBuffer(prepared.arrayBuffer);
      }
      return false;
    } finally {
      this.duckMusic(false);
    }
  }

  /**
   * Backwards-compatible wrapper that fetches/buffers and plays /api/tts-stream reliably.
   */
  async playVoiceStreamResponse(responsePromise, retryOpts = null) {
    const prepared = await this.prepareVoicePlayback(responsePromise, retryOpts);
    if (!prepared.ok) return false;
    return await this.playPreparedVoice(prepared);
  }

  async _playMp3ArrayBuffer(arrayBuffer) {
    try {
      if (this.ctx && this.ctx.state === 'running') {
        const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
        await new Promise((resolve) => {
          const src = this.ctx.createBufferSource();
          src.buffer = audioBuffer;
          src.connect(this.voiceGain);
          src.onended = resolve;
          src.start(0);
        });
        return true;
      }
    } catch (err) {
      console.warn('[AudioMixer] decodeAudioData failed, trying Blob Audio:', err?.message);
    }

    // Last-resort HTMLAudioElement playback from Blob URL (accurately reports failures!)
    try {
      const blobUrl = URL.createObjectURL(new Blob([arrayBuffer], { type: 'audio/mpeg' }));
      return await new Promise((resolve) => {
        const audio = new Audio(blobUrl);
        audio.volume = Math.min(1, this.voiceVolume);
        let settled = false;
        const done = (ok) => {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(blobUrl);
          resolve(ok);
        };
        audio.onended = () => done(true);
        audio.onerror = () => done(false);
        audio.play().catch((err) => {
          console.warn('[AudioMixer] Blob audio.play() rejected:', err?.message || err);
          done(false);
        });
      });
    } catch {
      return false;
    }
  }

  /**
   * Plays base64-encoded MP3 audio returned by ElevenLabs via the Cloudflare Worker,
   * ducking the music automatically and feeding live amplitude to getVoiceLevel().
   */
  async playVoiceBase64(base64Mp3) {
    await this.init();
    this.duckMusic(true);

    try {
      const binary = atob(base64Mp3);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const audioBuffer = await this.ctx.decodeAudioData(bytes.buffer.slice(0));
      await new Promise((resolve) => {
        const src = this.ctx.createBufferSource();
        src.buffer = audioBuffer;
        src.connect(this.voiceGain);
        src.onended = resolve;
        src.start(0);
      });
    } finally {
      this.duckMusic(false);
    }
  }

  /**
   * Demo Mode speech simulation (uses Web Speech API if available or timed lip-sync
   * envelope so Demo Mode never spends ElevenLabs credits).
   */
  async simulateDemoSpeech(text) {
    await this.init().catch(() => {});
    this.duckMusic(true);
    const estDurationMs = Math.max(3800, Math.min(7200, text.length * 58));
    const startedAt = performance.now();
    this.syntheticSpeechUntil = startedAt + estDurationMs;

    await new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (!finished) {
          finished = true;
          this.syntheticSpeechUntil = 0;
          resolve();
        }
      };

      // Always keep camera turn & lip-sync active for at least estDurationMs even if
      // browser speechSynthesis rejects before a user audio gesture
      const minHoldTimer = setTimeout(done, estDurationMs);

      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.rate = 0.96;
          utter.pitch = 0.92;
          utter.onend = () => {
            if (performance.now() - startedAt > 1400) {
              clearTimeout(minHoldTimer);
              done();
            }
          };
          utter.onerror = () => {
            // Keep minHoldTimer running so lip-sync & camera turn still play smoothly
          };
          window.speechSynthesis.speak(utter);
        } catch {
          // minHoldTimer handles completion cleanly
        }
      }
    });

    this.duckMusic(false);
  }

  getBeatEnergy() {
    if (!this.musicAnalyser || !this.musicData) return 0;
    this.musicAnalyser.getByteFrequencyData(this.musicData);
    // Low-end bass bins (0..10) drive chill head-bobbing
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += this.musicData[i];
    return sum / (10 * 255);
  }

  getVoiceLevel() {
    const now = performance.now();
    if (now < this.syntheticSpeechUntil) {
      // Natural syllable-like modulation for Demo Mode lip-sync
      const t = now * 0.018;
      return Math.max(0, Math.min(1, 0.45 + 0.35 * Math.sin(t) + 0.2 * Math.sin(t * 2.3)));
    }
    if (!this.voiceAnalyser || !this.voiceData) return 0;
    this.voiceAnalyser.getByteTimeDomainData(this.voiceData);
    let sumSq = 0;
    for (let i = 0; i < this.voiceData.length; i++) {
      const v = (this.voiceData[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.voiceData.length);
    return Math.min(1, rms * 5.2);
  }
}
