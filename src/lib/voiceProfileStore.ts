export interface PersonalVoiceProfile {
  id: string;
  name: string;
  mimeType: string;
  audioBase64: string;
  durationSec: number;
  refTranscript: string;
  // Acoustic fingerprint measured directly from the user's voice recording!
  detectedGender: 'female' | 'male';
  pitchHz: number;        // Estimated fundamental frequency F0 (Hz)
  warmthDb: number;       // Spectral warmth profile
  brightnessDb: number;   // Spectral presence profile
  createdAt: number;
}

const DB_NAME = 'flipbook_personal_voices_db';
const DB_VERSION = 1;
const STORE_VOICES = 'voices';

function openVoiceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_VOICES)) {
        db.createObjectStore(STORE_VOICES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Autocorrelation-based F0 pitch estimator + spectral warmth/brightness fingerprint right in browser!
export async function analyzePersonalVoiceAudio(blob: Blob): Promise<{
  durationSec: number;
  detectedGender: 'female' | 'male';
  pitchHz: number;
  warmthDb: number;
  brightnessDb: number;
  audioBase64: string;
}> {
  const arrBuf = await blob.arrayBuffer();
  const base64 = arrayBufferToBase64(arrBuf);

  const audioCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrBuf.slice(0));
  } finally {
    await audioCtx.close().catch(() => {});
  }

  const channel = decoded.getChannelData(0);
  const sr = decoded.sampleRate;
  const frameSize = 2048;
  const hop = 1024;
  const minLag = Math.floor(sr / 340); // 340 Hz max human fundamental
  const maxLag = Math.floor(sr / 75);  // 75 Hz min human fundamental

  const pitches: number[] = [];
  let lowEnergy = 0;
  let highEnergy = 0;

  const maxFrames = Math.min(45, Math.floor((channel.length - frameSize) / hop));
  for (let f = 0; f < maxFrames; f++) {
    const start = f * hop;
    // Skip silent frames
    let rms = 0;
    for (let i = 0; i < frameSize; i++) {
      const s = channel[start + i];
      rms += s * s;
    }
    rms = Math.sqrt(rms / frameSize);
    if (rms < 0.015) continue;

    // Zero-crossing proxy for brightness vs warmth
    let zc = 0;
    for (let i = 1; i < frameSize; i++) {
      if ((channel[start + i] >= 0) !== (channel[start + i - 1] >= 0)) zc++;
    }
    const zcr = zc / frameSize;
    if (zcr > 0.08) highEnergy++;
    else lowEnergy++;

    // Autocorrelation peak for fundamental pitch F0
    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag && lag < frameSize / 2; lag++) {
      let corr = 0;
      for (let i = 0; i < frameSize / 2; i += 2) {
        corr += channel[start + i] * channel[start + i + lag];
      }
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
    if (bestLag > 0) {
      const freq = sr / bestLag;
      if (freq >= 80 && freq <= 330) {
        pitches.push(freq);
      }
    }
  }

  pitches.sort((a, b) => a - b);
  const medianPitch =
    pitches.length > 0 ? pitches[Math.floor(pitches.length / 2)] : 185;
  const detectedGender: 'female' | 'male' = medianPitch < 162 ? 'male' : 'female';
  const totalActive = Math.max(1, lowEnergy + highEnergy);
  const brightRatio = highEnergy / totalActive;

  return {
    durationSec: decoded.duration,
    detectedGender,
    pitchHz: Math.round(medianPitch),
    warmthDb: Math.round((1 - brightRatio) * 4 * 10) / 10,
    brightnessDb: Math.round(brightRatio * 3.5 * 10) / 10,
    audioBase64: base64,
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function savePersonalVoice(
  profile: PersonalVoiceProfile
): Promise<void> {
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VOICES, 'readwrite');
    tx.objectStore(STORE_VOICES).put(profile);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listPersonalVoices(): Promise<PersonalVoiceProfile[]> {
  try {
    const db = await openVoiceDb();
    const list = await new Promise<PersonalVoiceProfile[]>((resolve, reject) => {
      const tx = db.transaction(STORE_VOICES, 'readonly');
      const req = tx.objectStore(STORE_VOICES).getAll();
      req.onsuccess = () => resolve((req.result as PersonalVoiceProfile[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function deletePersonalVoice(id: string): Promise<void> {
  const db = await openVoiceDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_VOICES, 'readwrite');
    tx.objectStore(STORE_VOICES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
