import type { BookDocument } from '../types';
import { analyzeAndSummarize } from './summarizerEngine';
import {
  autoTagForeignPhrases,
  parseExpressiveBeats,
  splitLanguageChunks,
} from './speechOptimizer';
import type { PersonalVoiceProfile } from './voiceProfileStore';

export type VoiceGender = 'female' | 'male';
export type VietnamRegion = 'north' | 'central' | 'south';
export type ReadingStyle = 'natural' | 'storytelling' | 'energetic' | 'study';
export type CloneBackendMode = 'acoustic-match' | 'local-server' | 'elevenlabs';

export interface TtsLanguageOption {
  code: string;
  googleCode: string;
  label: string;
  femaleVoice: string;
  maleVoice: string;
}

export const TTS_LANGUAGES: TtsLanguageOption[] = [
  {
    code: 'vi',
    googleCode: 'vi',
    label: 'Tiếng Việt',
    femaleVoice: 'vi-VN-HoaiMyNeural',
    maleVoice: 'vi-VN-NamMinhNeural',
  },
  {
    code: 'en-US',
    googleCode: 'en',
    label: 'Tiếng Anh (Mỹ)',
    femaleVoice: 'en-US-EmmaMultilingualNeural',
    maleVoice: 'en-US-AndrewMultilingualNeural',
  },
  {
    code: 'en-GB',
    googleCode: 'en-GB',
    label: 'Tiếng Anh (Anh)',
    femaleVoice: 'en-GB-SoniaNeural',
    maleVoice: 'en-GB-RyanNeural',
  },
  {
    code: 'zh-CN',
    googleCode: 'zh-CN',
    label: 'Tiếng Trung (Phổ thông)',
    femaleVoice: 'zh-CN-XiaoxiaoNeural',
    maleVoice: 'zh-CN-YunxiNeural',
  },
  {
    code: 'ja',
    googleCode: 'ja',
    label: 'Tiếng Nhật (日本語)',
    femaleVoice: 'ja-JP-NanamiNeural',
    maleVoice: 'ja-JP-KeitaNeural',
  },
  {
    code: 'ko',
    googleCode: 'ko',
    label: 'Tiếng Hàn (한국어)',
    femaleVoice: 'ko-KR-SunHiNeural',
    maleVoice: 'ko-KR-InJoonNeural',
  },
  {
    code: 'fr',
    googleCode: 'fr',
    label: 'Tiếng Pháp (Français)',
    femaleVoice: 'fr-FR-DeniseNeural',
    maleVoice: 'fr-FR-HenriNeural',
  },
  {
    code: 'de',
    googleCode: 'de',
    label: 'Tiếng Đức (Deutsch)',
    femaleVoice: 'de-DE-KatjaNeural',
    maleVoice: 'de-DE-ConradNeural',
  },
  {
    code: 'es',
    googleCode: 'es',
    label: 'Tiếng Tây Ban Nha',
    femaleVoice: 'es-ES-ElviraNeural',
    maleVoice: 'es-ES-AlvaroNeural',
  },
  {
    code: 'th',
    googleCode: 'th',
    label: 'Tiếng Thái (ไทย)',
    femaleVoice: 'th-TH-PremwadeeNeural',
    maleVoice: 'th-TH-NiwatNeural',
  },
];

export interface VoiceConfig {
  langCode: string;
  gender: VoiceGender;
  region: VietnamRegion;
  style: ReadingStyle;
  speed: number; // 0.85 .. 1.45 (default 1.12 crisp natural speed!)
  pitchShift: number; // -6 .. +6 semitones
  expressiveMode?: boolean;
  personalVoice?: PersonalVoiceProfile | null;
  cloneBackend?: CloneBackendMode;
  cloneServerUrl?: string;
  elevenLabsApiKey?: string;
  geminiApiKey?: string;
  fptApiKey?: string;
}

export const FPT_REGIONAL_VOICES: Record<
  VietnamRegion,
  { female: { id: string; label: string }; male: { id: string; label: string } }
> = {
  north: {
    female: { id: 'banmai', label: 'Ban Mai (Nữ Miền Bắc)' },
    male: { id: 'leminh', label: 'Lê Minh (Nam Miền Bắc)' },
  },
  central: {
    female: { id: 'myan', label: 'Mỹ An (Nữ Miền Trung - Huế)' },
    male: { id: 'giahuy', label: 'Gia Huy (Nam Miền Trung - Huế)' },
  },
  south: {
    female: { id: 'lannhi', label: 'Lan Nhi (Nữ Miền Nam - Sài Gòn)' },
    male: { id: 'minhquang', label: 'Minh Quang (Nam Miền Nam - Sài Gòn)' },
  },
};

export interface PodcastTurn {
  id: string;
  speaker: 'hostA' | 'hostB';
  speakerName: string;
  gender: VoiceGender;
  text: string;
}

export const READING_STYLES: Array<{
  id: ReadingStyle;
  label: string;
  desc: string;
  rateDelta: number;
  pitchHzDelta: number;
}> = [
  {
    id: 'natural',
    label: 'Tự nhiên / Trò chuyện',
    desc: 'Nhịp linh hoạt, nhấn nhả tự nhiên như người nói thật',
    rateDelta: 0.04,
    pitchHzDelta: 2,
  },
  {
    id: 'storytelling',
    label: 'Kể chuyện / Sách nói',
    desc: 'Nhịp truyền cảm, trầm ấm giàu cảm xúc',
    rateDelta: -0.05,
    pitchHzDelta: -6,
  },
  {
    id: 'energetic',
    label: 'Review / Thuyết trình',
    desc: 'Nhịp nhanh cuốn hút, giàu năng lượng sôi nổi',
    rateDelta: 0.12,
    pitchHzDelta: 8,
  },
  {
    id: 'study',
    label: 'Rõ ràng học tập',
    desc: 'Tốc độ vừa phải, ngắt câu rõ để ghi chép',
    rateDelta: -0.1,
    pitchHzDelta: -2,
  },
];

export const VIETNAM_REGIONS: Array<{
  id: VietnamRegion;
  label: string;
  desc: string;
  rateAdj: number;
  pitchHzAdj: number;
  warmthDb: number;
  clarityDb: number;
}> = [
  {
    id: 'north',
    label: 'Miền Bắc (Hà Nội)',
    desc: 'Âm sắc chuẩn mực, thanh thoát, phát âm sắc nét',
    rateAdj: 0.02,
    pitchHzAdj: 2,
    warmthDb: 0.5,
    clarityDb: 2.2,
  },
  {
    id: 'central',
    label: 'Miền Trung (Huế / Đà Nẵng)',
    desc: 'Nhịp trầm ấm, sâu lắng, âm trung dày dặn',
    rateAdj: -0.04,
    pitchHzAdj: -8,
    warmthDb: 3.5,
    clarityDb: 0,
  },
  {
    id: 'south',
    label: 'Miền Nam (Sài Gòn)',
    desc: 'Nhịp nhanh thân thiện, tươi sáng, cởi mở gần gũi',
    rateAdj: 0.07,
    pitchHzAdj: 6,
    warmthDb: 1.5,
    clarityDb: 1.8,
  },
];

export class StaticHostTtsError extends Error {
  constructor() {
    super('STATIC_HOST_NO_BACKEND');
    this.name = 'StaticHostTtsError';
  }
}

export async function fetchFptRegionalAudio(params: {
  text: string;
  apiKey: string;
  region: VietnamRegion;
  gender: VoiceGender;
  speed?: number;
}): Promise<{ arrayBuffer: ArrayBuffer; engine: string }> {
  const voiceObj = FPT_REGIONAL_VOICES[params.region][params.gender];
  const res = await fetch('/api/fpt-tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: params.apiKey.trim(),
      voice: voiceObj.id,
      speed: params.speed ?? 1.05,
      text: params.text,
    }),
  });
  if (res.ok && (res.headers.get('Content-Type') || '').includes('audio')) {
    return {
      arrayBuffer: await res.arrayBuffer(),
      engine: `fpt-ai-${voiceObj.id}`,
    };
  }
  // Direct browser call attempt (works if FPT.AI returns CORS headers or proxy unavailable)
  const fptSpeed = Math.max(-3, Math.min(3, Math.round(((params.speed ?? 1.05) - 1) * 5)));
  const directRes = await fetch('https://api.fpt.ai/hmi/tts/v5', {
    method: 'POST',
    headers: {
      'api-key': params.apiKey.trim(),
      voice: voiceObj.id,
      speed: String(fptSpeed),
    },
    body: params.text,
  });
  const initJson = (await directRes.json()) as {
    error?: number;
    async?: string;
    message?: string;
  };
  if (!directRes.ok || initJson.error !== 0 || !initJson.async) {
    throw new Error(initJson.message || `FPT.AI TTS lỗi (${directRes.status})`);
  }
  for (let tries = 0; tries < 14; tries++) {
    await new Promise((r) => setTimeout(r, tries === 0 ? 700 : 850));
    const poll = await fetch(initJson.async);
    if (poll.ok) {
      const arr = await poll.arrayBuffer();
      if (arr.byteLength > 512) {
        return { arrayBuffer: arr, engine: `fpt-ai-${voiceObj.id}` };
      }
    }
  }
  throw new Error('FPT.AI TTS phản hồi quá chậm, vui lòng thử lại.');
}

// Call our Vite /api/tts endpoint (Microsoft Edge Neural TTS first -> Google Neural fallback)
export async function fetchRawTtsAudio(params: {
  text: string;
  langCode: string;
  gender: VoiceGender;
  rate?: number;
  pitchHz?: number;
}): Promise<{ arrayBuffer: ArrayBuffer; engine: string }> {
  const langObj =
    TTS_LANGUAGES.find((l) => l.code === params.langCode) || TTS_LANGUAGES[0];
  const voice =
    params.gender === 'male' ? langObj.maleVoice : langObj.femaleVoice;

  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: params.text,
      lang: langObj.googleCode,
      voice,
      rate: Math.max(0.7, Math.min(1.6, params.rate ?? 1.1)),
      pitchHz: Math.round(params.pitchHz ?? 0),
    }),
  });

  if (!res.ok) {
    if (res.status === 404 || res.status === 405) {
      throw new StaticHostTtsError();
    }
    throw new Error(`Lỗi máy chủ giọng đọc (${res.status})`);
  }
  const ct = res.headers.get('Content-Type') || '';
  if (!ct.includes('audio')) {
    throw new StaticHostTtsError();
  }
  const engine = res.headers.get('X-TTS-Engine') || 'edge-neural';
  const arrayBuffer = await res.arrayBuffer();
  return { arrayBuffer, engine };
}

// Convert raw PCM 16-bit mono 24kHz base64 (from Gemini 2.5 Native TTS) into a downloadable WAV Blob
function pcm24kBase64ToWavBlob(base64Pcm: string): { blob: Blob; durationSec: number } {
  const binary = atob(base64Pcm);
  const pcmLen = binary.length;
  const wav = new ArrayBuffer(44 + pcmLen);
  const view = new DataView(wav);
  const sampleRate = 24000;
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmLen, true);
  const outBytes = new Uint8Array(wav, 44);
  for (let i = 0; i < pcmLen; i++) outBytes[i] = binary.charCodeAt(i);
  return {
    blob: new Blob([wav], { type: 'audio/wav' }),
    durationSec: pcmLen / (sampleRate * 2),
  };
}

// Direct Browser-CORS Gemini 2.5 Native Expressive TTS (works right on GitHub Pages with user's Gemini API Key!)
export async function synthesizeGeminiNativeTts(
  text: string,
  config: VoiceConfig
): Promise<{ audioBlob: Blob; audioUrl: string; engine: string; durationSec: number }> {
  const apiKey = config.geminiApiKey?.trim();
  if (!apiKey) throw new Error('Thiếu Gemini API Key');
  const voiceName = config.gender === 'male' ? 'Puck' : 'Kore';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Đọc diễn cảm, tự nhiên, ngắt nghỉ giàu cảm xúc đoạn văn bản sau (tuân thủ các thẻ biểu cảm như [hào hứng], [cười nhẹ], [nhấn mạnh], [trầm lắng], [nghỉ] nhưng KHÔNG đọc thành tiếng tên thẻ):\n\n${text.slice(0, 3500)}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini TTS (${res.status})`);
  }
  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    }>;
  };
  const b64 = json.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!b64) throw new Error('Gemini TTS không trả về dữ liệu audio');

  const { blob, durationSec } = pcm24kBase64ToWavBlob(b64);
  return {
    audioBlob: blob,
    audioUrl: URL.createObjectURL(blob),
    engine: 'gemini-native-tts',
    durationSec,
  };
}

// Expressive Online Live Player for Static Web (GitHub Pages):
// Works 100% FREE with ZERO CORS errors!
// Picks Microsoft Natural / Google system voice if available, otherwise plays chunked Google Translate <audio> directly!
export interface OnlineLiveController {
  stop: () => void;
}

export function playExpressiveOnlineBeats(params: {
  beats: Array<{
    text: string;
    gender: VoiceGender;
    rateMultiplier: number;
    pitchDeltaHz: number;
    pauseAfterMs: number;
    speakerName?: string;
  }>;
  config: VoiceConfig;
  onBeatChange?: (index: number, total: number, label: string) => void;
  onDone?: () => void;
}): OnlineLiveController {
  const { beats, config, onBeatChange, onDone } = params;
  const langObj =
    TTS_LANGUAGES.find((l) => l.code === config.langCode) || TTS_LANGUAGES[0];

  let cancelled = false;
  let activeAudio: HTMLAudioElement | null = null;
  let activeTimer: number | null = null;

  const stop = () => {
    cancelled = true;
    if (activeTimer) window.clearTimeout(activeTimer);
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.src = '';
      activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  const isMaleVoiceName = (name: string) =>
    /(\ban\b|namminh|\bnam\b|\bmale\b|andrew|ryan|david|mark|guy|christopher|george|daniel|james|eric|roger|steffan|leminh|giahuy|minhquang)/i.test(
      name
    );
  const isFemaleVoiceName = (name: string) =>
    /(hoaimy|hoài my|\bfemale\b|emma|sonia|zira|jenny|aria|samantha|victoria|ava|libby|linh|banmai|myan|lannhi|google tiếng việt)/i.test(
      name
    );

  const pickBestBrowserVoice = (
    gender: VoiceGender,
    targetLangCode: string
  ): SpeechSynthesisVoice | null => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    const targetPrefix = targetLangCode.toLowerCase().split('-')[0];
    const matching = voices.filter((v) =>
      v.lang.toLowerCase().startsWith(targetPrefix)
    );
    if (matching.length === 0) return null;

    if (gender === 'female') {
      // Strictly exclude male voices like Windows "Microsoft An - Vietnamese" when Female is selected!
      const femaleNatural = matching.find(
        (v) =>
          /natural|online|google/i.test(v.name) &&
          isFemaleVoiceName(v.name) &&
          !isMaleVoiceName(v.name)
      );
      if (femaleNatural) return femaleNatural;

      const femaleAny = matching.find(
        (v) => isFemaleVoiceName(v.name) && !isMaleVoiceName(v.name)
      );
      if (femaleAny) return femaleAny;

      // For Vietnamese on Windows/Chrome where only male "Microsoft An" exists locally,
      // return null so we cleanly route to Google TTS <audio> (crisp Female Vietnamese voice!)
      if (targetPrefix === 'vi') return null;

      const nonMale = matching.find((v) => !isMaleVoiceName(v.name));
      return nonMale || null;
    }

    // Male voice preference
    const maleNatural = matching.find(
      (v) => /natural|online|google/i.test(v.name) && isMaleVoiceName(v.name)
    );
    if (maleNatural) return maleNatural;
    const maleAny = matching.find(
      (v) => isMaleVoiceName(v.name) && !isFemaleVoiceName(v.name)
    );
    if (maleAny) return maleAny;
    return matching[0];
  };

  const splitShort = (txt: string, max = 165): string[] => {
    const out: string[] = [];
    let rem = txt.trim();
    while (rem.length > max) {
      let cut = rem.lastIndexOf(' ', max);
      if (cut < 30) cut = max;
      out.push(rem.slice(0, cut).trim());
      rem = rem.slice(cut).trim();
    }
    if (rem) out.push(rem);
    return out;
  };

  const playViaGoogleAudioElement = (
    text: string,
    rate: number,
    targetLangCode: string
  ): Promise<void> =>
    new Promise((resolve) => {
      const targetLangObj =
        TTS_LANGUAGES.find((l) => l.code === targetLangCode) || langObj;
      const parts = splitShort(text, 165);
      let idx = 0;
      const next = () => {
        if (cancelled || idx >= parts.length) {
          resolve();
          return;
        }
        const part = parts[idx++];
        const audio = new Audio();
        audio.setAttribute('referrerpolicy', 'no-referrer');
        audio.src = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
          targetLangObj.googleCode
        )}&q=${encodeURIComponent(part)}`;
        audio.playbackRate = Math.max(0.85, Math.min(1.5, rate * 1.06));
        activeAudio = audio;
        audio.onended = () => next();
        audio.onerror = () => next();
        audio.play().catch(() => next());
      };
      next();
    });

  const playViaSpeechSynthesis = (
    text: string,
    voice: SpeechSynthesisVoice,
    rate: number,
    pitch: number
  ): Promise<void> =>
    new Promise((resolve) => {
      if (cancelled) {
        resolve();
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.voice = voice;
      utter.lang = voice.lang;
      utter.rate = Math.max(0.75, Math.min(1.5, rate));
      utter.pitch = Math.max(0.6, Math.min(1.45, pitch));
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });

  (async () => {
    for (let i = 0; i < beats.length; i++) {
      if (cancelled) break;
      const b = beats[i];
      const displayPreview = b.text.replace(/\[(en|ja|zh|ko|fr)\s*:\s*([^\]]+)\]/gi, '$2');
      onBeatChange?.(
        i + 1,
        beats.length,
        b.speakerName
          ? `${b.speakerName}: ${displayPreview.slice(0, 60)}`
          : displayPreview.slice(0, 75)
      );

      const beatRate = Math.max(0.85, Math.min(1.45, config.speed * b.rateMultiplier));
      const basePitch = 1 + config.pitchShift * 0.05 + b.pitchDeltaHz * 0.008;

      // Auto-tag English/foreign words if reading Vietnamese so code-switching works even without manual tags!
      const preparedText =
        config.langCode === 'vi' && !/\[en\s*:/i.test(b.text)
          ? autoTagForeignPhrases(b.text)
          : b.text;
      const langChunks = splitLanguageChunks(preparedText, config.langCode);

      for (const chunk of langChunks) {
        if (cancelled) break;
        const voice = pickBestBrowserVoice(b.gender, chunk.lang);
        if (voice) {
          const needsPitchDrop =
            b.gender === 'male' && !isMaleVoiceName(voice.name);
          await playViaSpeechSynthesis(
            chunk.text,
            voice,
            chunk.lang.startsWith('en') ? Math.max(0.9, beatRate * 0.96) : beatRate,
            needsPitchDrop ? basePitch - 0.18 : basePitch
          );
        } else {
          await playViaGoogleAudioElement(chunk.text, beatRate, chunk.lang);
        }
      }

      if (!cancelled && b.pauseAfterMs > 0) {
        await new Promise<void>((r) => {
          activeTimer = window.setTimeout(r, b.pauseAfterMs);
        });
      }
    }
    if (!cancelled) onDone?.();
  })();

  return { stop };
}

// Encode AudioBuffer cleanly into a universally playable 16-bit PCM WAV Blob
export function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([out], { type: 'audio/wav' });
}

async function decodeAudioSafe(raw: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new AudioContext();
  try {
    return await ctx.decodeAudioData(raw.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

// Apply subtle studio vocal EQ, expressive inflection & personal-voice acoustic matching
async function applyStudioMaster(
  decoded: AudioBuffer,
  engine: string,
  config: VoiceConfig,
  extraRateForGoogle = 1.15,
  pitchDeltaHz = 0
): Promise<AudioBuffer> {
  const regionMeta =
    config.langCode === 'vi'
      ? VIETNAM_REGIONS.find((r) => r.id === config.region) || VIETNAM_REGIONS[0]
      : { warmthDb: 0, clarityDb: 0 };

  const pv = config.personalVoice;
  const warmthDb = pv ? pv.warmthDb : regionMeta.warmthDb;
  const clarityDb = pv ? pv.brightnessDb : regionMeta.clarityDb;

  // Google fallback base Vietnamese voice speaks slowly (~0.88x); boost cleanly to lively natural conversation pace!
  const googleTempoBoost = engine === 'edge-neural' ? 1.0 : 1.12;
  const pitchFactor = Math.pow(2, (pitchDeltaHz * 0.06) / 12);
  const playbackRate =
    engine === 'edge-neural'
      ? Math.max(0.92, Math.min(1.12, pitchFactor))
      : Math.max(0.95, Math.min(1.45, extraRateForGoogle * googleTempoBoost * (0.75 + 0.25 * pitchFactor)));

  const outLen = Math.max(1, Math.ceil(decoded.length / playbackRate));
  const offline = new OfflineAudioContext(
    decoded.numberOfChannels,
    outLen,
    decoded.sampleRate
  );

  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.playbackRate.value = playbackRate;

  const lowShelf = offline.createBiquadFilter();
  lowShelf.type = 'lowshelf';
  lowShelf.frequency.value = 230;
  lowShelf.gain.value =
    warmthDb + (engine !== 'edge-neural' && config.gender === 'male' ? 4.2 : 0);

  const presence = offline.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3100;
  presence.Q.value = 1.0;
  presence.gain.value = clarityDb + (pitchDeltaHz > 4 ? 1.8 : 0);

  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 2.8;

  src.connect(lowShelf);
  lowShelf.connect(presence);
  presence.connect(comp);
  comp.connect(offline.destination);

  src.start(0);
  return offline.startRendering();
}

// Synthesize expressive speech with dynamic sentence-by-sentence Microsoft Edge Neural prosody
// OR true Zero-Shot Personal Voice Cloning (VieNeu-TTS / Fish-Speech / F5-TTS / ElevenLabs)!
export async function synthesizeVoiceAudio(
  text: string,
  config: VoiceConfig,
  onProgress?: (percent: number, label: string) => void
): Promise<{
  audioBlob: Blob;
  audioUrl: string;
  engine: string;
  extension: 'wav' | 'mp3';
  durationSec: number;
}> {
  // Branch A: True Zero-Shot Personal Voice Clone via local open-source server or ElevenLabs
  if (
    config.personalVoice &&
    (config.cloneBackend === 'local-server' || config.cloneBackend === 'elevenlabs')
  ) {
    onProgress?.(
      20,
      config.cloneBackend === 'elevenlabs'
        ? 'Đang nhân bản giọng nói cá nhân qua ElevenLabs Multilingual v2...'
        : 'Đang nhân bản giọng nói cá nhân qua máy chủ VieNeu-TTS / F5-TTS cục bộ...'
    );
    const cleanText = text
      .replace(/\[(hào hứng|nhấn mạnh|trầm lắng|cười nhẹ|nghỉ)\]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const res = await fetch('/api/voice-clone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider:
          config.cloneBackend === 'elevenlabs' ? 'elevenlabs' : 'custom-local',
        endpointUrl: config.cloneServerUrl,
        apiKey: config.elevenLabsApiKey,
        text: cleanText,
        refAudioBase64: config.personalVoice.audioBase64,
        refAudioMime: config.personalVoice.mimeType,
        refTranscript: config.personalVoice.refTranscript,
        voiceName: config.personalVoice.name,
      }),
    });

    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errJson.error || `Lỗi nhân bản giọng nói (${res.status})`);
    }

    const engine = res.headers.get('X-TTS-Engine') || 'voice-clone';
    const rawBuf = await res.arrayBuffer();
    const decoded = await decodeAudioSafe(rawBuf);
    const wavBlob = encodeAudioBufferToWav(decoded);
    onProgress?.(100, 'Nhân bản giọng nói cá nhân hoàn tất!');

    return {
      audioBlob: wavBlob,
      audioUrl: URL.createObjectURL(wavBlob),
      engine,
      extension: 'wav',
      durationSec: decoded.duration,
    };
  }

  // Branch B: Expressive Multi-Beat Microsoft Edge Neural TTS (with optional Personal Acoustic Matching!)
  const styleMeta =
    READING_STYLES.find((s) => s.id === config.style) || READING_STYLES[0];
  const regionMeta =
    config.langCode === 'vi'
      ? VIETNAM_REGIONS.find((r) => r.id === config.region) || VIETNAM_REGIONS[0]
      : { rateAdj: 0, pitchHzAdj: 0, warmthDb: 0, clarityDb: 0 };

  // If personal voice is active in free Acoustic-Match mode, inherit its detected gender & F0 pitch offset!
  const effectiveGender: VoiceGender = config.personalVoice
    ? config.personalVoice.detectedGender
    : config.gender;

  const personalPitchOffsetHz = config.personalVoice
    ? Math.max(
        -22,
        Math.min(
          22,
          Math.round(
            (config.personalVoice.pitchHz -
              (effectiveGender === 'male' ? 122 : 210)) *
              0.25
          )
        )
      )
    : 0;

  const baseRate = Math.max(
    0.8,
    Math.min(1.5, config.speed + styleMeta.rateDelta + regionMeta.rateAdj)
  );
  const basePitchHz =
    config.pitchShift * 4 +
    styleMeta.pitchHzDelta +
    regionMeta.pitchHzAdj +
    personalPitchOffsetHz;

  const beats = parseExpressiveBeats(text);
  if (beats.length === 0) {
    throw new Error('Không có nội dung văn bản hợp lệ để đọc.');
  }

  // Group into concise expressive chunks (max ~12 requests for very long texts so synthesis stays snappy!)
  const mergedBeats =
    beats.length <= 12
      ? beats
      : (() => {
          const grouped: typeof beats = [];
          const perGroup = Math.ceil(beats.length / 10);
          for (let i = 0; i < beats.length; i += perGroup) {
            const slice = beats.slice(i, i + perGroup);
            grouped.push({
              ...slice[0],
              text: slice.map((b) => b.text).join(' '),
            });
          }
          return grouped;
        })();

  const renderedSegments: Array<{ buffer: AudioBuffer; pauseMs: number }> = [];
  let usedEngine = 'edge-neural';

  for (let i = 0; i < mergedBeats.length; i++) {
    const beat = mergedBeats[i];
    onProgress?.(
      10 + Math.round(((i + 0.3) / mergedBeats.length) * 78),
      `Đang tổng hợp nhịp cảm xúc ${i + 1}/${mergedBeats.length}...`
    );

    const beatRate = Math.max(0.75, Math.min(1.55, baseRate * beat.rateMultiplier));
    const beatPitchHz = basePitchHz + beat.pitchDeltaHz;

    const preparedBeatText =
      config.langCode === 'vi' && !/\[en\s*:/i.test(beat.text)
        ? autoTagForeignPhrases(beat.text)
        : beat.text;
    const subChunks = splitLanguageChunks(preparedBeatText, config.langCode);

    for (let cIdx = 0; cIdx < subChunks.length; cIdx++) {
      const sub = subChunks[cIdx];
      const isLastSub = cIdx === subChunks.length - 1;
      const useFpt = Boolean(config.fptApiKey?.trim()) && sub.lang === 'vi';

      const { arrayBuffer, engine } = useFpt
        ? await fetchFptRegionalAudio({
            text: sub.text,
            apiKey: config.fptApiKey!.trim(),
            region: config.region,
            gender: effectiveGender,
            speed: beatRate,
          })
        : await fetchRawTtsAudio({
            text: sub.text,
            langCode: sub.lang,
            gender: effectiveGender,
            rate: sub.lang.startsWith('en') ? Math.max(0.9, beatRate * 0.96) : beatRate,
            pitchHz: beatPitchHz,
          });
      usedEngine = engine;
      const decoded = await decodeAudioSafe(arrayBuffer);
      const mastered = await applyStudioMaster(
        decoded,
        engine.startsWith('fpt-ai') ? 'edge-neural' : engine,
        config,
        beatRate,
        beatPitchHz
      );
      renderedSegments.push({
        buffer: mastered,
        pauseMs: isLastSub ? beat.pauseAfterMs : 45,
      });
    }
  }

  onProgress?.(92, 'Đang ghép nhịp ngắt nghỉ & cân bằng phòng thu...');
  const sampleRate = renderedSegments[0]?.buffer.sampleRate || 24000;
  const totalFrames = renderedSegments.reduce(
    (sum, seg) =>
      sum + seg.buffer.length + Math.floor((seg.pauseMs / 1000) * sampleRate),
    0
  );

  const mixer = new OfflineAudioContext(1, Math.max(1, totalFrames), sampleRate);
  let cursorSec = 0;
  for (const seg of renderedSegments) {
    const src = mixer.createBufferSource();
    src.buffer = seg.buffer;
    src.connect(mixer.destination);
    src.start(cursorSec);
    cursorSec += seg.buffer.duration + seg.pauseMs / 1000;
  }

  const finalBuf = await mixer.startRendering();
  const wavBlob = encodeAudioBufferToWav(finalBuf);
  onProgress?.(100, 'Hoàn tất tạo giọng đọc truyền cảm!');

  return {
    audioBlob: wavBlob,
    audioUrl: URL.createObjectURL(wavBlob),
    engine: config.personalVoice
      ? `${usedEngine}+personal-match`
      : usedEngine,
    extension: 'wav',
    durationSec: finalBuf.duration,
  };
}

// Generate an engaging 2-Host Podcast Dialogue Script (Works 100% offline/free OR via Gemini AI!)
export async function generatePodcastScript(params: {
  title: string;
  sourceText: string;
  doc?: BookDocument | null;
  langCode: string;
  podcastTone: 'deep-dive' | 'quick-summary' | 'casual-chat';
  geminiApiKey?: string;
}): Promise<PodcastTurn[]> {
  const { title, sourceText, doc, langCode, podcastTone, geminiApiKey } = params;
  const isVietnamese = langCode === 'vi';

  if (geminiApiKey?.trim()) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiApiKey.trim()
    )}`;
    const toneDesc =
      podcastTone === 'quick-summary'
        ? 'ngắn gọn súc tích (6 lượt thoại)'
        : podcastTone === 'casual-chat'
          ? 'thân mật, trò chuyện vui vẻ đời thường có cười đùa nhẹ (8 lượt thoại)'
          : 'phân tích chuyên sâu, cuốn hút như NotebookLM Audio Overview (8-10 lượt thoại)';

    const prompt = `Bạn là biên kịch Podcast chuyên nghiệp. Hãy chuyển nội dung tài liệu "${title}" dưới đây thành kịch bản đối thoại Podcast tự nhiên giữa 2 MC:
- hostA: ${isVietnamese ? 'Minh Anh (Nữ, dẫn dắt sôi nổi, tự nhiên)' : 'Emma (Female host)'}
- hostB: ${isVietnamese ? 'Hoàng Nam (Nam, chuyên gia phân tích sâu, dí dỏm)' : 'Andrew (Male co-host)'}

Phong cách: ${toneDesc}. Ngôn ngữ kịch bản: ${isVietnamese ? 'Tiếng Việt văn nói tự nhiên, ngắt câu ngắn, có cảm xúc, có thể mở đầu câu bằng [hào hứng], [nhấn mạnh], [cười nhẹ], [trầm lắng]' : 'Natural spoken ' + langCode}.
Chỉ trả về JSON hợp lệ dạng mảng: [{"speaker":"hostA","text":"..."},{"speaker":"hostB","text":"..."}].

Nội dung tài liệu:
${sourceText.slice(0, 18000)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7 },
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const cleaned = raw.replace(/^```json\s*|\s*```$/g, '').trim();
      const parsed = JSON.parse(cleaned) as Array<{ speaker: string; text: string }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item, idx) => {
          const isA = item.speaker !== 'hostB';
          return {
            id: `turn_${idx}_${Date.now()}`,
            speaker: isA ? 'hostA' : 'hostB',
            speakerName: isA
              ? isVietnamese
                ? 'Minh Anh (Nữ)'
                : 'Emma (Host)'
              : isVietnamese
                ? 'Hoàng Nam (Nam)'
                : 'Andrew (Co-host)',
            gender: isA ? 'female' : 'male',
            text: item.text.trim(),
          };
        });
      }
    }
  }

  // Built-in Smart Offline Expressive Podcast Script Generator
  const summary = doc
    ? analyzeAndSummarize(doc.pages, podcastTone === 'quick-summary' ? 'short' : 'medium')
    : analyzeAndSummarize(
        [
          {
            id: 'tmp',
            pageNumber: 1,
            imageUrl: '',
            width: 800,
            height: 1000,
            text: sourceText,
            rotation: 0,
          },
        ],
        'medium'
      );

  const points = summary.keyPoints.slice(0, 4);
  const topKeywords = summary.keywords
    .slice(0, 4)
    .map((k) => k.word)
    .join(', ');

  if (!isVietnamese) {
    return [
      {
        id: 't1',
        speaker: 'hostA',
        speakerName: 'Emma (Female)',
        gender: 'female',
        text: `[hào hứng] Welcome back to FlipBook Audio Studio! Today we're unpacking "${title}"!`,
      },
      {
        id: 't2',
        speaker: 'hostB',
        speakerName: 'Andrew (Male)',
        gender: 'male',
        text: `[nhấn mạnh] Great to be here, Emma. Here is the core takeaway right up front: ${summary.executiveSummary}`,
      },
      ...points.map((pt, i) => ({
        id: `tp_${i}`,
        speaker: (i % 2 === 0 ? 'hostA' : 'hostB') as 'hostA' | 'hostB',
        speakerName: i % 2 === 0 ? 'Emma (Female)' : 'Andrew (Male)',
        gender: (i % 2 === 0 ? 'female' : 'male') as VoiceGender,
        text:
          i % 2 === 0
            ? `[cười nhẹ] One detail on page ${pt.pageNumber} really caught my eye: ${pt.text}`
            : `[nhấn mạnh] Spot on! And look how clearly it connects here: ${pt.text}`,
      })),
      {
        id: 'tend',
        speaker: 'hostA',
        speakerName: 'Emma (Female)',
        gender: 'female',
        text: `[hào hứng] That wraps up our quick dive into "${title}". Thanks for tuning in!`,
      },
    ];
  }

  const turns: PodcastTurn[] = [
    {
      id: 't1',
      speaker: 'hostA',
      speakerName: 'Minh Anh (Nữ)',
      gender: 'female',
      text: `[hào hứng] Chào mừng mọi người quay lại với Podcast của FlipBook Studio Pro! Hôm nay Minh Anh và Hoàng Nam sẽ cùng mổ xẻ nhanh tài liệu cực thú vị mang tên "${title}" nhé!`,
    },
    {
      id: 't2',
      speaker: 'hostB',
      speakerName: 'Hoàng Nam (Nam)',
      gender: 'male',
      text: `[cười nhẹ] Chào Minh Anh và quý thính giả! Tài liệu này gồm ${summary.stats.pageCount} trang, nhưng tụi mình đã lọc gọn lại rồi. Nói ngắn gọn bức tranh tổng quan thì: ${summary.executiveSummary}`,
    },
  ];

  points.forEach((pt, idx) => {
    const isFemale = idx % 2 === 0;
    const leadIn = isFemale
      ? idx === 0
        ? `[hào hứng] Điểm đầu tiên khiến Minh Anh phải ồ lên ngay ở trang ${pt.pageNumber} chính là: `
        : `[cười nhẹ] À mà chưa hết đâu nhé, ở trang ${pt.pageNumber} còn một ý rất đắt giá: `
      : `[nhấn mạnh] Chuẩn luôn Minh Anh ạ! Mình bổ sung thêm góc nhìn này cực quan trọng: `;

    turns.push({
      id: `pt_${idx}`,
      speaker: isFemale ? 'hostA' : 'hostB',
      speakerName: isFemale ? 'Minh Anh (Nữ)' : 'Hoàng Nam (Nam)',
      gender: isFemale ? 'female' : 'male',
      text: `${leadIn}${pt.text}`,
    });
  });

  if (topKeywords) {
    turns.push({
      id: 'tkw',
      speaker: 'hostB',
      speakerName: 'Hoàng Nam (Nam)',
      gender: 'male',
      text: `[nhấn mạnh] Nếu chỉ cần nhớ vài từ khóa cốt lõi sau tập này, hãy ghi chú ngay: ${topKeywords}.`,
    });
  }

  turns.push({
    id: 'tend',
    speaker: 'hostA',
    speakerName: 'Minh Anh (Nữ)',
    gender: 'female',
    text: `[hào hứng] Quá gọn gàng và dễ nhớ phải không nào! Cảm ơn Hoàng Nam và cảm ơn các bạn đã lắng nghe, hẹn gặp lại ở số Podcast tiếp theo nhé!`,
  });

  return turns;
}

// Synthesize & stitch a complete expressive multi-speaker Podcast into ONE studio .WAV file!
export async function synthesizePodcastAudio(
  turns: PodcastTurn[],
  baseConfig: VoiceConfig,
  onProgress?: (percent: number, label: string) => void
): Promise<{
  audioBlob: Blob;
  audioUrl: string;
  durationSec: number;
  engine: string;
}> {
  const renderedBuffers: AudioBuffer[] = [];
  let usedEngine = 'edge-neural';

  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    onProgress?.(
      Math.round(((i + 0.3) / turns.length) * 85),
      `Đang thu âm lượt thoại ${i + 1}/${turns.length} (${turn.speakerName})...`
    );

    const beats = parseExpressiveBeats(turn.text);
    const primaryBeat = beats[0] || {
      text: turn.text,
      rateMultiplier: 1.04,
      pitchDeltaHz: 0,
    };
    const spokenText = beats.map((b) => b.text).join(' ');

    const turnRate = Math.max(
      0.85,
      Math.min(
        1.45,
        baseConfig.speed * primaryBeat.rateMultiplier +
          (turn.speaker === 'hostA' ? 0.04 : 0)
      )
    );
    const turnPitchHz =
      baseConfig.pitchShift * 4 +
      primaryBeat.pitchDeltaHz +
      (turn.speaker === 'hostA' ? 4 : -4);

    const { arrayBuffer, engine } = await fetchRawTtsAudio({
      text: spokenText,
      langCode: baseConfig.langCode,
      gender: turn.gender,
      rate: turnRate,
      pitchHz: turnPitchHz,
    });
    usedEngine = engine;
    const decoded = await decodeAudioSafe(arrayBuffer);
    const mastered = await applyStudioMaster(
      decoded,
      engine,
      baseConfig,
      turnRate,
      turnPitchHz
    );
    renderedBuffers.push(mastered);
  }

  onProgress?.(90, 'Đang hòa âm & ghép nối tập Podcast 2 MC...');
  const sampleRate = renderedBuffers[0]?.sampleRate || 24000;
  const gapFrames = Math.floor(sampleRate * 0.24);
  const introFrames = Math.floor(sampleRate * 0.52);
  const totalFrames =
    introFrames +
    renderedBuffers.reduce((sum, b) => sum + b.length + gapFrames, 0);

  const mixer = new OfflineAudioContext(2, Math.max(1, totalFrames), sampleRate);

  // Pleasant studio intro chime
  const osc1 = mixer.createOscillator();
  const osc2 = mixer.createOscillator();
  const chimeGain = mixer.createGain();
  osc1.type = 'sine';
  osc2.type = 'triangle';
  osc1.frequency.setValueAtTime(523.25, 0);
  osc1.frequency.setValueAtTime(659.25, 0.15);
  osc2.frequency.setValueAtTime(783.99, 0.15);
  chimeGain.gain.setValueAtTime(0.001, 0);
  chimeGain.gain.linearRampToValueAtTime(0.075, 0.05);
  chimeGain.gain.exponentialRampToValueAtTime(0.0005, 0.5);
  osc1.connect(chimeGain);
  osc2.connect(chimeGain);
  chimeGain.connect(mixer.destination);
  osc1.start(0);
  osc2.start(0.13);
  osc1.stop(0.51);
  osc2.stop(0.51);

  let cursorSec = introFrames / sampleRate;
  for (let i = 0; i < renderedBuffers.length; i++) {
    const buf = renderedBuffers[i];
    const src = mixer.createBufferSource();
    src.buffer = buf;
    const panner = mixer.createStereoPanner();
    panner.pan.value = turns[i].speaker === 'hostA' ? -0.15 : 0.15;
    src.connect(panner);
    panner.connect(mixer.destination);
    src.start(cursorSec);
    cursorSec += buf.duration + gapFrames / sampleRate;
  }

  const finalBuffer = await mixer.startRendering();
  const wavBlob = encodeAudioBufferToWav(finalBuffer);
  onProgress?.(100, 'Tập Podcast 2 MC đã sẵn sàng!');

  return {
    audioBlob: wavBlob,
    audioUrl: URL.createObjectURL(wavBlob),
    durationSec: finalBuffer.duration,
    engine: usedEngine,
  };
}
