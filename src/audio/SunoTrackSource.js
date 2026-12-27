/**
 * Plays Suno AI .mp3 / .wav tracks through Web Audio API (fetch -> decodeAudioData -> AudioBufferSourceNode).
 * Avoids Chromium's createMediaElementSource() silent-output / CORS / detached-element quirks
 * and works reliably across Vite dev, GitHub Pages, Chrome, and OBS Browser Source.
 */
export class SunoTrackSource {
  constructor(audioContext, outputNode) {
    this.ctx = audioContext;
    this.outputNode = outputNode;
    this.bufferSource = null;
    this.abortController = null;
    this.bufferCache = new Map();
    this.playToken = 0;
  }

  async play(track, onEnded) {
    this.stop();
    const myToken = ++this.playToken;

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    try {
      let audioBuffer = this.bufferCache.get(track.url);
      if (!audioBuffer) {
        this.abortController = new AbortController();
        const res = await fetch(track.url, { signal: this.abortController.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arrayBuf = await res.arrayBuffer();
        if (myToken !== this.playToken) return;
        audioBuffer = await this.ctx.decodeAudioData(arrayBuf.slice(0));
        if (myToken !== this.playToken) return;
        // Keep last 4 decoded tracks cached in RAM so repeat/skip is instant
        if (this.bufferCache.size >= 4) {
          const oldestKey = this.bufferCache.keys().next().value;
          this.bufferCache.delete(oldestKey);
        }
        this.bufferCache.set(track.url, audioBuffer);
      }

      if (myToken !== this.playToken) return;
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      const src = this.ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(this.outputNode);
      src.onended = () => {
        if (myToken === this.playToken) {
          onEnded?.();
        }
      };

      this.bufferSource = src;
      src.start(0);
    } catch (err) {
      if (err?.name === 'AbortError' || myToken !== this.playToken) return;
      console.warn(`[SunoTrackSource] Could not play ${track.url}:`, err.message);
      onEnded?.();
    }
  }

  stop() {
    this.playToken += 1;
    if (this.abortController) {
      try {
        this.abortController.abort();
      } catch {
        // ignore
      }
      this.abortController = null;
    }
    if (this.bufferSource) {
      try {
        this.bufferSource.onended = null;
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // ignore
      }
      this.bufferSource = null;
    }
  }
}
