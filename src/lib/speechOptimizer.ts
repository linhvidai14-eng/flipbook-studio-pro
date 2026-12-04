export type ExpressionPreset =
  | 'conversational' // Trò chuyện tự nhiên, nhấn nhả & cười nhẹ
  | 'storytelling'   // Kể chuyện truyền cảm, ngắt nghỉ sâu lắng
  | 'review'         // Review / Thuyết trình sôi nổi, cuốn hút
  | 'news';          // Biên tập viên chuyên nghiệp, dứt khoát

export interface SpeechBeat {
  text: string;
  emotion: 'normal' | 'excited' | 'emphasis' | 'soft' | 'question' | 'chuckle';
  rateMultiplier: number; // e.g., 0.92 .. 1.14
  pitchDeltaHz: number;   // e.g., -10 .. +16
  pauseAfterMs: number;   // natural breath pause after beat
  addChuckleCue?: boolean;
}

export const EXPRESSION_PRESETS: Array<{
  id: ExpressionPreset;
  label: string;
  desc: string;
}> = [
  {
    id: 'conversational',
    label: 'Trò chuyện tự nhiên & dí dỏm',
    desc: 'Ngắt nghỉ như nói chuyện thật, có nhấn nhả, câu gợi mở và [cười nhẹ]',
  },
  {
    id: 'storytelling',
    label: 'Kể chuyện truyền cảm',
    desc: 'Giàu cảm xúc, khoảng lặng sâu lắng, lên xuống nhịp điệu như sách nói',
  },
  {
    id: 'review',
    label: 'Review / Thuyết trình cuốn hút',
    desc: 'Nhịp nhanh năng lượng, nhấn mạnh điểm nổi bật, cuốn người nghe ngay từ đầu',
  },
  {
    id: 'news',
    label: 'Phát thanh viên chuẩn mực',
    desc: 'Gọn câu, chuẩn hóa ký hiệu viết tắt, ngắt nhịp mạch lạc dứt khoát',
  },
];

const VI_VOWELS =
  'aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵ';
const VI_ONSETS = [
  'ngh', 'ng', 'nh', 'ch', 'tr', 'th', 'ph', 'kh', 'gh', 'gi', 'qu',
  'b', 'c', 'd', 'đ', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'q', 'r', 's', 't', 'v', 'x', '',
];
const VI_CODAS = ['ng', 'nh', 'ch', 'c', 'm', 'n', 'p', 't', ''];
const VI_DIPH_NO_CODA = new Set([
  'ai', 'ao', 'au', 'ay', 'âu', 'ây', 'eo', 'êu', 'iu', 'oi', 'ôi', 'ơi',
  'ui', 'ưi', 'ưu', 'iêu', 'yêu', 'oai', 'oao', 'oay', 'oeo', 'uai', 'uây',
  'uôi', 'ươi', 'ươu', 'uya', 'uyu',
]);
const VI_REQUIRE_CODA = new Set(['ươ', 'iê', 'uô', 'yê', 'ă', 'â']);

function stripViTone(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '')
    .normalize('NFC')
    .toLowerCase();
}

function isValidViSyllable(raw: string): boolean {
  const s = raw.toLowerCase();
  if (!s) return false;
  for (const onset of VI_ONSETS) {
    if (!s.startsWith(onset)) continue;
    const rest = s.slice(onset.length);
    for (const coda of VI_CODAS) {
      if (coda && !rest.endsWith(coda)) continue;
      const nuc = coda ? rest.slice(0, rest.length - coda.length) : rest;
      if (!nuc || nuc.length > 3) continue;
      let allV = true;
      for (const ch of nuc) {
        if (!VI_VOWELS.includes(ch)) {
          allV = false;
          break;
        }
      }
      if (!allV) continue;
      const baseNuc = stripViTone(nuc);
      if (!coda && VI_REQUIRE_CODA.has(baseNuc)) continue;
      if (coda && VI_DIPH_NO_CODA.has(baseNuc)) continue;
      if ((onset === 'g' || onset === 'ng') && /^[ieêy]/.test(baseNuc)) continue;
      if (onset === 'c' && /^[ieêy]/.test(baseNuc)) continue;
      if (onset === 'k' && !/^[ieêy]/.test(baseNuc)) continue;
      if ((onset === 'gh' || onset === 'ngh') && !/^[ieê]/.test(baseNuc)) continue;
      if (onset === 'gh' && baseNuc.startsWith('iêu')) continue;
      if (onset === 'g' && baseNuc.startsWith('uy')) continue;
      const tones = (
        nuc.normalize('NFD').match(/[\u0300\u0301\u0303\u0309\u0323]/g) || []
      ).length;
      if (tones > 1) continue;
      return true;
    }
  }
  return false;
}

// Segment merged Vietnamese letter runs like "01THƯƠNGHIỆULỜINGỎBANGUYÊNTẮCCHUNG"
// cleanly back into "01 THƯƠNG HIỆU LỜI NGỎ BA NGUYÊN TẮC CHUNG"
function splitMergedVietnameseToken(token: string): string {
  // Only segment tokens that look Vietnamese (contain Vietnamese diacritics or are very long glued uppercase runs)
  const hasViDiacritic =
    /[ăâđêôơưàáạảãầấậẩẫằắặẳẵèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(
      token
    );
  const isGluedUpper = token.length >= 10 && token === token.toUpperCase();
  if (!hasViDiacritic && !isGluedUpper) return token;

  const parts = token.match(/\d+|[^\d]+/g) || [token];
  return parts
    .map((part) => {
      if (/^\d+$/.test(part) || part.length < 6) return part;
      const n = part.length;
      const dp: Array<string[] | null> = Array(n + 1).fill(null);
      dp[0] = [];
      for (let i = 0; i < n; i++) {
        if (!dp[i]) continue;
        for (let len = 1; len <= Math.min(7, n - i); len++) {
          const sub = part.slice(i, i + len);
          if (isValidViSyllable(sub)) {
            const cand = [...dp[i]!, sub];
            if (!dp[i + len] || cand.length < dp[i + len]!.length) {
              dp[i + len] = cand;
            }
          }
        }
      }
      return dp[n] ? dp[n]!.join(' ') : part;
    })
    .join(' ');
}

// Repair PDF tracked-out headings ("0 1 T H Ư Ơ N G H I Ệ U") and glued words ("01THƯƠNGHIỆU")
export function fixSpacedAndMergedVietnamese(raw: string): string {
  // Step 1: Collapse runs of >= 3 single letters/digits separated by single spaces
  const collapsed = raw.replace(
    /(^|\s)([\p{L}\p{N}](?: [\p{L}\p{N}]){2,})(?=\s|[.,!?;:]|$)/gu,
    (_, lead: string, run: string) => lead + run.replace(/ /g, '')
  );
  // Step 2: Re-segment glued Vietnamese syllable runs into real words
  return collapsed.replace(/[\p{L}\p{N}]{6,}/gu, (tok) =>
    splitMergedVietnameseToken(tok)
  );
}

export interface LanguageChunk {
  text: string;
  lang: string; // e.g., 'vi', 'en-US', 'ja', 'zh-CN', 'ko', 'fr'
}

const KNOWN_ENGLISH_WORDS = new Set([
  'pdf', 'pdf.js', 'pdf-lib', 'stpageflip', 'flipbook', 'studio', 'pro',
  'html', 'html5', 'css', 'js', 'ts', 'javascript', 'typescript', 'react', 'vite',
  'pptx', 'docx', 'xlsx', 'ppt', 'doc', 'word', 'excel', 'powerpoint', 'markdown',
  'github', 'google', 'gemini', 'chatgpt', 'openai', 'elevenlabs', 'fpt', 'fpt.ai',
  'vieneu-tts', 'fish-speech', 'f5-tts', 'edge', 'chrome', 'safari', 'iphone', 'ipad', 'ios', 'android', 'windows', 'macos',
  'podcast', 'audio', 'video', 'voice', 'clone', 'neural', 'tts', 'ocr', 'ai', 'api', 'ui', 'ux', 'cpu', 'gpu', 'url', 'qr', 'rgb', 'cmyk', 'hex',
  'canvas', 'coverflow', 'cover', 'flow', 'webview', 'offline', 'online', 'cloud', 'server', 'local', 'desktop', 'mobile',
  'watermark', 'mosaic', 'minimap', 'zoom', 'fit', 'pan', 'drag', 'drop', 'export', 'import', 'backup', 'download', 'upload',
  'brand', 'branding', 'guideline', 'guidelines', 'identity', 'logo', 'icon', 'icons', 'font', 'fonts', 'typography', 'layout', 'design', 'slide', 'slides', 'template', 'templates',
  'marketing', 'digital', 'social', 'media', 'content', 'review', 'feedback', 'dashboard', 'workflow', 'checklist', 'key', 'vip', 'admin', 'test', 'demo', 'sample', 'free', 'premium', 'pro',
  'png', 'jpg', 'jpeg', 'webp', 'svg', 'wav', 'mp3', 'zip', 'json', 'txt', 'md', 'tesseract', 'tesseract.js', 'mammoth', 'jszip', 'indexeddb',
  'smart', 'auto', 'live', 'real-time', 'realtime', 'speaker', 'host', 'script', 'prompt', 'style', 'preset', 'mode', 'panel', 'toolbar', 'sidebar', 'scroll', 'click', 'swipe', 'touch',
]);

// Common short unaccented Vietnamese words that must NEVER be misclassified as English
const UNACCENTED_VI_COMMON = new Set([
  'a', 'ai', 'an', 'anh', 'ao', 'ba', 'ban', 'bao', 'bay', 'be', 'ben', 'bi', 'bia', 'bien', 'binh', 'bo', 'bon', 'bong', 'buoc',
  'ca', 'cac', 'cach', 'cai', 'cam', 'can', 'cao', 'cap', 'cat', 'cau', 'cay', 'cha', 'chan', 'chao', 'chat', 'chau', 'che', 'chen', 'chi', 'chia', 'chieu', 'chim', 'chin', 'cho', 'chon', 'chong', 'chu', 'chua', 'chuan', 'chung', 'chuyen', 'co', 'coi', 'con', 'cong', 'cu', 'cua', 'cuc', 'cung', 'cuoc', 'cuoi', 'cuon',
  'da', 'dai', 'dan', 'dang', 'danh', 'dao', 'dat', 'dau', 'day', 'de', 'dem', 'den', 'dep', 'di', 'dia', 'dich', 'diem', 'dien', 'dieu', 'dinh', 'do', 'doc', 'doi', 'don', 'dong', 'du', 'dua', 'duc', 'dung', 'duoc', 'duoi', 'duong',
  'em', 'ga', 'gan', 'gang', 'gao', 'gap', 'gat', 'gay', 'ghe', 'ghep', 'ghi', 'gia', 'giai', 'giam', 'gian', 'giao', 'giay', 'gio', 'gioi', 'giu', 'giua', 'giup', 'go', 'goc', 'goi', 'gom', 'gon', 'guong',
  'ha', 'hai', 'ham', 'han', 'hang', 'hanh', 'hao', 'hat', 'hay', 'he', 'hen', 'het', 'hien', 'hieu', 'hinh', 'ho', 'hoa', 'hoac', 'hoan', 'hoang', 'hoc', 'hoi', 'hom', 'hon', 'hop', 'huong', 'huy',
  'in', 'it', 'ke', 'kem', 'kenh', 'keo', 'ket', 'kha', 'khac', 'khach', 'kham', 'khan', 'khao', 'kheo', 'khi', 'khien', 'kho', 'khoa', 'khoang', 'khoi', 'khong', 'khu', 'khung', 'kia', 'kiem', 'kien', 'kieu', 'kim', 'kinh', 'ky',
  'la', 'lai', 'lam', 'lan', 'lang', 'lanh', 'lap', 'lat', 'lau', 'lay', 'le', 'len', 'lien', 'linh', 'lo', 'loai', 'loc', 'loi', 'lon', 'long', 'lop', 'lu', 'lua', 'luat', 'luc', 'luon', 'luong', 'luot', 'luu', 'ly',
  'ma', 'mai', 'man', 'mang', 'manh', 'mat', 'mau', 'may', 'me', 'mem', 'men', 'met', 'mi', 'mien', 'minh', 'mo', 'moc', 'moi', 'mon', 'mong', 'mot', 'mua', 'muc', 'mui', 'muon', 'muot', 'my',
  'na', 'nam', 'nan', 'nang', 'nao', 'nap', 'nay', 'ne', 'nem', 'nen', 'neo', 'nep', 'net', 'neu', 'nga', 'ngai', 'ngan', 'ngang', 'ngay', 'nghe', 'nghi', 'nghia', 'ngo', 'ngoai', 'ngon', 'ngu', 'ngung', 'nguoi', 'nguon', 'nguyen', 'nha', 'nhac', 'nham', 'nhan', 'nhanh', 'nhap', 'nhat', 'nhau', 'nhe', 'nhieu', 'nhin', 'nho', 'nhom', 'nhu', 'nhung', 'niem', 'ninh', 'no', 'noi', 'non', 'nong', 'not', 'nu', 'nua', 'nui', 'nuoc', 'nuoi', 'nut',
  'o', 'oc', 'oi', 'om', 'on', 'ong', 'op', 'ot',
  'pha', 'phai', 'pham', 'phan', 'phap', 'phat', 'phep', 'phi', 'phia', 'phien', 'phim', 'pho', 'phong', 'phu', 'phuc', 'phung', 'phuong', 'phut', 'pin',
  'qua', 'quan', 'quang', 'quanh', 'quay', 'que', 'quen', 'quet', 'quy', 'quyen', 'quyet',
  'ra', 'rac', 'rai', 'ran', 'rang', 'ranh', 'rap', 'rat', 'rau', 're', 'ren', 'rieng', 'ro', 'roi', 'rong', 'rot', 'ru', 'rua', 'rung', 'ruot', 'rut',
  'sa', 'sach', 'sai', 'sam', 'san', 'sang', 'sanh', 'sao', 'sap', 'sat', 'sau', 'say', 'se', 'sen', 'set', 'si', 'sieu', 'sinh', 'so', 'soi', 'son', 'song', 'sot', 'su', 'sua', 'suc', 'suong', 'suot', 'suy',
  'ta', 'tac', 'tach', 'tai', 'tam', 'tan', 'tang', 'tanh', 'tao', 'tap', 'tat', 'tau', 'tay', 'te', 'tem', 'ten', 'tep', 'tet', 'tha', 'thac', 'thai', 'tham', 'than', 'thang', 'thanh', 'thao', 'thap', 'that', 'thau', 'thay', 'the', 'them', 'theo', 'thep', 'thi', 'thich', 'thien', 'thiet', 'thieu', 'thinh', 'thit', 'tho', 'thoa', 'thoai', 'thoat', 'thoi', 'thong', 'thu', 'thua', 'thuan', 'thuat', 'thuc', 'thue', 'thung', 'thuoc', 'thuong', 'thuy', 'thuyen', 'ti', 'tia', 'tich', 'tien', 'tieng', 'tiep', 'tiet', 'tieu', 'tim', 'tin', 'tinh', 'to', 'toa', 'toan', 'toc', 'toi', 'tom', 'ton', 'tong', 'tot', 'tra', 'trach', 'trai', 'tram', 'tran', 'trang', 'tranh', 'trao', 'trau', 'tre', 'tren', 'treo', 'tri', 'trich', 'trien', 'trieu', 'trinh', 'tro', 'troi', 'tron', 'trong', 'tru', 'trua', 'truc', 'trung', 'truoc', 'truong', 'truyen', 'tu', 'tua', 'tuan', 'tuc', 'tui', 'tung', 'tuoi', 'tuong', 'tuy', 'tuyen', 'tuyet', 'ty',
  'u', 'ua', 'uc', 'ui', 'um', 'un', 'ung', 'uoc', 'uon', 'uong', 'up', 'ut', 'uu', 'uy',
  'va', 'vac', 'vai', 'van', 'vang', 'vanh', 'vao', 'vat', 'vay', 've', 'ven', 'vet', 'vi', 'via', 'viec', 'vien', 'viet', 'vinh', 'vit', 'vo', 'voc', 'voi', 'von', 'vong', 'vu', 'vua', 'vui', 'vung', 'vuon', 'vuot', 'vut',
  'xa', 'xac', 'xach', 'xai', 'xam', 'xan', 'xang', 'xanh', 'xao', 'xap', 'xat', 'xau', 'xay', 'xe', 'xem', 'xen', 'xep', 'xet', 'xi', 'xin', 'xinh', 'xo', 'xoa', 'xoay', 'xoi', 'xom', 'xong', 'xu', 'xua', 'xuan', 'xuat', 'xuc', 'xung', 'xuong', 'xuoi', 'xuyen',
  'y', 'yeu', 'yen', 'zalo',
]);

function isLikelyEnglishToken(rawTok: string): boolean {
  // Never classify any word containing Vietnamese diacritics / non-ASCII letters as English!
  if (/[^\x00-\x7F]/.test(rawTok.replace(/[“”‘’«»–—…]/g, ''))) return false;
  const core = rawTok.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  if (!core || core.length < 2) return false;
  // Must be pure ASCII letters/digits/dots/hyphens
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(core)) return false;

  const lower = core.toLowerCase();
  if (KNOWN_ENGLISH_WORDS.has(lower)) return true;
  if (UNACCENTED_VI_COMMON.has(lower)) return false;
  // Exclude common 2-letter Vietnamese consonant pairs (ph, ch, th, nh, ng, tr, kh, gh, gi, qu)
  if (core.length <= 2 && /^[a-z]+$/.test(core)) return false;

  // Contains CamelCase (e.g. StPageFlip, FlipBook, CoverFlow, WebView) or dot/hyphen tech name (pdf-lib, PDF.js)
  if (/[a-z][A-Z]/.test(core) || /[A-Za-z][.-][A-Za-z]/.test(core)) return true;

  // Letters that don't exist in Vietnamese alphabet: f, j, w, z (except zalo)
  if (/[fjwz]/i.test(core)) return true;

  // Non-Vietnamese English consonant clusters or endings
  if (
    /^(bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sh|sk|sl|sm|sn|sp|st|str|sw|tw|wh|wr)/i.test(
      lower
    ) ||
    /(tion|sion|ment|ness|able|ible|ship|hood|ward|less|ful|ous|ive|ize|ify|ing|ed|er|ly|ck|sh|th|gh|ph|xt|pt|ct|lt|nt|rt|st|sk|sp|nd|rd|ld|rk|lk|nk|mp|mb|ft|lf|rf|lm|rm|sm|book|flow|view|page|lib|app|hub|kit|map|box|doc|web|net)$/i.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

// Automatically wrap English / foreign tech & brand phrases inside Vietnamese text as `[en: ...]`
// so the TTS engine switches seamlessly to native English pronunciation!
export function autoTagForeignPhrases(text: string): string {
  // Preserve already-tagged segments `[en: ...]`, `[hào hứng]`, etc.
  const segments = text.split(/(\[(?:en|ja|zh|ko|fr|de|es|hào hứng|nhấn mạnh|trầm lắng|cười nhẹ|nghỉ)(?::[^\]]+)?\])/gi);

  return segments
    .map((seg) => {
      if (/^\[/.test(seg)) return seg;

      // Tokenize by whitespace while keeping punctuation intact
      const tokens = seg.split(/(\s+)/);
      const out: string[] = [];
      let enRun: string[] = [];
      let pendingSpace = '';

      const flushEnRun = () => {
        if (enRun.length === 0) return;
        // Pull trailing punctuation outside the `[en: ...]` tag so sentence splitting still works cleanly
        const last = enRun[enRun.length - 1];
        const trailMatch = last.match(/([.,!?;:…)]+)$/);
        let trailPunct = '';
        if (trailMatch && !/\.js$/i.test(last)) {
          trailPunct = trailMatch[1];
          enRun[enRun.length - 1] = last.slice(0, -trailPunct.length);
        }
        const first = enRun[0];
        const leadMatch = first.match(/^([(«"']+)/);
        let leadPunct = '';
        if (leadMatch) {
          leadPunct = leadMatch[1];
          enRun[0] = first.slice(leadPunct.length);
        }
        const phrase = enRun.join(' ').trim();
        if (phrase) {
          out.push(`${leadPunct}[en: ${phrase}]${trailPunct}`);
        }
        enRun = [];
      };

      for (const tok of tokens) {
        if (/^\s+$/.test(tok)) {
          if (enRun.length > 0) {
            pendingSpace = tok;
          } else {
            out.push(tok);
          }
          continue;
        }
        if (!tok) continue;

        if (isLikelyEnglishToken(tok)) {
          enRun.push(tok);
          pendingSpace = '';
          // If this English token ends with sentence-closing punctuation (like `StPageFlip,`), flush after it
          if (/[.,!?;:…)]$/.test(tok) && !/\.js$/i.test(tok)) {
            flushEnRun();
          }
        } else {
          if (enRun.length > 0) {
            flushEnRun();
            if (pendingSpace) {
              out.push(pendingSpace);
              pendingSpace = '';
            }
          }
          out.push(tok);
        }
      }

      if (enRun.length > 0) {
        flushEnRun();
      }
      if (pendingSpace) {
        out.push(pendingSpace);
      }

      return out.join('');
    })
    .join('');
}

// Split a beat containing inline foreign annotations `[en: StPageFlip]`, `[ja: ...]`, etc.
// into ordered language-tagged sub-chunks so TTS speaks each language with its native voice!
export function splitLanguageChunks(
  text: string,
  defaultLang = 'vi'
): LanguageChunk[] {
  const chunks: LanguageChunk[] = [];
  const regex = /\[(en|en-US|en-GB|ja|zh|zh-CN|ko|fr|de|es)\s*:\s*([^\]]+)\]/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  const mapLangCode = (raw: string): string => {
    const low = raw.toLowerCase();
    if (low === 'en' || low === 'en-us') return 'en-US';
    if (low === 'en-gb') return 'en-GB';
    if (low === 'zh' || low === 'zh-cn') return 'zh-CN';
    return low;
  };

  while ((match = regex.exec(text)) !== null) {
    const before = text.slice(lastIdx, match.index).replace(/\s+/g, ' ').trim();
    if (before && /[\p{L}\p{N}]/u.test(before)) {
      chunks.push({ text: before, lang: defaultLang });
    }
    const foreignText = match[2].replace(/\s+/g, ' ').trim();
    if (foreignText && /[\p{L}\p{N}]/u.test(foreignText)) {
      chunks.push({ text: foreignText, lang: mapLangCode(match[1]) });
    }
    lastIdx = match.index + match[0].length;
  }

  const tail = text.slice(lastIdx).replace(/\s+/g, ' ').trim();
  if (tail && /[\p{L}\p{N}]/u.test(tail)) {
    chunks.push({ text: tail, lang: defaultLang });
  }

  return chunks;
}

// Normalize dry PDF symbols/abbreviations into natural spoken Vietnamese
// AND auto-annotate English/tech words with `[en: ...]` so they are spoken in real English!
function normalizeSpokenVietnamese(raw: string): string {
  const cleaned = fixSpacedAndMergedVietnamese(raw)
    .replace(/\r\n/g, '\n')
    .replace(/[•▪●■◆►]/g, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/(\d+)\s*%/g, '$1 phần trăm')
    .replace(/(\d+)\s*[-–—]\s*(\d+)/g, 'từ $1 đến $2')
    .replace(/\s*&\s*/g, ' và ')
    .replace(/\bTP\.?\s*HCM\b/gi, 'Thành phố Hồ Chí Minh')
    .replace(/\bVD\s*:/gi, 'Ví dụ như, ')
    .replace(/\bHSNL\b/g, 'Hồ sơ năng lực')
    .replace(/\s*\/\s*/g, ' hoặc ')
    .replace(/\(([^)]{2,60})\)/g, ', tức là $1,')
    .replace(/\s+/g, ' ')
    .trim();

  return autoTagForeignPhrases(cleaned);
}

// Break overly long sentences cleanly so the neural voice breathes like a human speaker
function addNaturalBreathPauses(sentence: string): string {
  const words = sentence.split(/\s+/);
  if (words.length <= 16) return sentence;

  // Insert natural speaking pauses before Vietnamese conjunctions
  return sentence.replace(
    /\s+(nhưng|tuy nhiên|vì vậy|do đó|đặc biệt|ngoài ra|bên cạnh đó|đồng thời|giúp cho|mà còn|thay vì)\s+/gi,
    ', $1 '
  );
}

// Free Offline Vietnamese Expressive Speech Optimizer (zero API key needed!)
function optimizeVietnameseOffline(
  rawText: string,
  preset: ExpressionPreset
): string {
  const normalized = normalizeSpokenVietnamese(rawText);
  if (!normalized) return '';

  const sentences = normalized
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  if (sentences.length === 0) return normalized;

  const out: string[] = [];

  // Expressive opening hook based on preset
  if (preset === 'conversational') {
    out.push('[hào hứng] Này, bạn có biết điều thú vị này không? [nghỉ]');
  } else if (preset === 'review') {
    out.push('[hào hứng] Hãy cùng khám phá ngay điểm đặc biệt nhất sau đây nhé! [nghỉ]');
  } else if (preset === 'storytelling') {
    out.push('[trầm lắng] Hãy thả lỏng một chút và cùng lắng nghe nhé... [nghỉ]');
  }

  sentences.forEach((sent, idx) => {
    let s = addNaturalBreathPauses(sent);
    const hasEndPunct = /[.!?…]$/.test(s);
    if (!hasEndPunct) s += '.';

    const isImportant =
      /(quan trọng|đặc biệt|cốt lõi|tuyệt vời|mạnh mẽ|miễn phí|tối ưu|nhanh chóng|bảo mật|chuyên nghiệp|nổi bật|kết luận|tóm lại)/i.test(
        s
      );
    const isLightMoment =
      /(thú vị|dễ dàng|chỉ cần|ngay lập tức|tự động|nhẹ nhàng|tiện lợi|vui|mượt mà)/i.test(
        s
      );

    if (preset === 'conversational') {
      if (idx === 0) {
        out.push(`[nhấn mạnh] ${s}`);
      } else if (isLightMoment && idx % 2 === 1) {
        out.push(`[cười nhẹ] Nghe thật gọn gàng phải không? ${s}`);
      } else if (isImportant) {
        out.push(`[nhấn mạnh] Điều đáng chú ý là, ${s.charAt(0).toLowerCase()}${s.slice(1)}`);
      } else if (idx === sentences.length - 1) {
        out.push(`[hào hứng] Và cuối cùng nhé... ${s.replace(/\.$/, '!')}`);
      } else {
        out.push(`${s} [nghỉ]`);
      }
    } else if (preset === 'storytelling') {
      if (idx === 0 || idx === sentences.length - 1) {
        out.push(`[trầm lắng] ${s.replace(/\.$/, '...')} [nghỉ]`);
      } else if (isImportant) {
        out.push(`[nhấn mạnh] ${s} [nghỉ]`);
      } else {
        out.push(`${s} [nghỉ]`);
      }
    } else if (preset === 'review') {
      if (idx === 0 || isImportant) {
        out.push(`[hào hứng] ${s.replace(/\.$/, '!')}`);
      } else if (isLightMoment) {
        out.push(`[cười nhẹ] Quá tiện luôn! ${s}`);
      } else {
        out.push(`[nhấn mạnh] ${s}`);
      }
    } else {
      // News / Crisp anchor style
      out.push(isImportant ? `[nhấn mạnh] ${s}` : s);
    }
  });

  return out.join('\n');
}

// Optimize text for ultra-natural expressive human speech (uses Gemini AI if key provided, otherwise smart Vietnamese optimizer!)
export async function optimizeTextForExpressiveSpeech(params: {
  text: string;
  preset: ExpressionPreset;
  langCode: string;
  geminiApiKey?: string;
}): Promise<{ optimizedText: string; usedAi: boolean }> {
  const { text, preset, langCode, geminiApiKey } = params;
  const clean = text.trim();
  if (!clean) return { optimizedText: '', usedAi: false };

  if (geminiApiKey?.trim()) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiApiKey.trim()
    )}`;
    const presetDesc =
      EXPRESSION_PRESETS.find((p) => p.id === preset)?.desc || preset;

    const prompt = `Bạn là đạo diễn giọng đọc (Voice Director) hàng đầu cho tiếng Việt & đa ngôn ngữ.
Hãy viết lại đoạn văn bản dưới đây để khi đưa vào máy đọc AI (TTS) sẽ nghe TỰ NHIÊN, CÓ HỒN, NHẤN NHẢ, NGẮT NGHỈ NHƯ NGƯỜI THẬT NÓI CHUYỆN (không khô khan, không đọc đều đều).

Phong cách mong muốn: ${presetDesc}
Ngôn ngữ: ${langCode === 'vi' ? 'Tiếng Việt chuẩn văn nói tự nhiên' : langCode}

Quy tắc bắt buộc:
1. Chuyển văn viết khô cứng thành văn nói mượt mà, ngắn gọn từng nhịp thở; phiên âm tự nhiên các từ viết tắt/ký hiệu (% -> phần trăm, & -> và...).
2. Chèn khéo léo các thẻ chỉ đạo cảm xúc sau đây ở đầu câu phù hợp (tối đa 1 thẻ mỗi câu):
   - [hào hứng] cho câu mở đầu hoặc điểm thú vị
   - [nhấn mạnh] cho ý chính quan trọng
   - [trầm lắng] cho câu lắng đọng, suy tư
   - [cười nhẹ] cho câu vui vẻ, thân thiện, dí dỏm
   - [nghỉ] ở cuối câu cần khoảng lặng hít thở
3. QUAN TRỌNG: Bọc các từ/cụm từ tiếng Anh hoặc tên công nghệ (ví dụ PDF.js, FlipBook Studio Pro, StPageFlip, PowerPoint, Marketing...) trong cặp thẻ [en: ...] để hệ thống chuyển sang giọng tiếng Anh bản xứ phát âm chuẩn (ví dụ: "Sử dụng [en: FlipBook Studio Pro] rất tiện lợi").
4. KHÔNG dùng dấu markdown (*, #, **), KHÔNG giải thích thêm — chỉ trả về trực tiếp kịch bản đọc đã tối ưu.

Văn bản gốc:
${clean.slice(0, 6000)}`;

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.65 },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const reply = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (reply) {
          return { optimizedText: reply, usedAi: true };
        }
      }
    } catch {
      // Fall through cleanly to offline optimizer
    }
  }

  return {
    optimizedText: optimizeVietnameseOffline(clean, preset),
    usedAi: false,
  };
}

// Parse an expressive script with inline tags ([hào hứng], [nhấn mạnh], [trầm lắng], [cười nhẹ], [nghỉ])
// into dynamic sentence-by-sentence SpeechBeats so prosody varies naturally like a real human!
export function parseExpressiveBeats(text: string): SpeechBeat[] {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const beats: SpeechBeat[] = [];

  for (const line of lines) {
    // Further split long lines without tags into sentence beats so questions/exclamations get distinct inflection
    const subParts = line.split(/(?<=[.!?…])\s+(?=\[|[A-ZÀ-Ỹ])/u);
    for (const rawPart of subParts) {
      let part = rawPart.trim();
      if (!part) continue;

      let emotion: SpeechBeat['emotion'] = 'normal';
      let rateMultiplier = 1.0;
      let pitchDeltaHz = 0;
      let pauseAfterMs = 190;
      let addChuckleCue = false;

      if (/\[hào hứng\]/i.test(part)) {
        emotion = 'excited';
        rateMultiplier = 1.09;
        pitchDeltaHz = 12;
        pauseAfterMs = 220;
      } else if (/\[nhấn mạnh\]/i.test(part)) {
        emotion = 'emphasis';
        rateMultiplier = 0.97;
        pitchDeltaHz = 6;
        pauseAfterMs = 260;
      } else if (/\[trầm lắng\]/i.test(part)) {
        emotion = 'soft';
        rateMultiplier = 0.91;
        pitchDeltaHz = -10;
        pauseAfterMs = 340;
      } else if (/\[cười nhẹ\]/i.test(part)) {
        emotion = 'chuckle';
        rateMultiplier = 1.06;
        pitchDeltaHz = 10;
        pauseAfterMs = 240;
        addChuckleCue = true;
      }

      if (/\[nghỉ\]/i.test(part)) {
        pauseAfterMs = Math.max(pauseAfterMs, 380);
      }

      // Strip all control tags before sending text to TTS engine
      part = part
        .replace(/\[(hào hứng|nhấn mạnh|trầm lắng|cười nhẹ|nghỉ)\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!part) continue;

      // Automatic punctuation-driven dynamic prosody (prevents flat monotone even on unoptimized text!)
      if (part.endsWith('?')) {
        if (emotion === 'normal') emotion = 'question';
        pitchDeltaHz += 7;
        rateMultiplier *= 1.03;
        pauseAfterMs = Math.max(pauseAfterMs, 280);
      } else if (part.endsWith('!')) {
        if (emotion === 'normal') emotion = 'excited';
        pitchDeltaHz += 8;
        rateMultiplier *= 1.05;
        pauseAfterMs = Math.max(pauseAfterMs, 240);
      } else if (part.endsWith('...') || part.endsWith('…')) {
        pitchDeltaHz -= 4;
        rateMultiplier *= 0.95;
        pauseAfterMs = Math.max(pauseAfterMs, 380);
      }

      beats.push({
        text: part,
        emotion,
        rateMultiplier,
        pitchDeltaHz,
        pauseAfterMs,
        addChuckleCue,
      });
    }
  }

  return beats;
}
