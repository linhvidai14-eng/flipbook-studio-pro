import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileText,
  Headphones,
  KeyRound,
  Mic,
  MicOff,
  Pause,
  Play,
  Radio,
  Server,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { BookDocument } from '../types';
import { analyzeAndSummarize } from '../lib/summarizerEngine';
import {
  EXPRESSION_PRESETS,
  autoTagForeignPhrases,
  optimizeTextForExpressiveSpeech,
  parseExpressiveBeats,
  type ExpressionPreset,
} from '../lib/speechOptimizer';
import {
  FPT_REGIONAL_VOICES,
  READING_STYLES,
  StaticHostTtsError,
  TTS_LANGUAGES,
  VIETNAM_REGIONS,
  generatePodcastScript,
  playExpressiveOnlineBeats,
  synthesizeGeminiNativeTts,
  synthesizePodcastAudio,
  synthesizeVoiceAudio,
  type CloneBackendMode,
  type OnlineLiveController,
  type PodcastTurn,
  type ReadingStyle,
  type VietnamRegion,
  type VoiceConfig,
  type VoiceGender,
} from '../lib/ttsEngine';
import type { QuotaFeatureKey } from '../lib/authStore';
import {
  analyzePersonalVoiceAudio,
  deletePersonalVoice,
  listPersonalVoices,
  savePersonalVoice,
  type PersonalVoiceProfile,
} from '../lib/voiceProfileStore';
import { downloadBlob, uid } from '../lib/pdfEngine';

interface VoiceStudioProps {
  doc: BookDocument | null;
  initialMode?: 'reader' | 'podcast';
  initialSource?: 'doc' | 'summary' | 'custom';
  onCheckQuota?: (feature: QuotaFeatureKey) => boolean;
}

export const VoiceStudio: React.FC<VoiceStudioProps> = ({
  doc,
  initialMode = 'reader',
  initialSource = 'doc',
  onCheckQuota,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const scriptTextareaRef = useRef<HTMLTextAreaElement>(null);
  const voiceUploadRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);

  const [studioMode, setStudioMode] = useState<'reader' | 'podcast' | 'clone'>(
    initialMode
  );
  const [textSource, setTextSource] = useState<'doc' | 'summary' | 'custom'>(
    doc ? initialSource : 'custom'
  );
  const [selectedPageIdx, setSelectedPageIdx] = useState<number>(-1);
  const [customText, setCustomText] = useState(
    'Xin chào! Đây là trình đọc cảm xúc của FlipBook Studio Pro. Bạn hãy bấm nút "Tối ưu giọng đọc cảm xúc" ngay phía trên để hệ thống tự động ngắt nghỉ, nhấn nhả tự nhiên như người thật rồi nghe thử nhé!'
  );

  // Expressive Text Optimizer state
  const [expressionPreset, setExpressionPreset] =
    useState<ExpressionPreset>('conversational');
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeNote, setOptimizeNote] = useState<string | null>(null);

  // Voice Configuration (Default crisp 1.12x speed + Microsoft Edge Neural!)
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>({
    langCode: 'vi',
    gender: 'female',
    region: 'north',
    style: 'natural',
    speed: 1.12,
    pitchShift: 0,
    expressiveMode: true,
    personalVoice: null,
    cloneBackend: 'acoustic-match',
    cloneServerUrl: 'http://127.0.0.1:7860/api/tts',
    elevenLabsApiKey: localStorage.getItem('fb_eleven_key') || '',
    fptApiKey: localStorage.getItem('fb_fpt_key') || '',
  });

  // Personal Voice Cloning Profiles (IndexedDB)
  const [personalVoices, setPersonalVoices] = useState<PersonalVoiceProfile[]>([]);
  const [newVoiceName, setNewVoiceName] = useState('Giọng nói của tôi');
  const [newVoiceTranscript, setNewVoiceTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);

  // Podcast Script State
  const [podcastTone, setPodcastTone] = useState<
    'deep-dive' | 'quick-summary' | 'casual-chat'
  >('deep-dive');
  const [podcastTurns, setPodcastTurns] = useState<PodcastTurn[]>([]);
  const [geminiKey, setGeminiKey] = useState(
    () => localStorage.getItem('fb_gemini_key') || ''
  );

  // Synthesized Audio Result
  const [audioResult, setAudioResult] = useState<{
    url: string;
    blob: Blob;
    durationSec: number;
    engine: string;
    label: string;
  } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [browserSpeaking, setBrowserSpeaking] = useState(false);
  const onlineControllerRef = useRef<OnlineLiveController | null>(null);
  const [livePlayState, setLivePlayState] = useState<{
    index: number;
    total: number;
    label: string;
  } | null>(null);
  const [progress, setProgress] = useState<{ percent: number; label: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listPersonalVoices().then(setPersonalVoices);
  }, []);

  useEffect(() => {
    setStudioMode(initialMode);
    if (doc && initialSource !== 'custom') {
      setTextSource(initialSource);
    }
  }, [initialMode, initialSource, doc?.id]);

  // Recording timer
  useEffect(() => {
    if (!isRecording) return;
    const t = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [isRecording]);

  const activeText = useMemo(() => {
    if (textSource === 'custom') return customText;
    if (!doc) return customText;
    if (textSource === 'summary') {
      const sum = analyzeAndSummarize(doc.pages, 'medium');
      return [
        `Tóm tắt tài liệu ${doc.title}.`,
        sum.executiveSummary,
        ...sum.keyPoints.map((p) => p.text),
      ].join(' ');
    }
    if (selectedPageIdx === -1) {
      return doc.pages
        .map((p) => p.text.trim())
        .filter(Boolean)
        .join('\n\n');
    }
    return doc.pages[selectedPageIdx]?.text.trim() || '';
  }, [textSource, customText, doc, selectedPageIdx]);

  // ONE-CLICK: Optimize text for natural expressive human reading!
  const handleOptimizeTextForSpeech = async () => {
    const raw = activeText.trim();
    if (!raw) {
      setError('Không có văn bản để tối ưu. Hãy chọn tài liệu hoặc dán chữ vào ô.');
      return;
    }
    if (geminiKey.trim()) localStorage.setItem('fb_gemini_key', geminiKey.trim());
    setError(null);
    setOptimizing(true);
    setOptimizeNote(null);
    try {
      const res = await optimizeTextForExpressiveSpeech({
        text: raw,
        preset: expressionPreset,
        langCode: voiceConfig.langCode,
        geminiApiKey: geminiKey,
      });
      setTextSource('custom');
      setCustomText(res.optimizedText);
      setOptimizeNote(
        res.usedAi
          ? 'Đã tối ưu bằng Gemini AI: ngắt nghỉ tự nhiên, nhấn nhả giàu cảm xúc & biểu cảm!'
          : 'Đã tối ưu văn nói tiếng Việt (tự chuẩn hóa ký hiệu, chia nhịp thở, gắn thẻ [hào hứng] / [nhấn mạnh] / [cười nhẹ] / [nghỉ])!'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tối ưu văn bản.');
    } finally {
      setOptimizing(false);
    }
  };

  // Insert an expression cue tag (or wrap highlighted English phrase in `[en: ...]`)
  const insertExpressionTag = (tag: string) => {
    const ta = scriptTextareaRef.current;
    if (tag === '[en: ...]' && ta) {
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const selected = activeText.slice(start, end).trim();
      const replacement = selected ? `[en: ${selected}]` : '[en: FlipBook Studio]';
      const next =
        activeText.slice(0, start) + replacement + activeText.slice(end);
      setTextSource('custom');
      setCustomText(next);
      return;
    }
    const next = `${activeText.trim()} ${tag} `;
    setTextSource('custom');
    setCustomText(next);
  };

  const handleAutoTagEnglish = () => {
    const tagged = autoTagForeignPhrases(activeText);
    setTextSource('custom');
    setCustomText(tagged);
    setOptimizeNote(
      'Đã tự động gắn thẻ [en: ...] cho các từ/cụm từ tiếng Anh — máy sẽ chuyển sang giọng Anh bản xứ khi đọc các cụm này!'
    );
  };

  // Save uploaded or recorded personal voice clip into IndexedDB with F0 acoustic analysis
  const processPersonalVoiceBlob = async (blob: Blob, fallbackName: string) => {
    setError(null);
    setVoiceStatusMsg('Đang phân tích tần số giọng nói (F0) & âm sắc cá nhân...');
    try {
      const analysis = await analyzePersonalVoiceAudio(blob);
      const profile: PersonalVoiceProfile = {
        id: uid('voice'),
        name: newVoiceName.trim() || fallbackName,
        mimeType: blob.type || 'audio/wav',
        audioBase64: analysis.audioBase64,
        durationSec: analysis.durationSec,
        refTranscript: newVoiceTranscript.trim(),
        detectedGender: analysis.detectedGender,
        pitchHz: analysis.pitchHz,
        warmthDb: analysis.warmthDb,
        brightnessDb: analysis.brightnessDb,
        createdAt: Date.now(),
      };
      await savePersonalVoice(profile);
      const updated = await listPersonalVoices();
      setPersonalVoices(updated);
      setVoiceConfig((prev) => ({
        ...prev,
        personalVoice: profile,
        gender: profile.detectedGender,
      }));
      setVoiceStatusMsg(
        `Đã lưu & kích hoạt "${profile.name}" (${profile.durationSec.toFixed(1)}s • Tần số gốc ${profile.pitchHz}Hz • Giọng ${
          profile.detectedGender === 'male' ? 'Nam' : 'Nữ'
        })!`
      );
    } catch (err) {
      setVoiceStatusMsg(null);
      setError(
        `Không thể giải mã tệp âm thanh giọng cá nhân: ${
          err instanceof Error ? err.message : 'Định dạng không hỗ trợ'
        }`
      );
    }
  };

  const handleToggleMicRecord = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        processPersonalVoiceBlob(blob, 'Bản ghi âm giọng tôi');
      };
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecording(true);
      recorder.start();
    } catch {
      setError(
        'Không thể truy cập Microphone. Bạn hãy cấp quyền micro hoặc tải file ghi âm (.mp3 / .wav / .m4a) lên.'
      );
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        setTextSource('custom');
        setCustomText(clip);
      }
    } catch {
      setError('Hãy nhấn Ctrl+V trực tiếp vào ô văn bản để dán nội dung.');
    }
  };

  const stopOnlineLivePlayer = () => {
    onlineControllerRef.current?.stop();
    onlineControllerRef.current = null;
    setLivePlayState(null);
  };

  const handleGenerateSpeech = async () => {
    if (onCheckQuota && !onCheckQuota('voice')) return;
    const textToRead = activeText.trim();
    if (!textToRead) {
      setError('Không có nội dung văn bản để đọc.');
      return;
    }
    if (voiceConfig.elevenLabsApiKey?.trim()) {
      localStorage.setItem('fb_eleven_key', voiceConfig.elevenLabsApiKey.trim());
    }
    if (voiceConfig.fptApiKey?.trim()) {
      localStorage.setItem('fb_fpt_key', voiceConfig.fptApiKey.trim());
    }
    stopOnlineLivePlayer();
    setError(null);
    setProgress({ percent: 8, label: 'Đang khởi tạo giọng đọc Neural cảm xúc...' });
    try {
      if (audioResult?.url) URL.revokeObjectURL(audioResult.url);
      const res = await synthesizeVoiceAudio(
        textToRead.slice(0, 5000),
        { ...voiceConfig, geminiApiKey: geminiKey },
        (percent, label) => setProgress({ percent, label })
      );
      setAudioResult({
        url: res.audioUrl,
        blob: res.audioBlob,
        durationSec: res.durationSec,
        engine: res.engine,
        label: voiceConfig.personalVoice
          ? `Giong-ca-nhan-${voiceConfig.personalVoice.name}`
          : textSource === 'summary'
            ? `Tom-tat-${doc?.title || 'tai-lieu'}`
            : `Sach-noi-${doc?.title || 'FlipBook'}`,
      });
      setTimeout(() => {
        audioRef.current?.play().catch(() => {});
      }, 140);
    } catch (err) {
      // Seamless Online Web Mode (GitHub Pages): Try Gemini Native TTS if API key exists, otherwise start Expressive Live Beat Player!
      if (err instanceof StaticHostTtsError) {
        if (geminiKey.trim()) {
          try {
            setProgress({
              percent: 45,
              label: 'Đang tạo giọng đọc cảm xúc bằng Gemini 2.5 Native TTS...',
            });
            const gemRes = await synthesizeGeminiNativeTts(textToRead, {
              ...voiceConfig,
              geminiApiKey: geminiKey,
            });
            setAudioResult({
              url: gemRes.audioUrl,
              blob: gemRes.audioBlob,
              durationSec: gemRes.durationSec,
              engine: gemRes.engine,
              label: `Gemini-TTS-${doc?.title || 'FlipBook'}`,
            });
            setTimeout(() => audioRef.current?.play().catch(() => {}), 140);
            return;
          } catch {
            // Fall through cleanly to free Live Beat Player
          }
        }
        const beats = parseExpressiveBeats(textToRead.slice(0, 5000)).map((b) => ({
          text: b.text,
          gender: voiceConfig.personalVoice
            ? voiceConfig.personalVoice.detectedGender
            : voiceConfig.gender,
          rateMultiplier: b.rateMultiplier,
          pitchDeltaHz: b.pitchDeltaHz,
          pauseAfterMs: b.pauseAfterMs,
        }));
        onlineControllerRef.current = playExpressiveOnlineBeats({
          beats,
          config: voiceConfig,
          onBeatChange: (index, total, label) =>
            setLivePlayState({ index, total, label }),
          onDone: () => setLivePlayState(null),
        });
        return;
      }
      setError(
        err instanceof Error ? err.message : 'Không thể tạo giọng đọc lúc này.'
      );
    } finally {
      setProgress(null);
    }
  };

  const handleGeneratePodcastScript = async () => {
    const srcText = activeText.trim();
    if (!srcText) {
      setError('Vui lòng mở tài liệu hoặc dán văn bản trước khi tạo kịch bản Podcast.');
      return;
    }
    if (geminiKey.trim()) localStorage.setItem('fb_gemini_key', geminiKey.trim());

    setError(null);
    setProgress({ percent: 30, label: 'AI đang biên soạn kịch bản Podcast 2 MC...' });
    try {
      const turns = await generatePodcastScript({
        title: doc?.title || 'Chủ đề của bạn',
        sourceText: srcText,
        doc: textSource === 'custom' ? null : doc,
        langCode: voiceConfig.langCode,
        podcastTone,
        geminiApiKey: geminiKey,
      });
      setPodcastTurns(turns);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không thể tạo kịch bản Podcast.'
      );
    } finally {
      setProgress(null);
    }
  };

  const handleRenderPodcastAudio = async () => {
    if (onCheckQuota && !onCheckQuota('voice')) return;
    let turnsToUse = podcastTurns;
    if (turnsToUse.length === 0) {
      const srcText = activeText.trim();
      if (!srcText) {
        setError('Cần có nội dung tài liệu hoặc văn bản để tạo Podcast.');
        return;
      }
      setProgress({ percent: 10, label: 'Đang tự động biên kịch Podcast 2 MC...' });
      turnsToUse = await generatePodcastScript({
        title: doc?.title || 'Podcast AI',
        sourceText: srcText,
        doc: textSource === 'custom' ? null : doc,
        langCode: voiceConfig.langCode,
        podcastTone,
        geminiApiKey: geminiKey,
      });
      setPodcastTurns(turnsToUse);
    }

    stopOnlineLivePlayer();
    setError(null);
    try {
      if (audioResult?.url) URL.revokeObjectURL(audioResult.url);
      const res = await synthesizePodcastAudio(
        turnsToUse,
        voiceConfig,
        (percent, label) => setProgress({ percent, label })
      );
      setAudioResult({
        url: res.audioUrl,
        blob: res.audioBlob,
        durationSec: res.durationSec,
        engine: res.engine,
        label: `Podcast-AI-${doc?.title || 'FlipBook'}`,
      });
      setTimeout(() => {
        audioRef.current?.play().catch(() => {});
      }, 140);
    } catch (err) {
      if (err instanceof StaticHostTtsError) {
        const podcastBeats = turnsToUse.map((t) => {
          const parsed = parseExpressiveBeats(t.text);
          return {
            text: parsed.map((b) => b.text).join(' '),
            gender: t.gender,
            rateMultiplier: parsed[0]?.rateMultiplier ?? 1.04,
            pitchDeltaHz: parsed[0]?.pitchDeltaHz ?? 0,
            pauseAfterMs: 320,
            speakerName: t.speakerName,
          };
        });
        onlineControllerRef.current = playExpressiveOnlineBeats({
          beats: podcastBeats,
          config: voiceConfig,
          onBeatChange: (index, total, label) =>
            setLivePlayState({ index, total, label }),
          onDone: () => setLivePlayState(null),
        });
        return;
      }
      setError(
        err instanceof Error ? err.message : 'Lỗi khi thu âm Podcast.'
      );
    } finally {
      setProgress(null);
    }
  };

  const handleBrowserQuickSpeak = () => {
    if (browserSpeaking || livePlayState) {
      stopOnlineLivePlayer();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setBrowserSpeaking(false);
      return;
    }
    const raw = activeText.trim();
    if (!raw) {
      setError('Không có văn bản để đọc.');
      return;
    }
    const beats = parseExpressiveBeats(raw.slice(0, 4500)).map((b) => ({
      text: b.text,
      gender: voiceConfig.personalVoice
        ? voiceConfig.personalVoice.detectedGender
        : voiceConfig.gender,
      rateMultiplier: b.rateMultiplier,
      pitchDeltaHz: b.pitchDeltaHz,
      pauseAfterMs: b.pauseAfterMs,
    }));
    setBrowserSpeaking(true);
    onlineControllerRef.current = playExpressiveOnlineBeats({
      beats,
      config: voiceConfig,
      onBeatChange: (index, total, label) =>
        setLivePlayState({ index, total, label }),
      onDone: () => {
        setLivePlayState(null);
        setBrowserSpeaking(false);
      },
    });
  };

  const handleDownloadAudio = () => {
    if (!audioResult) return;
    const safeName =
      audioResult.label.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'audio';
    downloadBlob(audioResult.blob, `${safeName}.wav`);
  };

  const formatSec = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  const engineLabel = (eng: string) => {
    if (eng.startsWith('fpt-ai-'))
      return `FPT.AI 3 Miền Chính Gốc (${eng.replace('fpt-ai-', '')})`;
    if (eng.includes('gemini-native-tts')) return 'Gemini 2.5 Native Expressive TTS';
    if (eng.includes('elevenlabs')) return 'ElevenLabs Instant Voice Clone';
    if (eng.includes('local-voice-clone'))
      return 'Local Open-Source Voice Clone (VieNeu-TTS / F5-TTS / Fish-Speech)';
    if (eng.includes('edge-neural+personal-match'))
      return 'Microsoft Edge Neural TTS + Khớp Âm Sắc Giọng Cá Nhân';
    if (eng.includes('edge-neural'))
      return 'Microsoft Edge Neural TTS (Hoài My / Nam Minh — Chuẩn Phòng Thu)';
    return 'Google Neural TTS + Studio Vocal Shaper';
  };

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-7">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
              <Headphones className="h-3.5 w-3.5" />
              Microsoft Edge Neural TTS • Tối Ưu Cảm Xúc • Nhân Bản Giọng Cá Nhân
            </div>
            <h1 className="mt-2 text-2xl font-bold text-white">
              Đọc Nội Dung Truyền Cảm, Podcast AI & Giọng Nói Cá Nhân
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Dùng giọng Neural thật (<strong>vi-VN-HoaiMyNeural</strong> /{' '}
              <strong>vi-VN-NamMinhNeural</strong>) với ngắt nghỉ & nhấn nhả cảm xúc theo từng
              câu, kèm tải giọng cá nhân (tương thích <strong>VieNeu-TTS</strong>,{' '}
              <strong>Fish-Speech</strong>, <strong>F5-TTS</strong> & ElevenLabs).
            </p>
          </div>

          {/* 3 Studio Tabs: Reader / Podcast / Personal Voice Clone */}
          <div className="flex flex-wrap rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs">
            <button
              onClick={() => setStudioMode('reader')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
                studioMode === 'reader'
                  ? 'bg-rose-500 text-white shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Volume2 className="h-4 w-4" />
              Đọc Cảm Xúc
            </button>
            <button
              onClick={() => setStudioMode('podcast')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
                studioMode === 'podcast'
                  ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Radio className="h-4 w-4" />
              Podcast AI 2 MC
            </button>
            <button
              onClick={() => setStudioMode('clone')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
                studioMode === 'clone'
                  ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white font-bold shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              Giọng Cá Nhân ({personalVoices.length})
            </button>
          </div>
        </div>

        {/* Main 2-Column Studio Grid */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* LEFT 2 COLUMNS */}
          <div className="space-y-4 lg:col-span-2">
            {/* PERSONAL VOICE CLONING STUDIO PANEL (when in 'clone' mode) */}
            {studioMode === 'clone' && (
              <div className="space-y-4 rounded-2xl border border-fuchsia-500/35 bg-slate-900/85 p-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-fuchsia-300">
                      <UserCheck className="h-4 w-4" />
                      Tải Giọng Nói Cá Nhân Lên Để AI Đọc Bằng Giọng Của Bạn
                    </h2>
                    <p className="mt-1 text-slate-400">
                      Tải lên đoạn ghi âm giọng nói của bạn (6–25 giây rõ ràng, ít tạp âm)
                      hoặc thu trực tiếp bằng Micro. Hệ thống tự phân tích cao độ F0, lưu cục bộ
                      và sẵn sàng đọc mọi tài liệu.
                    </p>
                  </div>
                </div>

                {/* Upload or Record Personal Voice */}
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-slate-400">Tên mẫu giọng cá nhân</label>
                    <input
                      type="text"
                      value={newVoiceName}
                      onChange={(e) => setNewVoiceName(e.target.value)}
                      placeholder="VD: Giọng đọc của Minh"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-fuchsia-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">
                      Câu bạn nói trong bản ghi (tùy chọn cho F5-TTS/VieNeu-TTS)
                    </label>
                    <input
                      type="text"
                      value={newVoiceTranscript}
                      onChange={(e) => setNewVoiceTranscript(e.target.value)}
                      placeholder="VD: Xin chào, tôi đang ghi âm mẫu giọng đọc..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-fuchsia-400"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button
                      onClick={() => voiceUploadRef.current?.click()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-fuchsia-500 px-4 py-2.5 font-bold text-white transition hover:bg-fuchsia-400"
                    >
                      <Upload className="h-4 w-4" />
                      Tải File Ghi Âm Giọng (.MP3 / .WAV / .M4A)
                    </button>
                    <input
                      ref={voiceUploadRef}
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) processPersonalVoiceBlob(f, f.name.replace(/\.[^.]+$/, ''));
                        e.target.value = '';
                      }}
                    />

                    <button
                      onClick={handleToggleMicRecord}
                      className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-2.5 font-bold transition ${
                        isRecording
                          ? 'animate-pulse border-rose-400 bg-rose-500 text-white'
                          : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-fuchsia-400'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <MicOff className="h-4 w-4" />
                          Dừng ghi âm ({recordSeconds}s)
                        </>
                      ) : (
                        <>
                          <Mic className="h-4 w-4 text-fuchsia-400" />
                          Ghi Âm Trực Tiếp Bằng Micro
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {voiceStatusMsg && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{voiceStatusMsg}</span>
                  </div>
                )}

                {/* Saved Personal Voices List */}
                {personalVoices.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-300">
                      Mẫu giọng cá nhân đã lưu ({personalVoices.length})
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {personalVoices.map((pv) => {
                        const active = voiceConfig.personalVoice?.id === pv.id;
                        return (
                          <div
                            key={pv.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition ${
                              active
                                ? 'border-fuchsia-400 bg-fuchsia-500/15'
                                : 'border-slate-800 bg-slate-950/60'
                            }`}
                          >
                            <button
                              onClick={() =>
                                setVoiceConfig((prev) => ({
                                  ...prev,
                                  personalVoice: active ? null : pv,
                                  gender: pv.detectedGender,
                                }))
                              }
                              className="min-w-0 flex-1 text-left"
                            >
                              <p className="truncate font-bold text-white">{pv.name}</p>
                              <p className="text-[10px] text-slate-400">
                                {pv.durationSec.toFixed(1)}s • {pv.pitchHz}Hz •{' '}
                                {pv.detectedGender === 'male' ? 'Nam' : 'Nữ'}
                              </p>
                            </button>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                active
                                  ? 'bg-fuchsia-500 text-white'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {active ? 'Đang dùng' : 'Chọn'}
                            </span>
                            <button
                              onClick={async () => {
                                await deletePersonalVoice(pv.id);
                                const next = await listPersonalVoices();
                                setPersonalVoices(next);
                                if (active) {
                                  setVoiceConfig((prev) => ({
                                    ...prev,
                                    personalVoice: null,
                                  }));
                                }
                              }}
                              className="p-1 text-slate-500 hover:text-rose-400"
                              title="Xóa mẫu giọng"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Clone Engine Mode Selector */}
                <div className="space-y-2.5 border-t border-slate-800 pt-4">
                  <p className="font-semibold text-slate-300">
                    Động cơ nhân bản giọng nói cá nhân
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        {
                          id: 'acoustic-match',
                          title: 'Khớp Âm Sắc (Miễn phí ngay)',
                          desc: 'Dùng Edge Neural + khớp F0 Hz & EQ theo giọng bạn',
                        },
                        {
                          id: 'local-server',
                          title: 'VieNeu-TTS / F5-TTS Cục Bộ',
                          desc: 'Nhân bản 99% miễn phí qua repo GitHub chạy local',
                        },
                        {
                          id: 'elevenlabs',
                          title: 'ElevenLabs Instant Clone',
                          desc: 'Nhân bản giọng Việt cảm xúc cao qua API Key',
                        },
                      ] as Array<{ id: CloneBackendMode; title: string; desc: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() =>
                          setVoiceConfig({ ...voiceConfig, cloneBackend: m.id })
                        }
                        className={`rounded-xl border p-2.5 text-left transition ${
                          voiceConfig.cloneBackend === m.id
                            ? 'border-fuchsia-400 bg-fuchsia-500/15 text-white'
                            : 'border-slate-800 bg-slate-950/60 text-slate-400'
                        }`}
                      >
                        <p className="font-bold text-fuchsia-300">{m.title}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">{m.desc}</p>
                      </button>
                    ))}
                  </div>

                  {voiceConfig.cloneBackend === 'local-server' && (
                    <div className="flex items-center gap-2 rounded-xl bg-slate-950 p-2.5">
                      <Server className="h-4 w-4 shrink-0 text-fuchsia-400" />
                      <input
                        type="text"
                        value={voiceConfig.cloneServerUrl || ''}
                        onChange={(e) =>
                          setVoiceConfig({
                            ...voiceConfig,
                            cloneServerUrl: e.target.value,
                          })
                        }
                        placeholder="URL API cục bộ (VD: http://127.0.0.1:7860/api/tts)"
                        className="w-full bg-transparent text-white outline-none"
                      />
                    </div>
                  )}

                  {voiceConfig.cloneBackend === 'elevenlabs' && (
                    <div className="flex items-center gap-2 rounded-xl bg-slate-950 p-2.5">
                      <KeyRound className="h-4 w-4 shrink-0 text-amber-400" />
                      <input
                        type="password"
                        value={voiceConfig.elevenLabsApiKey || ''}
                        onChange={(e) =>
                          setVoiceConfig({
                            ...voiceConfig,
                            elevenLabsApiKey: e.target.value,
                          })
                        }
                        placeholder="Dán ElevenLabs API Key (sk_...) — chỉ lưu cục bộ"
                        className="w-full bg-transparent text-white outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TEXT SOURCE & EXPRESSIVE SPEECH OPTIMIZER CARD */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => setTextSource('doc')}
                    disabled={!doc}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition disabled:opacity-40 ${
                      textSource === 'doc'
                        ? 'border border-rose-500/40 bg-rose-500/20 text-rose-300'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Nội dung sách
                  </button>
                  <button
                    onClick={() => setTextSource('summary')}
                    disabled={!doc}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition disabled:opacity-40 ${
                      textSource === 'summary'
                        ? 'border border-indigo-500/40 bg-indigo-500/20 text-indigo-300'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Bản tóm tắt
                  </button>
                  <button
                    onClick={() => setTextSource('custom')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                      textSource === 'custom'
                        ? 'border border-amber-500/40 bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Văn bản tùy chỉnh
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {textSource === 'doc' && doc && (
                    <select
                      value={selectedPageIdx}
                      onChange={(e) => setSelectedPageIdx(Number(e.target.value))}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                    >
                      <option value={-1}>Cả sách ({doc.pages.length} trang)</option>
                      {doc.pages.map((p, idx) => (
                        <option key={p.id} value={idx}>
                          Trang {p.pageNumber}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    onClick={handlePasteClipboard}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-300 hover:border-amber-400 hover:text-white"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Dán Clipboard
                  </button>
                </div>
              </div>

              {/* EXPRESSIVE SPEECH OPTIMIZER ACTION BAR */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-slate-950 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-amber-300">
                    Biên tập cảm xúc giọng đọc:
                  </span>
                  <select
                    value={expressionPreset}
                    onChange={(e) =>
                      setExpressionPreset(e.target.value as ExpressionPreset)
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none focus:border-amber-400"
                  >
                    {EXPRESSION_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  onClick={handleOptimizeTextForSpeech}
                  disabled={optimizing || Boolean(progress)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-3.5 py-2 font-bold text-slate-950 shadow-md shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {optimizing
                    ? 'Đang tối ưu nhịp cảm xúc...'
                    : '✨ Tối Ưu Giọng Đọc Cảm Xúc'}
                </button>
              </div>

              {optimizeNote && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{optimizeNote}</span>
                </div>
              )}

              {/* Quick Expression & English Code-Switching Tag Pills */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Chèn thẻ cảm xúc / ngoại ngữ:</span>
                {[
                  { tag: '[hào hứng]', label: '✨ Hào hứng' },
                  { tag: '[nhấn mạnh]', label: '🎯 Nhấn mạnh' },
                  { tag: '[cười nhẹ]', label: '😊 Cười nhẹ' },
                  { tag: '[trầm lắng]', label: '🌙 Trầm lắng' },
                  { tag: '[nghỉ]', label: '⏸ Ngắt nghỉ' },
                  { tag: '[en: ...]', label: '🇬🇧 Bọc tiếng Anh [en:]' },
                ].map((item) => (
                  <button
                    key={item.tag}
                    onClick={() => insertExpressionTag(item.tag)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                      item.tag === '[en: ...]'
                        ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:border-cyan-300'
                        : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-amber-400 hover:text-amber-300'
                    }`}
                    title={
                      item.tag === '[en: ...]'
                        ? 'Bôi đen từ tiếng Anh trong ô rồi bấm để đọc chuẩn phát âm tiếng Anh bản xứ'
                        : undefined
                    }
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  onClick={handleAutoTagEnglish}
                  className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  title="Tự động nhận diện các từ tiếng Anh (StPageFlip, pdf-lib, FlipBook Studio Pro...) và gắn thẻ [en: ...]"
                >
                  ⚡ Tự gắn [en:] từ Tiếng Anh
                </button>
              </div>

              {/* Main Editable Script Box */}
              <div className="mt-2.5">
                <textarea
                  ref={scriptTextareaRef}
                  rows={studioMode === 'podcast' ? 5 : 8}
                  value={activeText}
                  onChange={(e) => {
                    setTextSource('custom');
                    setCustomText(e.target.value);
                  }}
                  placeholder="Dán văn bản hoặc bấm '✨ Tối Ưu Giọng Đọc Cảm Xúc' để hệ thống tự ngắt nghỉ, nhấn nhả tự nhiên như người thật..."
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-100 outline-none focus:border-rose-400"
                />
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {activeText.trim().split(/\s+/).filter(Boolean).length} từ •{' '}
                    {activeText.length} ký tự
                  </span>
                  {textSource === 'custom' && customText && (
                    <button
                      onClick={() => setCustomText('')}
                      className="text-rose-400 hover:underline"
                    >
                      Xóa trắng
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* PODCAST SCRIPT STUDIO PANEL */}
            {studioMode === 'podcast' && (
              <div className="rounded-2xl border border-amber-500/30 bg-slate-900/85 p-5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-sm font-bold text-amber-300">
                      <Radio className="h-4 w-4" />
                      Biên Kịch & Thu Âm Podcast Đối Thoại 2 MC (Nam - Nữ)
                    </h2>
                    <p className="mt-0.5 text-slate-400">
                      MC Minh Anh (Hoài My Neural) & MC Hoàng Nam (Nam Minh Neural) đối thoại
                      tự nhiên giàu cảm xúc.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={podcastTone}
                      onChange={(e) =>
                        setPodcastTone(
                          e.target.value as
                            | 'deep-dive'
                            | 'quick-summary'
                            | 'casual-chat'
                        )
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                    >
                      <option value="deep-dive">Phân tích chuyên sâu</option>
                      <option value="quick-summary">Tóm tắt nhanh 2 phút</option>
                      <option value="casual-chat">Trò chuyện thân mật dí dỏm</option>
                    </select>

                    <button
                      onClick={handleGeneratePodcastScript}
                      disabled={Boolean(progress)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Tạo Kịch Bản AI
                    </button>
                  </div>
                </div>

                <div className="mt-3 relative">
                  <KeyRound className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="password"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="(Tùy chọn) Gemini API Key để viết kịch bản Podcast & tối ưu cảm xúc sâu hơn — để trống vẫn chạy miễn phí!"
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 py-1.5 pl-8 pr-3 text-[11px] text-slate-200 outline-none focus:border-amber-500"
                  />
                </div>

                {podcastTurns.length > 0 && (
                  <div className="mt-4 max-h-72 space-y-2.5 overflow-y-auto pr-1">
                    {podcastTurns.map((turn, idx) => (
                      <div
                        key={turn.id}
                        className={`rounded-xl border p-3 ${
                          turn.speaker === 'hostA'
                            ? 'border-rose-500/30 bg-rose-950/20'
                            : 'border-sky-500/30 bg-sky-950/20'
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span
                            className={`text-[11px] font-bold ${
                              turn.speaker === 'hostA'
                                ? 'text-rose-300'
                                : 'text-sky-300'
                            }`}
                          >
                            #{idx + 1} • {turn.speakerName}
                          </span>
                          <button
                            onClick={() =>
                              setPodcastTurns((prev) =>
                                prev.filter((t) => t.id !== turn.id)
                              )
                            }
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={turn.text}
                          onChange={(e) =>
                            setPodcastTurns((prev) =>
                              prev.map((t) =>
                                t.id === turn.id ? { ...t, text: e.target.value } : t
                              )
                            )
                          }
                          className="w-full rounded-lg border border-slate-800 bg-slate-950/80 p-2 text-xs text-slate-200 outline-none focus:border-amber-400"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Progress / Error */}
            {progress && (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs">
                <div className="flex justify-between text-rose-200">
                  <span>{progress.label}</span>
                  <span className="font-bold">{progress.percent}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-rose-400 transition-all"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Live Expressive Online Playback Banner (GitHub Pages Zero-Error Mode) */}
            {livePlayState && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-bold text-emerald-300">
                    <Volume2 className="h-4 w-4 animate-pulse shrink-0" />
                    Đang phát trực tuyến cảm xúc — Đoạn {livePlayState.index} /{' '}
                    {livePlayState.total}
                  </p>
                  <p className="mt-1 truncate text-slate-300">{livePlayState.label}</p>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Mẹo: Trên web online, bạn có thể nhập Gemini API Key để xuất file .WAV hoặc
                    chạy bản local (npm run dev) để tải MP3/WAV bằng Edge Neural TTS.
                  </p>
                </div>
                <button
                  onClick={stopOnlineLivePlayer}
                  className="rounded-xl bg-rose-500 px-3.5 py-2 font-bold text-white hover:bg-rose-400"
                >
                  Dừng phát
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            {/* Audio Player & Download Card */}
            {audioResult && (
              <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/30 p-5 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        const el = audioRef.current;
                        if (!el) return;
                        if (el.paused) el.play();
                        else el.pause();
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400"
                    >
                      {isPlaying ? (
                        <Pause className="h-5 w-5" />
                      ) : (
                        <Play className="ml-0.5 h-5 w-5" />
                      )}
                    </button>
                    <div>
                      <p className="flex items-center gap-2 text-sm font-bold text-white">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        Âm thanh đã sẵn sàng ({formatSec(audioResult.durationSec)})
                      </p>
                      <p className="text-[11px] text-emerald-300/90">
                        Động cơ: {engineLabel(audioResult.engine)}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={handleDownloadAudio}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                  >
                    <Download className="h-4 w-4" />
                    Tải File Đọc Về (.WAV)
                  </button>
                </div>

                <audio
                  ref={audioRef}
                  src={audioResult.url}
                  controls
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  className="mt-4 w-full"
                />
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Voice Settings */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/85 p-5 text-xs">
            <h2 className="flex items-center gap-2 text-sm font-bold text-rose-300">
              <Mic className="h-4 w-4" />
              Cấu Hình Giọng Đọc Tự Nhiên
            </h2>

            {/* Active Personal Voice Banner */}
            {voiceConfig.personalVoice && (
              <div className="flex items-center justify-between rounded-xl border border-fuchsia-500/50 bg-fuchsia-500/15 p-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase text-fuchsia-300">
                    Đang dùng Giọng Cá Nhân
                  </p>
                  <p className="truncate font-bold text-white">
                    {voiceConfig.personalVoice.name} ({voiceConfig.personalVoice.pitchHz}Hz)
                  </p>
                </div>
                <button
                  onClick={() =>
                    setVoiceConfig({ ...voiceConfig, personalVoice: null })
                  }
                  className="rounded-lg bg-slate-900 px-2 py-1 text-[10px] text-slate-300 hover:text-white"
                >
                  Tắt
                </button>
              </div>
            )}

            {/* Language */}
            <div>
              <label className="mb-1.5 block font-semibold text-slate-300">
                Ngôn ngữ đọc (10+ thứ tiếng)
              </label>
              <select
                value={voiceConfig.langCode}
                onChange={(e) =>
                  setVoiceConfig({ ...voiceConfig, langCode: e.target.value })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 outline-none focus:border-rose-400"
              >
                {TTS_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Gender */}
            <div>
              <label className="mb-1.5 block font-semibold text-slate-300">
                Giọng Neural (Nam / Nữ)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'female', label: 'Nữ (Hoài My Neural)' },
                    { id: 'male', label: 'Nam (Nam Minh Neural)' },
                  ] as Array<{ id: VoiceGender; label: string }>
                ).map((g) => (
                  <button
                    key={g.id}
                    onClick={() =>
                      setVoiceConfig({
                        ...voiceConfig,
                        gender: g.id,
                        personalVoice: null,
                      })
                    }
                    className={`rounded-xl border py-2 font-semibold transition ${
                      !voiceConfig.personalVoice && voiceConfig.gender === g.id
                        ? 'border-rose-400 bg-rose-500/20 text-white'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-white'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Vietnamese Regional Tone + Genuine 3-Region FPT.AI / VieNeu-TTS */}
            {voiceConfig.langCode === 'vi' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-slate-300">
                    Giọng vùng miền (Bắc • Trung • Nam)
                  </label>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      voiceConfig.fptApiKey?.trim()
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {voiceConfig.fptApiKey?.trim()
                      ? 'FPT.AI 3 Miền Thật'
                      : 'EQ Chuẩn (Nhập key để mở 3 miền thật)'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {VIETNAM_REGIONS.map((reg) => {
                    const fptVoice =
                      FPT_REGIONAL_VOICES[reg.id as VietnamRegion][voiceConfig.gender];
                    return (
                      <button
                        key={reg.id}
                        onClick={() =>
                          setVoiceConfig({
                            ...voiceConfig,
                            region: reg.id as VietnamRegion,
                          })
                        }
                        className={`w-full rounded-xl border p-2 text-left transition ${
                          voiceConfig.region === reg.id
                            ? 'border-amber-400 bg-amber-500/15 text-white'
                            : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <p className="font-semibold text-amber-300">{reg.label}</p>
                          <span className="text-[9px] text-cyan-300">
                            {fptVoice.label.split(' (')[0]}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400">{reg.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {/* Optional Free FPT.AI API Key for 100% Native 3-Region Accents */}
                <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-2.5">
                  <label className="mb-1 flex items-center justify-between text-[10px] font-semibold text-cyan-300">
                    <span>FPT.AI API Key (Free 100k ký tự/tháng — Giọng 3 miền thật)</span>
                    <a
                      href="https://console.fpt.ai/"
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:text-white"
                    >
                      Lấy key free ↗
                    </a>
                  </label>
                  <input
                    type="password"
                    value={voiceConfig.fptApiKey || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVoiceConfig({ ...voiceConfig, fptApiKey: val });
                      localStorage.setItem('fb_fpt_key', val.trim());
                    }}
                    placeholder="Dán FPT.AI Key để mở giọng Ban Mai / Mỹ An / Lan Nhi thật..."
                    className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <p className="mt-1 text-[9.5px] leading-snug text-slate-400">
                    Gợi ý GitHub mã nguồn mở 3 miền chạy offline:{' '}
                    <a
                      href="https://github.com/pnnbao97/VieNeu-TTS"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-fuchsia-300 underline"
                    >
                      pnnbao97/VieNeu-TTS
                    </a>{' '}
                    (kết nối trong tab Giọng Cá Nhân).
                  </p>
                </div>
              </div>
            )}

            {/* Reading Style */}
            <div>
              <label className="mb-1.5 block font-semibold text-slate-300">
                Phong cách diễn cảm
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {READING_STYLES.map((st) => (
                  <button
                    key={st.id}
                    onClick={() =>
                      setVoiceConfig({
                        ...voiceConfig,
                        style: st.id as ReadingStyle,
                      })
                    }
                    className={`rounded-xl border p-2 text-left transition ${
                      voiceConfig.style === st.id
                        ? 'border-rose-400 bg-rose-500/15 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200'
                    }`}
                    title={st.desc}
                  >
                    <p className="font-semibold text-[11px]">{st.label}</p>
                    <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-500">
                      {st.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Speed & Pitch sliders */}
            <div className="space-y-3 border-t border-slate-800 pt-3">
              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Tốc độ đọc (mặc định 1.12x tự nhiên)</span>
                  <span className="font-bold text-rose-300">
                    {voiceConfig.speed.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.85}
                  max={1.45}
                  step={0.05}
                  value={voiceConfig.speed}
                  onChange={(e) =>
                    setVoiceConfig({
                      ...voiceConfig,
                      speed: Number(e.target.value),
                    })
                  }
                  className="w-full accent-rose-500"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-slate-300">
                  <span>Cao độ giọng (Pitch)</span>
                  <span className="font-bold text-rose-300">
                    {voiceConfig.pitchShift > 0
                      ? `+${voiceConfig.pitchShift}`
                      : voiceConfig.pitchShift}{' '}
                    st
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={0.5}
                  value={voiceConfig.pitchShift}
                  onChange={(e) =>
                    setVoiceConfig({
                      ...voiceConfig,
                      pitchShift: Number(e.target.value),
                    })
                  }
                  className="w-full accent-rose-500"
                />
              </div>
            </div>

            {/* Primary Action Button */}
            <div className="space-y-2 pt-1">
              {studioMode === 'podcast' ? (
                <button
                  onClick={handleRenderPodcastAudio}
                  disabled={Boolean(progress)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110 disabled:opacity-50"
                >
                  <Radio className="h-4 w-4" />
                  {progress ? 'Đang thu âm Podcast...' : 'Thu Âm Podcast 2 MC & Tải Về'}
                </button>
              ) : (
                <button
                  onClick={handleGenerateSpeech}
                  disabled={Boolean(progress)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-orange-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-rose-500/20 transition hover:brightness-110 disabled:opacity-50"
                >
                  <Volume2 className="h-4 w-4" />
                  {progress
                    ? 'Đang tạo giọng đọc...'
                    : voiceConfig.personalVoice
                      ? `Đọc Bằng "${voiceConfig.personalVoice.name}"`
                      : 'Tạo Giọng Đọc Truyền Cảm & Nghe'}
                </button>
              )}

              <button
                onClick={handleBrowserQuickSpeak}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  browserSpeaking
                    ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                    : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                {browserSpeaking
                  ? 'Dừng Đọc Nhanh Trình Duyệt'
                  : 'Đọc Nhanh Trình Duyệt (Chạy cả Offline/Web tĩnh)'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
