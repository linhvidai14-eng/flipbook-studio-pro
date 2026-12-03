import { createWorker } from 'tesseract.js';
import type { PageTextBlock } from '../types';
import { drawFittedTextInBox, sampleBoxColors } from './canvasEffects';
import { loadImageElement, uid } from './pdfEngine';

export type TranslationEngineId = 'google-free' | 'mymemory-free' | 'gemini';

export interface LanguageOption {
  code: string;
  ocrCode: string;
  label: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: 'auto', ocrCode: 'eng', label: 'Tự động phát hiện' },
  { code: 'vi', ocrCode: 'vie', label: 'Tiếng Việt' },
  { code: 'en', ocrCode: 'eng', label: 'Tiếng Anh (English)' },
  { code: 'zh-CN', ocrCode: 'chi_sim', label: 'Tiếng Trung (Giản thể)' },
  { code: 'zh-TW', ocrCode: 'chi_tra', label: 'Tiếng Trung (Phồn thể)' },
  { code: 'ja', ocrCode: 'jpn', label: 'Tiếng Nhật (日本語)' },
  { code: 'ko', ocrCode: 'kor', label: 'Tiếng Hàn (한국어)' },
  { code: 'fr', ocrCode: 'fra', label: 'Tiếng Pháp (Français)' },
  { code: 'de', ocrCode: 'deu', label: 'Tiếng Đức (Deutsch)' },
  { code: 'es', ocrCode: 'spa', label: 'Tiếng Tây Ban Nha' },
  { code: 'ru', ocrCode: 'rus', label: 'Tiếng Nga (Русский)' },
  { code: 'th', ocrCode: 'tha', label: 'Tiếng Thái (ไทย)' },
];

export interface TranslatedBlockItem {
  id: string;
  originalText: string;
  translatedText: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  bgHex?: string;
  fgHex?: string;
}

// OCR any image or scanned PDF page into exact normalized text line bounding boxes using naptha/tesseract.js
export async function detectTextBlocksWithOcr(
  imageUrl: string,
  ocrLang = 'eng',
  onProgress?: (percent: number, label: string) => void
): Promise<PageTextBlock[]> {
  onProgress?.(10, `Đang tải mô hình OCR (${ocrLang}) bằng Tesseract.js...`);
  const img = await loadImageElement(imageUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const worker = await createWorker(ocrLang, 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(
          20 + Math.round(m.progress * 70),
          `Đang nhận diện vị trí chữ trên ảnh (${Math.round(m.progress * 100)}%)...`
        );
      }
    },
  });

  try {
    const result = await worker.recognize(imageUrl, {}, { blocks: true });
    const rawLines: Array<{
      text: string;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    }> = [];

    const blocks = result.data.blocks || [];
    for (const block of blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const txt = (line.text || '').replace(/\s+/g, ' ').trim();
          if (txt.length < 2) continue;
          const bb = line.bbox;
          if (!bb || bb.x1 <= bb.x0 || bb.y1 <= bb.y0) continue;
          rawLines.push({
            text: txt,
            x0: bb.x0,
            y0: bb.y0,
            x1: bb.x1,
            y1: bb.y1,
          });
        }
      }
    }

    // Merge consecutive lines belonging to the same paragraph block so translations read naturally!
    const merged: typeof rawLines = [];
    for (const ln of rawLines) {
      const prev = merged[merged.length - 1];
      if (prev) {
        const lineH = Math.max(12, ln.y1 - ln.y0);
        const verticalGap = ln.y0 - prev.y1;
        const leftAligned = Math.abs(ln.x0 - prev.x0) < Math.max(45, w * 0.08);
        const notNewBullet = !/^(\d+[.)]|[-•*])\s/.test(ln.text);
        if (verticalGap >= -lineH * 0.2 && verticalGap <= lineH * 0.85 && leftAligned && notNewBullet) {
          prev.text = `${prev.text} ${ln.text}`.trim();
          prev.x0 = Math.min(prev.x0, ln.x0);
          prev.y0 = Math.min(prev.y0, ln.y0);
          prev.x1 = Math.max(prev.x1, ln.x1);
          prev.y1 = Math.max(prev.y1, ln.y1);
          continue;
        }
      }
      merged.push({ ...ln });
    }

    onProgress?.(95, `Đã phát hiện ${merged.length} vùng văn bản.`);

    return merged.map((b) => {
      const bw = b.x1 - b.x0;
      const bh = b.y1 - b.y0;
      return {
        id: uid('ocr'),
        text: b.text,
        x: b.x0 / w,
        y: b.y0 / h,
        w: Math.max(0.03, bw / w),
        h: Math.max(0.016, bh / h),
        fontSize: Math.max(12, Math.min(48, Math.round((bh / h) * 780))),
      };
    });
  } finally {
    await worker.terminate();
  }
}

// Heuristic language detector for fallback APIs that don't support 'auto'
function detectFallbackSourceLang(text: string, targetLang: string): string {
  // Vietnamese diacritics check
  if (/[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(text)) {
    return 'vi';
  }
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  return targetLang.startsWith('en') ? 'vi' : 'en';
}

// Free Google Translate Web API (uses Vite local proxy first => ZERO CORS errors, falls back to direct URL)
async function translateOneGoogleFree(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string> {
  const sl = sourceLang || 'auto';
  const query = `translate_a/single?client=gtx&sl=${encodeURIComponent(
    sl
  )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;

  const endpoints = [
    `/api/gtranslate/${query}`,
    `https://translate.googleapis.com/${query}`,
  ];

  let lastErr: unknown;
  for (const url of endpoints) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('json') && !contentType.includes('javascript')) continue;
      const data = (await res.json()) as unknown[];
      const segments = data[0];
      if (!Array.isArray(segments)) return text;
      const joined = segments
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
        .trim();
      if (joined) return joined;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Google Translate không phản hồi');
}

// Free MyMemory Translation API fallback (CORS-enabled, zero API key needed!)
async function translateOneMyMemory(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string> {
  const tl = targetLang.split('-')[0];
  let sl =
    sourceLang === 'auto'
      ? detectFallbackSourceLang(text, tl)
      : sourceLang.split('-')[0];
  if (sl === tl) sl = tl === 'en' ? 'vi' : 'en';

  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    text.slice(0, 490)
  )}&langpair=${encodeURIComponent(`${sl}|${tl}`)}`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = (await res.json()) as {
    responseData?: { translatedText?: string };
    responseStatus?: number;
  };
  const out = data.responseData?.translatedText?.trim();
  if (!out || /PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(out)) {
    return text;
  }
  return out;
}

// Optional Gemini API batch translation
async function translateBatchGemini(
  texts: string[],
  targetLangLabel: string,
  apiKey: string
): Promise<string[]> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    apiKey.trim()
  )}`;
  const prompt = `Translate each item in the JSON string array below into natural ${targetLangLabel}. Return ONLY a valid JSON array of translated strings with the EXACT same length and order, no markdown fences:\n${JSON.stringify(
    texts
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini API lỗi (${res.status})`);
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = raw.replace(/^```json\s*|\s*```$/g, '').trim();
  const parsed = JSON.parse(cleaned) as string[];
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Phản hồi JSON từ Gemini không khớp số lượng dòng.');
  }
  return parsed;
}

// Translate an array of PageTextBlocks using the chosen engine (with automatic free fallback!)
export async function translateTextBlocks(params: {
  blocks: PageTextBlock[];
  sourceLang: string;
  targetLang: string;
  engine: TranslationEngineId;
  geminiApiKey?: string;
  onProgress?: (percent: number, label: string) => void;
}): Promise<TranslatedBlockItem[]> {
  const { blocks, sourceLang, targetLang, engine, geminiApiKey, onProgress } = params;
  if (blocks.length === 0) return [];

  const targetLabel =
    LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang;

  if (engine === 'gemini' && geminiApiKey?.trim()) {
    onProgress?.(40, `Đang dịch ${blocks.length} đoạn bằng Gemini AI...`);
    const translated = await translateBatchGemini(
      blocks.map((b) => b.text),
      targetLabel,
      geminiApiKey
    );
    return blocks.map((b, i) => ({
      id: b.id,
      originalText: b.text,
      translatedText: translated[i] || b.text,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      fontSize: b.fontSize,
    }));
  }

  const results: TranslatedBlockItem[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    onProgress?.(
      15 + Math.round(((i + 0.5) / blocks.length) * 75),
      `Đang dịch đoạn ${i + 1} / ${blocks.length}...`
    );

    let translatedText = b.text;
    try {
      if (engine === 'mymemory-free') {
        translatedText = await translateOneMyMemory(b.text, sourceLang, targetLang);
      } else {
        translatedText = await translateOneGoogleFree(b.text, sourceLang, targetLang);
      }
    } catch {
      // Automatic cross-fallback between free APIs
      try {
        translatedText =
          engine === 'mymemory-free'
            ? await translateOneGoogleFree(b.text, sourceLang, targetLang)
            : await translateOneMyMemory(b.text, sourceLang, targetLang);
      } catch {
        translatedText = b.text;
      }
    }

    results.push({
      id: b.id,
      originalText: b.text,
      translatedText,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      fontSize: b.fontSize,
    });
  }

  return results;
}

// Render Google-Translate-Image-style overlay:
// Replaces original text at EXACT coordinates, auto-matching background color & text ink color!
export async function renderTranslatedImageOverlay(
  imageUrl: string,
  blocks: TranslatedBlockItem[],
  options?: {
    boxPaddingPx?: number;
    fontScale?: number;
  }
): Promise<{ dataUrl: string; coloredBlocks: TranslatedBlockItem[] }> {
  const img = await loadImageElement(imageUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const pad = options?.boxPaddingPx ?? 4;
  const fontScale = options?.fontScale ?? 1;

  const coloredBlocks: TranslatedBlockItem[] = blocks.map((b) => {
    const px = b.x * w;
    const py = b.y * h;
    const pw = b.w * w;
    const ph = b.h * h;
    const sampled = sampleBoxColors(imgData, px, py, pw, ph);
    return {
      ...b,
      bgHex: b.bgHex || sampled.bgHex,
      fgHex: b.fgHex || sampled.fgHex,
    };
  });

  // Pass 1: Cover original text cleanly with exact sampled background color
  for (const b of coloredBlocks) {
    const px = Math.max(0, b.x * w - pad);
    const py = Math.max(0, b.y * h - pad);
    const pw = Math.min(w - px, b.w * w + pad * 2);
    const ph = Math.min(h - py, b.h * h + pad * 2);

    ctx.save();
    ctx.fillStyle = b.bgHex || '#ffffff';
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 4);
    ctx.fill();
    ctx.restore();
  }

  // Pass 2: Draw translated Vietnamese/target text precisely inside the original bounding boxes
  for (const b of coloredBlocks) {
    const px = b.x * w;
    const py = b.y * h;
    const pw = Math.max(24, b.w * w);
    const ph = Math.max(16, b.h * h);

    const estFontPx = Math.max(
      11,
      Math.min(48, ((b.fontSize || 18) / 1000) * h * fontScale)
    );

    drawFittedTextInBox(
      ctx,
      b.translatedText,
      { x: px, y: py, w: pw, h: ph },
      {
        color: b.fgHex || '#1e293b',
        preferredFontSizePx: estFontPx,
        bold: estFontPx >= 24,
        opacity: 1,
      }
    );
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    coloredBlocks,
  };
}
