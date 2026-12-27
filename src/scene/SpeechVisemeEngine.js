/**
 * SpeechVisemeEngine — Smooth syllable-level co-articulated viseme & ARKit-style
 * facial expression engine driving Head_Warren's real blendshapes with organic
 * ease-in-out blending (zero rapid-fire chatter).
 */

const EMPHASIS_WORDS = new Set([
  'yo',
  'thank',
  'thanks',
  'appreciate',
  'superchat',
  'subscriber',
  'subscribing',
  'subscribed',
  'welcome',
  'love',
  'shoutout',
  'awesome',
  'fire',
  'crazy',
  'big',
  'huge',
  'glad',
  'locked',
  'fam',
  'crew',
  'room',
]);

// Balanced anatomical mouth recipes (smooth conversational range, never over-stretched)
const VISEME_RECIPES = {
  REST: {
    Jaw_Down: 0.0,
    MouthOpen: 0.0,
    Rest: 0.30,
  },
  AI: {
    AI: 0.68,
    Jaw_Down: 0.30,
    MouthOpen: 0.20,
    LowerLipDown: 0.22,
    UpperLipUp: 0.18,
    LowerLipOut: 0.12,
  },
  O: {
    O: 0.74,
    Jaw_Down: 0.24,
    MouthOpen: 0.16,
    MouthNarrow: 0.62,
    MouthWhistle: 0.48,
    UpperLipOut: 0.36,
    LowerLipOut: 0.32,
  },
  U: {
    U: 0.78,
    Jaw_Down: 0.14,
    MouthOpen: 0.09,
    MouthNarrow: 0.76,
    MouthWhistle: 0.68,
    UpperLipOut: 0.44,
    LowerLipOut: 0.38,
  },
  WQ: {
    WQ: 0.76,
    Jaw_Down: 0.12,
    MouthOpen: 0.08,
    MouthNarrow: 0.68,
    MouthWhistle: 0.70,
    UpperLipOut: 0.40,
    LowerLipOut: 0.34,
  },
  E: {
    E: 0.74,
    Jaw_Down: 0.18,
    MouthOpen: 0.13,
    UpperLipUp: 0.22,
    LowerLipDown: 0.20,
    SmileBoost: 0.24,
  },
  MBP: {
    // Gentle bilabial lip closure
    MBP: 0.88,
    Jaw_Down: 0.0,
    MouthOpen: 0.0,
    UpperLipIn: 0.52,
    LowerLipIn: 0.52,
    MouthUp: 0.16,
    CheekPuff: 0.08,
  },
  FV: {
    FV: 0.76,
    Jaw_Down: 0.10,
    MouthOpen: 0.06,
    LowerLipIn: 0.56,
    UpperLipUp: 0.32,
  },
  L: {
    L: 0.68,
    Jaw_Down: 0.20,
    MouthOpen: 0.14,
    TongueUp: 0.55,
    UpperLipUp: 0.15,
    LowerLipDown: 0.16,
  },
  CDGKNRST: {
    CDGKNRST: 0.64,
    Jaw_Down: 0.14,
    MouthOpen: 0.10,
    UpperLipUp: 0.14,
    LowerLipDown: 0.14,
    TongueUp: 0.18,
  },
};

const MOUTH_CHANNELS = [
  'AI',
  'O',
  'E',
  'U',
  'WQ',
  'CDGKNRST',
  'L',
  'MBP',
  'FV',
  'Rest',
  'Jaw_Down',
  'MouthOpen',
  'UpperLipUp',
  'LowerLipDown',
  'UpperLipIn',
  'UpperLipOut',
  'LowerLipIn',
  'LowerLipOut',
  'MouthNarrow',
  'MouthWhistle',
  'MouthUp',
  'TongueUp',
  'CheekPuff',
];

function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export class SpeechVisemeEngine {
  constructor() {
    this.timeline = [];
    this.startedAt = 0;
    this.durationMs = 0;
    this.active = false;
    this.celebrationMode = false;

    this.smooth = {};
    for (const ch of MOUTH_CHANNELS) this.smooth[ch] = 0;
    this.smooth.BrowsUpL = 0;
    this.smooth.BrowsUpR = 0;
    this.smooth.Smile = 0.08;
    this.smooth.Squint = 0;
    this.smooth.EyesWide = 0;
    this.smooth.NoseScrunch = 0;
    this.smooth.JawShift = 0;
    this.smooth.HeadNod = 0;
    this.smooth.HeadTilt = 0;
  }

  /**
   * Builds a relaxed, syllable-paced timeline (~3-4 smooth mouth shapes per second)
   * with cosine co-articulation between adjacent frames so expressions flow naturally
   * instead of snapping rapidly between every letter.
   */
  startSpeech(text, estimatedDurationMs = null, celebrationMode = false) {
    const raw = String(text || '').trim();
    // Strip inline ElevenLabs v4/v3 audio tags ([laughs], [sighs], etc.) from mouth visemes
    // while boosting facial warmth if expressive laugh/excited tags are present!
    const hasExpressiveBoost = /\[(laughs|laughs harder|soft chuckle|excited|woo|mischievously)\]/i.test(raw);
    const clean = raw.replace(/\[[^\]]*\]/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!clean) {
      this.stopSpeech();
      return;
    }

    this.celebrationMode = Boolean(celebrationMode || hasExpressiveBoost);
    this.timeline = this._buildTimeline(clean);
    const totalWeight = this.timeline.reduce((s, f) => s + f.weight, 0) || 1;
    const estMs = estimatedDurationMs || Math.max(4000, Math.min(8400, clean.length * 60));
    this.durationMs = estMs;
    this.startedAt = performance.now();
    this.active = true;

    let acc = 0;
    for (const frame of this.timeline) {
      frame.tStart = (acc / totalWeight) * estMs;
      acc += frame.weight;
      frame.tEnd = (acc / totalWeight) * estMs;
    }
  }

  stopSpeech() {
    this.active = false;
    this.timeline = [];
  }

  /**
   * Extracts 1-2 dominant syllable visemes per word (plus an optional leading bilabial/labiodental
   * consonant like M/B/P/F/V/W), avoiding per-letter rapid-fire jitter.
   */
  _buildTimeline(text) {
    const tokens = text.split(/\s+/);
    const frames = [];

    for (let wi = 0; wi < tokens.length; wi++) {
      const rawWord = tokens[wi];
      const lower = rawWord.toLowerCase().replace(/[^a-z']/g, '');
      if (!lower) continue;

      const hasExclaim = rawWord.includes('!');
      const hasCommaOrDash = /[,—\-;:]/.test(rawWord);
      const hasPeriodOrQ = /[.?!]/.test(rawWord);
      const isEmphatic = hasExclaim || EMPHASIS_WORDS.has(lower) || wi === 0;
      const isWarm = /thank|appreciate|love|glad|shoutout|welcome|subscrib|brooklyn|vibing|fam|crew/.test(lower);

      const wordBeats = [];

      // Leading visually distinctive consonant (only M/B/P, F/V, W/Q, L)
      const first = lower[0];
      if (first === 'm' || first === 'b' || first === 'p') {
        wordBeats.push({ viseme: 'MBP', weight: 1.0 });
      } else if (first === 'f' || first === 'v') {
        wordBeats.push({ viseme: 'FV', weight: 1.0 });
      } else if (first === 'w' || first === 'q') {
        wordBeats.push({ viseme: 'WQ', weight: 1.1 });
      }

      // Extract syllable vowel peaks (maximum 2 distinct vowel shapes per word for fluid pacing)
      const vowelMatches = lower.match(/(oo|ou|ew|ue|ee|ea|ie|ei|ai|ay|au|aw|oa|ow|[aeiouy])/g) || [];
      for (const v of vowelMatches) {
        let viseme = 'AI';
        if (v === 'oo' || v === 'ou' || v === 'ew' || v === 'ue' || v === 'u') viseme = 'U';
        else if (v === 'oa' || v === 'ow' || v === 'o') viseme = 'O';
        else if (v === 'ee' || v === 'ea' || v === 'ie' || v === 'ei' || v === 'e' || v === 'y') viseme = 'E';
        else viseme = 'AI';

        const prev = wordBeats[wordBeats.length - 1];
        if (!prev || prev.viseme !== viseme) {
          wordBeats.push({ viseme, weight: 2.2 });
        }
        if (wordBeats.length >= 3) break;
      }

      if (wordBeats.length === 0) {
        wordBeats.push({ viseme: 'CDGKNRST', weight: 1.4 });
      }

      // Optional closing bilabial if word ends with m/b/p (e.g. "fam", "room", "sub")
      const last = lower[lower.length - 1];
      if ((last === 'm' || last === 'b' || last === 'p') && wordBeats[wordBeats.length - 1].viseme !== 'MBP') {
        wordBeats.push({ viseme: 'MBP', weight: 0.95 });
      } else if (last === 'l' && wordBeats[wordBeats.length - 1].viseme !== 'L') {
        wordBeats.push({ viseme: 'L', weight: 1.0 });
      }

      for (let bi = 0; bi < wordBeats.length; bi++) {
        frames.push({
          viseme: wordBeats[bi].viseme,
          weight: wordBeats[bi].weight,
          emphatic: isEmphatic,
          warm: isWarm,
          exclaim: hasExclaim,
          wordIdx: wi,
        });
      }

      // Natural phrase/punctuation pauses
      if (hasPeriodOrQ) {
        frames.push({ viseme: 'REST', weight: 3.0, emphatic: false, warm: isWarm, exclaim: false, wordIdx: wi });
      } else if (hasCommaOrDash) {
        frames.push({ viseme: 'REST', weight: 2.0, emphatic: false, warm: isWarm, exclaim: false, wordIdx: wi });
      }
    }

    return frames;
  }

  sample(dt, elapsed, voiceLevel, camWeight) {
    const now = performance.now();
    const isSpeaking = (this.active && now - this.startedAt <= this.durationMs + 350) || voiceLevel > 0.05;

    const target = {};
    for (const ch of MOUTH_CHANNELS) target[ch] = 0;
    target.Rest = isSpeaking ? 0 : 0.25;

    target.BrowsUpL = camWeight * 0.14;
    target.BrowsUpR = camWeight * 0.11;
    target.Smile = 0.08 + camWeight * (this.celebrationMode ? 0.28 : 0.16);
    target.Squint = camWeight * (this.celebrationMode ? 0.16 : 0.09);
    target.EyesWide = 0;
    target.NoseScrunch = 0;
    target.JawShift = 0;
    target.HeadNod = 0;
    target.HeadTilt = Math.sin(elapsed * 0.75) * 0.03 * camWeight;

    if (isSpeaking) {
      // Gentle syllable breathing wave
      const gentleWave = 0.92 + 0.10 * Math.sin(elapsed * 7.5);
      const energy =
        voiceLevel > 0.06
          ? Math.max(0.75, Math.min(1.12, (0.68 + voiceLevel * 0.45) * gentleWave))
          : 0.92 * gentleWave;

      let idx = -1;
      let localT = 0;
      if (this.active && this.timeline.length > 0) {
        const relMs = (now - this.startedAt) % Math.max(1, this.durationMs);
        for (let i = 0; i < this.timeline.length; i++) {
          const f = this.timeline[i];
          if (relMs >= f.tStart && relMs <= f.tEnd) {
            idx = i;
            localT = (relMs - f.tStart) / Math.max(1, f.tEnd - f.tStart);
            break;
          }
        }
      }

      if (idx >= 0) {
        const cur = this.timeline[idx];
        const next = this.timeline[Math.min(this.timeline.length - 1, idx + 1)];

        // Cross-fade smoothly into the next viseme across the final 45% of each syllable beat
        const blendToNext = localT > 0.55 ? smoothstep((localT - 0.55) / 0.45) : 0;
        const wCur = 1 - blendToNext;
        const wNext = blendToNext;

        const addRecipe = (frame, weight) => {
          if (weight <= 0.001) return;
          const recipe = VISEME_RECIPES[frame.viseme] || VISEME_RECIPES.REST;
          const scale = frame.viseme === 'MBP' || frame.viseme === 'REST' ? 1.0 : energy;
          for (const [k, val] of Object.entries(recipe)) {
            if (k === 'SmileBoost') {
              target.Smile += val * Math.min(1, energy) * weight;
            } else if (k in target) {
              target[k] = Math.min(1.0, target[k] + val * scale * weight);
            }
          }
        };

        addRecipe(cur, wCur);
        addRecipe(next, wNext);

        if (cur.viseme !== 'REST' && cur.viseme !== 'MBP') {
          target.JawShift = Math.sin(elapsed * 2.2) * 0.06;
        }
        if (cur.emphatic) {
          target.BrowsUpL += 0.34;
          target.BrowsUpR += 0.28;
          target.EyesWide = 0.16;
          target.HeadNod = 0.065;
        }
        if (cur.warm || this.celebrationMode) {
          target.Smile += 0.14;
          target.Squint += 0.14;
          target.NoseScrunch = cur.exclaim ? 0.12 : 0.05;
        }
        target.HeadTilt = Math.sin(elapsed * 1.15) * 0.055;
      } else if (voiceLevel > 0.05) {
        const cyc = elapsed * 5.2;
        target.Jaw_Down = Math.min(0.32, voiceLevel * 0.36);
        target.MouthOpen = Math.min(0.22, voiceLevel * 0.25);
        target.AI = Math.max(0, Math.sin(cyc)) * voiceLevel * 0.62;
        target.O = Math.max(0, Math.sin(cyc + 2.1)) * voiceLevel * 0.58;
        target.E = Math.max(0, Math.sin(cyc + 4.2)) * voiceLevel * 0.52;
        target.MouthNarrow = target.O * 0.5;
      }
    }

    // Silky smooth co-articulation (~105ms glide for lips/jaw, ~260ms organic flow for brows/smile/head)
    const lipLerp = Math.min(1, dt * 9.5);
    const exprLerp = Math.min(1, dt * 3.8);

    for (const ch of MOUTH_CHANNELS) {
      this.smooth[ch] += (target[ch] - this.smooth[ch]) * lipLerp;
    }
    this.smooth.JawShift += (target.JawShift - this.smooth.JawShift) * exprLerp;
    this.smooth.BrowsUpL += (target.BrowsUpL - this.smooth.BrowsUpL) * exprLerp;
    this.smooth.BrowsUpR += (target.BrowsUpR - this.smooth.BrowsUpR) * exprLerp;
    this.smooth.Smile += (target.Smile - this.smooth.Smile) * exprLerp;
    this.smooth.Squint += (target.Squint - this.smooth.Squint) * exprLerp;
    this.smooth.EyesWide += (target.EyesWide - this.smooth.EyesWide) * exprLerp;
    this.smooth.NoseScrunch += (target.NoseScrunch - this.smooth.NoseScrunch) * exprLerp;
    this.smooth.HeadNod += (target.HeadNod - this.smooth.HeadNod) * exprLerp;
    this.smooth.HeadTilt += (target.HeadTilt - this.smooth.HeadTilt) * exprLerp;

    return this.smooth;
  }
}
