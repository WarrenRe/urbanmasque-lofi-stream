/**
 * ElevenLabs TTS synthesis supporting expressive v4 / v3 inline Audio Tags
 * ([laughs], [sighs], [sarcastic], [excited], [curious], [whispers], [woo], etc.)
 * with clean automatic fallback across eleven_v4 -> eleven_v3 -> eleven_flash_v2_5
 * (stripping bracketed tags only if falling back to v2.5 so tags are never read aloud).
 */
export async function synthesizeVoiceBase64({
  apiKey,
  voiceId,
  modelId = 'eleven_v4',
  text,
}) {
  const cleanKey = String(apiKey || '').trim();
  const cleanVoice = String(voiceId || '').trim();
  if (!cleanKey || !cleanVoice || !text) return null;

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    cleanVoice
  )}?output_format=mp3_44100_128`;

  const trySynthesize = async (candidateModel, spokenInput) => {
    const isExpressiveV34 = /^eleven_v[34]/i.test(candidateModel);
    const body = isExpressiveV34
      ? {
          text: spokenInput,
          model_id: candidateModel,
          voice_settings: {
            stability: 0.5,
          },
        }
      : {
          text: spokenInput,
          model_id: candidateModel,
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.78,
            style: 0.25,
            use_speaker_boost: true,
          },
        };

    return fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': cleanKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  };

  // Prefer expressive Audio-Tag models (eleven_v4 -> eleven_v3), then clean tag-stripped v2.5 fallback
  const chain = Array.from(new Set([modelId, 'eleven_v4', 'eleven_v3', 'eleven_flash_v2_5'].filter(Boolean)));
  let res = null;
  let lastErr = '';

  for (const candidate of chain) {
    const supportsTags = /^eleven_v[34]/i.test(candidate);
    const inputText = supportsTags
      ? text
      : String(text).replace(/\[[^\]]*\]/g, ' ').replace(/\s{2,}/g, ' ').trim();

    res = await trySynthesize(candidate, inputText);
    if (res.ok) {
      const buf = await res.arrayBuffer();
      return arrayBufferToBase64(buf);
    }

    const detail = (await res.text().catch(() => '')).slice(0, 200);
    lastErr = `ElevenLabs TTS failed (${res.status}) on ${candidate}: ${detail}`;
    // Stop retrying on auth/quota errors (401/403/429); retry next model on 400/404/422
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      break;
    }
  }

  throw new Error(lastErr || 'ElevenLabs TTS failed');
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
