import type { BookPage, SummaryResult } from '../types';

// Vietnamese + English stopwords for accurate keyword & sentence scoring
const STOPWORDS = new Set([
  // Vietnamese
  'và', 'của', 'là', 'các', 'có', 'được', 'trong', 'cho', 'với', 'một', 'những',
  'để', 'từ', 'này', 'đó', 'khi', 'như', 'về', 'tại', 'trên', 'theo', 'đã', 'sẽ',
  'đang', 'không', 'nhưng', 'hoặc', 'hay', 'cũng', 'rất', 'nhiều', 'hơn', 'nhất',
  'nên', 'vì', 'bởi', 'do', 'nếu', 'thì', 'mà', 'bị', 'qua', 'lại', 'ra', 'vào',
  'lên', 'xuống', 'còn', 'chỉ', 'đến', 'tới', 'bằng', 'sau', 'trước', 'giữa', 'nơi',
  'người', 'việc', 'cách', 'khiến', 'giúp', 'làm', 'tạo', 'dùng', 'sử', 'dụng',
  'mọi', 'mỗi', 'các', 'chúng', 'ta', 'tôi', 'bạn', 'họ', 'nó', 'ấy', 'kia', 'đây',
  'thể', 'phải', 'cần', 'muốn', 'biết', 'thấy', 'nói', 'rằng', 'nhằm', 'cùng', 'nhau',
  'trong', 'ngoài', 'dưới', 'cạnh', 'gần', 'xa', 'luôn', 'vẫn', 'tuy', 'dù', 'nhiên',
  'tuy nhiên', 'ngoài ra', 'bên cạnh', 'chính', 'khác', 'thêm', 'nữa', 'quá', 'lắm',
  'trang', 'phần', 'mục', 'chương', 'hình', 'bảng',
  // English
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were', 'been',
  'have', 'has', 'had', 'not', 'but', 'what', 'all', 'can', 'her', 'his', 'one',
  'our', 'out', 'you', 'your', 'they', 'their', 'there', 'which', 'when', 'where',
  'who', 'will', 'would', 'could', 'should', 'about', 'into', 'than', 'then', 'them',
  'these', 'those', 'some', 'such', 'only', 'also', 'more', 'most', 'very', 'just',
  'over', 'after', 'before', 'between', 'through', 'during', 'under', 'above', 'each',
  'other', 'being', 'both', 'here', 'does', 'did', 'doing', 'how', 'why', 'any',
  'page', 'section', 'chapter', 'figure', 'table',
]);

function normalizeText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function tokenizeWords(text: string): string[] {
  const matches = text
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return matches ? matches.filter((w) => w.length >= 2 && !/^\d+$/.test(w)) : [];
}

function splitSentences(text: string): string[] {
  const cleaned = text
    .replace(/([.!?…])\s*\n+/g, '$1 ')
    .replace(/\n+/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  const raw = cleaned.split(/(?<=[.!?…])\s+/);
  return raw
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.split(/\s+/).length >= 5);
}

export function analyzeAndSummarize(
  pages: BookPage[],
  lengthMode: 'short' | 'medium' | 'detailed' = 'medium'
): SummaryResult {
  const allText = pages.map((p) => normalizeText(p.text)).join('\n\n');
  const allWords = tokenizeWords(allText);
  const wordCount = allWords.length;
  const charCount = allText.length;

  // Word frequency map (excluding stopwords)
  const freq = new Map<string, number>();
  for (const word of allWords) {
    if (!STOPWORDS.has(word) && word.length >= 3) {
      freq.set(word, (freq.get(word) || 0) + 1);
    }
  }

  const maxFreq = Math.max(1, ...freq.values());
  const keywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([word, count]) => ({ word, count }));

  // Detect candidate headings per page
  const headings: Array<{ title: string; pageNumber: number }> = [];
  for (const page of pages) {
    const lines = page.text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length >= 4 && l.length <= 95);
    for (const line of lines.slice(0, 6)) {
      const isHeadingPattern =
        /^(chương|phần|mục|bài|chapter|section|part|\d+\.\s|[IVX]+\.\s)/i.test(line) ||
        (line === line.toUpperCase() && /[\p{L}]/u.test(line) && line.length >= 6);
      if (isHeadingPattern && !headings.some((h) => h.title === line)) {
        headings.push({ title: line, pageNumber: page.pageNumber });
      }
    }
  }

  // Extract sentences with page metadata and score them using TF-IDF + position + cue phrases
  interface ScoredSentence {
    text: string;
    pageNumber: number;
    globalIndex: number;
    score: number;
  }

  const scoredSentences: ScoredSentence[] = [];
  let globalIndex = 0;

  const cueRegex =
    /(kết luận|tóm lại|quan trọng|mục tiêu|giải pháp|ưu điểm|chính là|đặc biệt|cốt lõi|tổng quan|nhấn mạnh|đề xuất|conclusion|summary|important|key|objective|solution|highlight|result|therefore|however)/i;

  for (const page of pages) {
    const sentences = splitSentences(page.text);
    sentences.forEach((sentence, idx) => {
      const words = tokenizeWords(sentence);
      if (words.length < 5) return;

      let tfScore = 0;
      const uniqueMeaningful = new Set<string>();
      for (const w of words) {
        if (!STOPWORDS.has(w)) {
          tfScore += (freq.get(w) || 0) / maxFreq;
          uniqueMeaningful.add(w);
        }
      }

      // Normalize by sentence length so moderately dense sentences win over runaway run-ons
      let score = tfScore / Math.pow(words.length, 0.55);

      // Position boost for lead sentences on a page or early pages
      if (idx === 0) score *= 1.28;
      else if (idx === 1) score *= 1.12;
      if (page.pageNumber === 1 || page.pageNumber === pages.length) {
        score *= 1.1;
      }

      // Cue-phrase boost
      if (cueRegex.test(sentence)) {
        score *= 1.25;
      }

      // Penalize very short or overly long noisy sentences
      if (sentence.length > 320) score *= 0.8;
      if (uniqueMeaningful.size < 3) score *= 0.5;

      scoredSentences.push({
        text: sentence,
        pageNumber: page.pageNumber,
        globalIndex: globalIndex++,
        score,
      });
    });
  }

  // Pick top distinct sentences (MMR-like diversity filter to avoid duplicate points)
  const targetBullets =
    lengthMode === 'short' ? 4 : lengthMode === 'medium' ? 7 : 12;
  const sorted = [...scoredSentences].sort((a, b) => b.score - a.score);
  const selected: ScoredSentence[] = [];

  for (const cand of sorted) {
    if (selected.length >= targetBullets) break;
    const candWords = new Set(tokenizeWords(cand.text));
    const isTooSimilar = selected.some((existing) => {
      const exWords = new Set(tokenizeWords(existing.text));
      let overlap = 0;
      candWords.forEach((w) => {
        if (exWords.has(w)) overlap++;
      });
      const jaccard = overlap / Math.max(1, candWords.size + exWords.size - overlap);
      return jaccard > 0.48;
    });
    if (!isTooSimilar) {
      selected.push(cand);
    }
  }

  // Sort chosen points in natural document reading order
  const orderedPoints = [...selected].sort((a, b) => a.globalIndex - b.globalIndex);

  const execCount = lengthMode === 'short' ? 2 : lengthMode === 'medium' ? 3 : 5;
  const executiveSummary =
    orderedPoints.length > 0
      ? orderedPoints
          .slice(0, execCount)
          .map((s) => s.text)
          .join(' ')
      : pages.some((p) => p.text.trim().length > 0)
        ? allText.slice(0, 420)
        : 'Tài liệu này chủ yếu chứa hình ảnh (scan/ảnh chụp) nên không có lớp văn bản trích xuất trực tiếp. Bạn có thể chuyển đổi định dạng, chỉnh sửa trang hoặc nhập API Key Gemini để phân tích sâu hơn.';

  return {
    executiveSummary,
    keyPoints: orderedPoints.map((p) => ({
      text: p.text,
      pageNumber: p.pageNumber,
      score: Math.round(p.score * 100) / 100,
    })),
    keywords,
    headings: headings.slice(0, 15),
    stats: {
      pageCount: pages.length,
      wordCount,
      charCount,
      sentenceCount: scoredSentences.length,
      readingMinutes: Math.max(1, Math.ceil(wordCount / 210)),
    },
  };
}

// Optional Gemini API call (runs directly from browser using user's own API key)
export async function callGeminiDocumentAI(params: {
  apiKey: string;
  documentText: string;
  prompt: string;
}): Promise<string> {
  const { apiKey, documentText, prompt } = params;
  const trimmedText = documentText.slice(0, 45000);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Bạn là trợ lý phân tích tài liệu chuyên nghiệp. Dưới đây là nội dung tài liệu:\n\n---\n${trimmedText}\n---\n\nYêu cầu của người dùng: ${prompt}\n\nHãy trả lời rõ ràng, có cấu trúc bằng tiếng Việt (hoặc theo ngôn ngữ người dùng yêu cầu).`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.35,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API lỗi (${response.status}): ${errText.slice(0, 180)}`);
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const reply = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!reply) {
    throw new Error('Không nhận được phản hồi hợp lệ từ Gemini API.');
  }
  return reply;
}
