/**
 * ElevenLabs TTS synthesis supporting:
 *   1) True low-latency HTTP streaming (`synthesizeVoiceStream` -> /stream endpoint)
 *      piping audio/mpeg chunks directly to the browser without waiting for full download.
 *   2) Base64 helper (`synthesizeVoiceBase64`) for /api/speak-test compatibility.
 *
 * Supports expressive v4 / v3 inline Audio Tags ([laughs], [sighs], [sarcastic], etc.)
 * with clean automatic fallback across eleven_v4 -> eleven_v3 -> eleven_flash_v2_5.
 */

async function fetchElevenLabsAudio({
  apiKey,
  voiceId,
  modelId = 'eleven_v4',
  text,
  stream = true,
}) {
  const cleanKey = String(apiKey || '').trim();
  const cleanVoice = String(voiceId || '').trim();
  if (!cleanKey || !cleanVoice || !text) return null;

  const chain = Array.from(
    new Set([modelId, 'eleven_v4', 'eleven_v3', 'eleven_flash_v2_5'].filter(Boolean))
  );
  let lastErr = '';

  for (const candidate of chain) {
    const isExpressiveV34 = /^eleven_v[34]/i.test(candidate);
    const inputText = isExpressiveV34
      ? text
      : String(text).replace(/\[[^\]]*\]/g, ' ').replace(/\s{2,}/g, ' ').trim();

    const pathSuffix = stream ? '/stream' : '';
    const latencyParam = stream && !isExpressiveV34 ? '&optimize_streaming_latency=3' : '';
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      cleanVoice
    )}${pathSuffix}?output_format=mp3_44100_128${latencyParam}`;

    const body = isExpressiveV34
      ? {
          text: inputText,
          model_id: candidate,
          voice_settings: {
            stability: 0.5,
          },
        }
      : {
          text: inputText,
          model_id: candidate,
          voice_settings: {
            stability: 0.48,
            similarity_boost: 0.78,
            style: 0.25,
            use_speaker_boost: true,
          },
        };

    let res = null;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': cleanKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch (netErr) {
      lastErr = `ElevenLabs network/timeout on ${candidate}: ${netErr?.message || netErr}`;
      console.warn(JSON.stringify({ tag: 'TTS_RETRY', model: candidate, reason: lastErr }));
      await new Promise((r) => setTimeout(r, 350));
      continue;
    }

    if (res.ok) {
      const contentLen = res.headers.get('content-length');
      if (contentLen === '0') {
        lastErr = `ElevenLabs returned 0 bytes on ${candidate}`;
        console.warn(JSON.stringify({ tag: 'TTS_RETRY', model: candidate, reason: lastErr }));
        continue;
      }
      return { response: res, modelUsed: candidate };
    }

    const detail = (await res.text().catch(() => '')).slice(0, 200);
    lastErr = `ElevenLabs TTS failed (${res.status}) on ${candidate}: ${detail}`;
    console.warn(JSON.stringify({ tag: 'TTS_FAIL', model: candidate, status: res.status, detail }));
    if (res.status === 401 || res.status === 403) {
      break;
    }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  throw new Error(lastErr || 'ElevenLabs TTS failed');
}

export async function synthesizeVoiceStream({
  apiKey,
  voiceId,
  modelId = 'eleven_v4',
  text,
}) {
  return fetchElevenLabsAudio({ apiKey, voiceId, modelId, text, stream: true });
}

export async function synthesizeVoiceBase64({
  apiKey,
  voiceId,
  modelId = 'eleven_v4',
  text,
}) {
  const result = await fetchElevenLabsAudio({
    apiKey,
    voiceId,
    modelId,
    text,
    stream: false,
  });
  if (!result) return null;
  const buf = await result.response.arrayBuffer();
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
