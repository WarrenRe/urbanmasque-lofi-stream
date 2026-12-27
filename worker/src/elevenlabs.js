/**
 * ElevenLabs TTS synthesis returning base64-encoded MP3 for the 3D frontend AudioMixer.
 */
export async function synthesizeVoiceBase64({
  apiKey,
  voiceId,
  modelId = 'eleven_flash_v2_5',
  text,
}) {
  const cleanKey = String(apiKey || '').trim();
  const cleanVoice = String(voiceId || '').trim();
  if (!cleanKey || !cleanVoice || !text) return null;

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    cleanVoice
  )}?output_format=mp3_44100_128`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': cleanKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text,
      model_id: modelId,
      voice_settings: {
        stability: 0.48,
        similarity_boost: 0.78,
        style: 0.25,
        use_speaker_boost: true,
      },
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 180);
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${detail}`);
  }

  const buf = await res.arrayBuffer();
  return arrayBufferToBase64(buf);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
