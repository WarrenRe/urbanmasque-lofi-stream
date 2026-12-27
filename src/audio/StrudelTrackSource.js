/**
 * Future-ready Strudel (strudel.cc) pattern adapter.
 *
 * When Warren's Strudel GitHub repo is live, entries in public/music/playlist.json
 * with { type: "strudel", url: "...", durationSec: 180 } are fetched here and routed
 * into the same Web Audio musicGain bus as Suno AI MP3 tracks—so shuffle, loop,
 * beat-reactive head-bobbing, and voice auto-ducking work identically.
 *
 * To activate full Strudel runtime synthesis later:
 *   npm install @strudel/web
 * and import { initStrudel, evaluate, hush } from '@strudel/web'.
 */
export class StrudelTrackSource {
  constructor(audioContext, outputNode) {
    this.ctx = audioContext;
    this.outputNode = outputNode;
    this.timer = null;
    this.activeHush = null;
  }

  async play(track, repoBaseUrl, onEnded) {
    this.stop();
    const targetUrl = track.url?.startsWith('http')
      ? track.url
      : repoBaseUrl
        ? `${repoBaseUrl.replace(/\/$/, '')}/${track.url.replace(/^\//, '')}`
        : track.url;

    try {
      const res = await fetch(targetUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const patternCode = await res.text();

      // If @strudel/web is mounted globally (window.strudelEvaluate), run it live
      if (typeof window.strudelEvaluate === 'function') {
        await window.strudelEvaluate(patternCode, {
          audioContext: this.ctx,
          destination: this.outputNode,
        });
        this.activeHush = window.strudelHush || null;
        const durationMs = (track.durationSec || 180) * 1000;
        this.timer = setTimeout(() => {
          this.stop();
          onEnded?.();
        }, durationMs);
        return true;
      }

      console.info(
        `[StrudelTrackSource] Loaded pattern "${track.title}" (${patternCode.length} chars). ` +
          'Install @strudel/web when ready to synthesize Strudel patterns live.'
      );
      return false;
    } catch (err) {
      console.warn('[StrudelTrackSource] Pattern unavailable, falling back:', err.message);
      return false;
    }
  }

  stop() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (typeof this.activeHush === 'function') {
      try {
        this.activeHush();
      } catch {
        // ignore
      }
      this.activeHush = null;
    }
  }
}
