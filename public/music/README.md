# Music Playlist Drop-In Guide (Suno AI + Future Strudel Repo)

Drop your downloaded Suno AI `.mp3` files right into this folder (`public/music/`) and add them to `playlist.json`.

## Adding Suno AI Tracks
```json
{
  "id": "suno-01",
  "title": "Track Title",
  "artist": "Warren (Suno AI)",
  "type": "mp3",
  "url": "./music/track-title.mp3",
  "bpm": 80
}
```
Once at least one `"type": "mp3"` or `"type": "strudel"` entry is present, the built-in `"synth-fallback"` demo tracks are automatically skipped unless you keep them in the array.

## Mixing In Your Future Strudel GitHub Repo
When your Strudel repo is ready, set `"strudelRepoBaseUrl"` in `playlist.json` (or pass direct raw/Pages URLs) and add entries with `"type": "strudel"`:
```json
{
  "id": "strudel-01",
  "title": "Midnight Chord Cycle",
  "artist": "Warren (Strudel)",
  "type": "strudel",
  "url": "https://raw.githubusercontent.com/<your-user>/<your-strudel-repo>/main/patterns/midnight.strudel",
  "durationSec": 180,
  "bpm": 82
}
```
Both Suno MP3 tracks and Strudel patterns share the exact same Web Audio `AudioMixer` bus, so **shuffle**, **crossfade**, **beat-synced head-bobbing**, and **auto-ducking when the avatar speaks** work uniformly across both sources.
