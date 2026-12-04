import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Clock,
  Copy,
  Check,
  Download,
  FileText,
  KeyRound,
  ListChecks,
  Radio,
  Send,
  Sparkles,
  Square,
  Tag,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { BookDocument } from '../types';
import {
  analyzeAndSummarize,
  callGeminiDocumentAI,
} from '../lib/summarizerEngine';
import {
  StaticHostTtsError,
  playExpressiveOnlineBeats,
  synthesizeVoiceAudio,
  type OnlineLiveController,
} from '../lib/ttsEngine';
import {
  autoTagForeignPhrases,
  parseExpressiveBeats,
} from '../lib/speechOptimizer';
import { downloadBlob } from '../lib/pdfEngine';

interface ContentSummarizerProps {
  doc: BookDocument | null;
  onJumpToPage?: (pageIndex: number) => void;
  onOpenVoiceStudio?: (mode: 'reader' | 'podcast') => void;
}

export const ContentSummarizer: React.FC<ContentSummarizerProps> = ({
  doc,
  onJumpToPage,
  onOpenVoiceStudio,
}) => {
  const [lengthMode, setLengthMode] = useState<'short' | 'medium' | 'detailed'>('medium');
  const [copied, setCopied] = useState(false);
  const [showFullText, setShowFullText] = useState(false);

  // Built-in summary audio playback state (supports click-again to STOP cleanly!)
  const [audioLoading, setAudioLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [summaryAudio, setSummaryAudio] = useState<{
    url: string;
    blob: Blob;
  } | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const liveCtrlRef = useRef<OnlineLiveController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const stopSummarySpeech = () => {
    if (liveCtrlRef.current) {
      liveCtrlRef.current.stop();
      liveCtrlRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  useEffect(() => {
    return () => {
      if (liveCtrlRef.current) liveCtrlRef.current.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Optional Gemini AI panel
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('fb_gemini_key') || '');
  const [aiPrompt, setAiPrompt] = useState(
    'Hãy tóm tắt cô đọng nội dung chính của tài liệu thành các gạch đầu dòng dễ hiểu và rút ra 3 bài học/hành động quan trọng nhất.'
  );
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const summary = useMemo(() => {
    if (!doc) return null;
    return analyzeAndSummarize(doc.pages, lengthMode);
  }, [doc, lengthMode]);

  const fullText = useMemo(() => {
    if (!doc) return '';
    return doc.pages
      .map((p) => `[Trang ${p.pageNumber}]\n${p.text.trim()}`)
      .join('\n\n');
  }, [doc]);

  if (!doc || !summary) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-8">
          <Sparkles className="mx-auto h-10 w-10 text-amber-400" />
          <h2 className="mt-3 text-lg font-bold text-white">
            Chưa có tài liệu để tóm tắt
          </h2>
          <p className="mt-1.5 text-xs text-slate-400">
            Hãy tải lên tệp PDF, Word, Markdown hoặc mở Sách Mẫu ở thanh bên trái để hệ thống
            tự động phân tích và tóm tắt nội dung ngay tức thì.
          </p>
        </div>
      </div>
    );
  }

  const handleCopySummary = () => {
    const content = [
      `TÓM TẮT TÀI LIỆU: ${doc.title}`,
      '',
      '1. TÓM TẮT TỔNG QUAN:',
      summary.executiveSummary,
      '',
      '2. CÁC Ý CHÍNH:',
      ...summary.keyPoints.map((p, i) => `${i + 1}. [Trang ${p.pageNumber}] ${p.text}`),
      '',
      `3. TỪ KHÓA NỔI BẬT: ${summary.keywords.map((k) => k.word).join(', ')}`,
    ].join('\n');
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportSummaryMd = () => {
    const md = [
      `# Tóm tắt: ${doc.title}`,
      '',
      `- **Số trang:** ${summary.stats.pageCount}`,
      `- **Số từ:** ${summary.stats.wordCount.toLocaleString('vi-VN')}`,
      `- **Thời gian đọc ước tính:** ~${summary.stats.readingMinutes} phút`,
      '',
      '## Tóm tắt tổng quan',
      summary.executiveSummary,
      '',
      '## Các điểm chính theo trang',
      ...summary.keyPoints.map((p) => `- **[Trang ${p.pageNumber}]** ${p.text}`),
      '',
      '## Từ khóa nổi bật',
      summary.keywords.map((k) => `\`${k.word}\` (${k.count})`).join(' • '),
      ...(aiReply ? ['', '## Phân tích nâng cao từ Gemini AI', aiReply] : []),
    ].join('\n');
    downloadBlob(
      new Blob([md], { type: 'text/markdown;charset=utf-8' }),
      `${doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-tom-tat.md`
    );
  };

  const handlePlaySummaryAudio = async () => {
    // Toggle: clicking again while speaking stops playback immediately!
    if (isSpeaking) {
      stopSummarySpeech();
      return;
    }
    stopSummarySpeech();
    setAudioLoading(true);
    setAudioError(null);
    const rawSpeechText = [
      `Tóm tắt nội dung tài liệu ${doc.title}.`,
      summary.executiveSummary,
      ...summary.keyPoints.slice(0, 4).map((p) => p.text),
    ].join(' ');
    const speechText = autoTagForeignPhrases(rawSpeechText);

    try {
      if (summaryAudio?.url) URL.revokeObjectURL(summaryAudio.url);

      const res = await synthesizeVoiceAudio(speechText, {
        langCode: 'vi',
        gender: 'female',
        region: 'north',
        style: 'natural',
        speed: 1.12,
        pitchShift: 0,
      });
      setSummaryAudio({ url: res.audioUrl, blob: res.audioBlob });
      setIsSpeaking(true);
    } catch (err) {
      if (err instanceof StaticHostTtsError) {
        const beats = parseExpressiveBeats(speechText).map((b) => ({
          text: b.text,
          gender: 'female' as const,
          rateMultiplier: b.rateMultiplier,
          pitchDeltaHz: b.pitchDeltaHz,
          pauseAfterMs: b.pauseAfterMs,
        }));
        setIsSpeaking(true);
        liveCtrlRef.current = playExpressiveOnlineBeats({
          beats,
          config: {
            langCode: 'vi',
            gender: 'female',
            region: 'north',
            style: 'natural',
            speed: 1.12,
            pitchShift: 0,
          },
          onDone: () => {
            liveCtrlRef.current = null;
            setIsSpeaking(false);
          },
        });
        return;
      }
      setAudioError(
        err instanceof Error ? err.message : 'Không thể tạo âm thanh tóm tắt.'
      );
    } finally {
      setAudioLoading(false);
    }
  };

  const handleRunGemini = async () => {
    if (!apiKey.trim()) {
      setAiError('Vui lòng nhập Gemini API Key để dùng chế độ AI nâng cao.');
      return;
    }
    localStorage.setItem('fb_gemini_key', apiKey.trim());
    setAiLoading(true);
    setAiError(null);
    try {
      const reply = await callGeminiDocumentAI({
        apiKey,
        documentText: fullText,
        prompt: aiPrompt,
      });
      setAiReply(reply);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi gọi Gemini API');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" />
              Phân Tích & Tóm Tắt Thông Minh (Offline + AI)
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">{doc.title}</h1>
            <p className="mt-1 text-xs text-slate-400">
              Trích xuất lớp văn bản từ PDF.js và xếp hạng câu TF-IDF tiếng Việt / tiếng Anh
              ngay trên máy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs">
              {(
                [
                  { id: 'short', label: 'Ngắn gọn' },
                  { id: 'medium', label: 'Cân bằng' },
                  { id: 'detailed', label: 'Chi tiết' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setLengthMode(m.id)}
                  className={`rounded-lg px-3 py-1 font-medium transition ${
                    lengthMode === m.id
                      ? 'bg-indigo-500 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-400"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Đã sao chép' : 'Sao chép'}
            </button>

            <button
              onClick={handleExportSummaryMd}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất Tóm Tắt (.md)
            </button>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <FileText className="h-4 w-4 text-amber-400" />
              Tổng số trang
            </div>
            <p className="mt-1.5 text-2xl font-bold text-white">
              {summary.stats.pageCount}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <BookMarked className="h-4 w-4 text-indigo-400" />
              Tổng số từ
            </div>
            <p className="mt-1.5 text-2xl font-bold text-white">
              {summary.stats.wordCount.toLocaleString('vi-VN')}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Clock className="h-4 w-4 text-emerald-400" />
              Thời gian đọc
            </div>
            <p className="mt-1.5 text-2xl font-bold text-white">
              ~{summary.stats.readingMinutes} phút
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <ListChecks className="h-4 w-4 text-rose-400" />
              Số câu phân tích
            </div>
            <p className="mt-1.5 text-2xl font-bold text-white">
              {summary.stats.sentenceCount}
            </p>
          </div>
        </div>

        {/* Executive Summary Card + Instant Voice Readout & AI Podcast */}
        <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/40 via-slate-900/90 to-slate-900 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-indigo-300">
              <Wand2 className="h-4 w-4" />
              Tóm Tắt Tổng Quan (Tự Động Offline)
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                onClick={handlePlaySummaryAudio}
                disabled={audioLoading}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold text-white transition disabled:opacity-50 ${
                  isSpeaking
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-rose-500 hover:bg-rose-400'
                }`}
              >
                {isSpeaking ? (
                  <Square className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                {audioLoading
                  ? 'Đang tạo giọng đọc...'
                  : isSpeaking
                    ? 'Dừng Đọc Tóm Tắt'
                    : 'Nghe Tóm Tắt'}
              </button>
              <button
                onClick={() => onOpenVoiceStudio?.('podcast')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300 transition hover:bg-amber-500/25"
              >
                <Radio className="h-3.5 w-3.5" />
                Tạo Podcast AI 2 MC
              </button>
            </div>
          </div>

          <p className="mt-3 text-sm leading-relaxed text-slate-200">
            {summary.executiveSummary}
          </p>

          {audioError && (
            <p className="mt-3 text-xs text-rose-300">{audioError}</p>
          )}

          {summaryAudio && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-slate-950/80 p-3">
              <audio
                ref={audioElRef}
                src={summaryAudio.url}
                controls
                autoPlay
                onPlay={() => setIsSpeaking(true)}
                onPause={() => setIsSpeaking(false)}
                onEnded={() => setIsSpeaking(false)}
                className="h-9 flex-1 min-w-[220px]"
              />
              <button
                onClick={() =>
                  downloadBlob(
                    summaryAudio.blob,
                    `${doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-')}-tom-tat.wav`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                Tải Audio (.wav)
              </button>
            </div>
          )}
        </div>

        {/* Key Takeaways + Keywords & Outline */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 lg:col-span-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <ListChecks className="h-4 w-4 text-amber-400" />
              Các Luận Điểm Chính Kèm Số Trang
            </h3>
            <div className="mt-4 space-y-3">
              {summary.keyPoints.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Không tìm thấy đủ câu văn bản trích xuất trong tài liệu này.
                </p>
              ) : (
                summary.keyPoints.map((kp, i) => (
                  <div
                    key={i}
                    className="group flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/50 p-3.5 transition hover:border-indigo-500/40"
                  >
                    <button
                      onClick={() => onJumpToPage?.(kp.pageNumber - 1)}
                      className="mt-0.5 shrink-0 rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-300 transition hover:bg-amber-500 hover:text-slate-950"
                      title="Mở trang này trong Sách Lật Trang"
                    >
                      Trang {kp.pageNumber}
                    </button>
                    <p className="text-xs leading-relaxed text-slate-300">{kp.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-5">
            {/* Keywords */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Tag className="h-4 w-4 text-emerald-400" />
                Từ Khóa Trọng Tâm
              </h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {summary.keywords.length === 0 ? (
                  <span className="text-xs text-slate-500">Chưa có dữ liệu từ khóa.</span>
                ) : (
                  summary.keywords.map((kw) => (
                    <span
                      key={kw.word}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs text-slate-200"
                    >
                      {kw.word}
                      <span className="text-[10px] font-semibold text-emerald-400">
                        {kw.count}
                      </span>
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* Detected Outline */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <BookMarked className="h-4 w-4 text-indigo-400" />
                Mục Lục Phát Hiện Tự Động
              </h3>
              <div className="mt-3 space-y-1.5">
                {(doc.outline.length > 0 ? doc.outline : summary.headings).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Tài liệu chưa có tiêu đề chương rõ ràng.
                  </p>
                ) : (
                  (doc.outline.length > 0 ? doc.outline : summary.headings).map((h, i) => (
                    <button
                      key={i}
                      onClick={() => onJumpToPage?.(h.pageNumber - 1)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-300 transition hover:bg-slate-800 hover:text-amber-300"
                    >
                      <span className="truncate">{h.title}</span>
                      <span className="shrink-0 text-[11px] text-slate-500">
                        Tr.{h.pageNumber}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Optional Gemini AI Deep Analysis & Q&A */}
        <div className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-300">
                <Sparkles className="h-4 w-4" />
                Chế Độ AI Nâng Cao — Hỏi Đáp & Tóm Tắt Sâu Với Gemini (Tùy chọn)
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Nhập Gemini API Key của riêng bạn (chỉ lưu cục bộ trên trình duyệt) để tóm
                tắt chuyên sâu, dịch thuật hoặc đặt câu hỏi trực tiếp về nội dung sách.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Dán Gemini API Key (AIza...)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex gap-2 md:col-span-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Nhập câu hỏi hoặc yêu cầu phân tích tài liệu..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-500"
              />
              <button
                onClick={handleRunGemini}
                disabled={aiLoading}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {aiLoading ? 'Đang hỏi AI...' : 'Phân tích AI'}
              </button>
            </div>
          </div>

          {aiError && (
            <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
              {aiError}
            </div>
          )}

          {aiReply && (
            <div className="mt-4 whitespace-pre-wrap rounded-xl border border-slate-700 bg-slate-950/80 p-4 text-xs leading-relaxed text-slate-200">
              {aiReply}
            </div>
          )}
        </div>

        {/* Collapsible Raw Extracted Text */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <button
            onClick={() => setShowFullText((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-semibold text-slate-300 hover:text-white"
          >
            <span>Xem toàn bộ văn bản đã trích xuất ({summary.stats.charCount} ký tự)</span>
            <span className="text-amber-400">{showFullText ? 'Thu gọn' : 'Mở rộng'}</span>
          </button>
          {showFullText && (
            <pre className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-950 p-4 font-sans text-xs leading-relaxed text-slate-300">
              {fullText || '(Không có văn bản trích xuất)'}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
