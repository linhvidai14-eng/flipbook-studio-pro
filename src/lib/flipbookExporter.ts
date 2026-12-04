import JSZip from 'jszip';
import pageFlipBrowserCode from 'page-flip/dist/js/page-flip.browser.js?raw';
import type {
  BookDocument,
  DeskTheme,
  FitMode,
  FlipbookSettings,
  FlipbookStyle,
} from '../types';
import { dataUrlToBytes, downloadBlob, loadImageElement } from './pdfEngine';

export interface FlipbookExportOptions {
  title: string;
  author: string;
  quality: number; // 0.55..0.94
  maxWidth: number; // 900..1800
  theme: DeskTheme;
  style: FlipbookStyle;
  fitMode: FitMode;
  showCover: boolean;
  soundEnabled: boolean;
  flippingTime: number;
  pageIds?: string[]; // Optional filtered & reordered list of page IDs
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getThemeBackgroundCss(theme: DeskTheme): {
  bg: string;
  fallbackBg: string;
  barBg: string;
  text: string;
  muted: string;
} {
  switch (theme) {
    case 'warm':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #3f2e21 0%, #261a12 65%, #160e09 100%)',
        fallbackBg: '#261a12',
        barBg: 'rgba(22, 14, 9, 0.90)',
        text: '#fef3c7',
        muted: '#d6bc98',
      };
    case 'light':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #f8fafc 0%, #e2e8f0 70%, #cbd5e1 100%)',
        fallbackBg: '#e2e8f0',
        barBg: 'rgba(255, 255, 255, 0.94)',
        text: '#0f172a',
        muted: '#475569',
      };
    case 'emerald':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #0f2e2a 0%, #081c1a 68%, #030e0d 100%)',
        fallbackBg: '#081c1a',
        barBg: 'rgba(3, 14, 13, 0.90)',
        text: '#ecfdf5',
        muted: '#6ee7b7',
      };
    default:
      return {
        bg: 'radial-gradient(circle at 50% 42%, #1e293b 0%, #0f172a 65%, #020617 100%)',
        fallbackBg: '#0f172a',
        barBg: 'rgba(15, 23, 42, 0.92)',
        text: '#f8fafc',
        muted: '#94a3b8',
      };
  }
}

async function optimizePageImage(
  imageUrl: string,
  maxWidth: number,
  quality: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageElement(imageUrl);
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (w > maxWidth) {
    const ratio = maxWidth / w;
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width: w,
    height: h,
  };
}

function buildFlipbookHtmlShell(params: {
  title: string;
  author: string;
  pageSources: string[];
  aspectWidth: number;
  aspectHeight: number;
  options: FlipbookExportOptions;
  inlineScript: string | null;
}): string {
  const { title, author, pageSources, aspectWidth, aspectHeight, options, inlineScript } =
    params;
  const themeStyle = getThemeBackgroundCss(options.theme);
  const safeScript = inlineScript
    ? `<script>\n${inlineScript.replace(/<\/script>/gi, '<\\/script>')}\n</script>`
    : `<script src="./js/page-flip.browser.js"></script>`;

  const pagesJson = JSON.stringify(pageSources).replace(/<\/script>/gi, '<\\/script>');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=3.0, viewport-fit=cover" />
  <title>${escapeHtml(title)} — Sách Lật Trang Chuyên Nghiệp</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100%; height: 100%; height: 100dvh; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: ${themeStyle.fallbackBg};
      background-image: ${themeStyle.bg};
      color: ${themeStyle.text};
      display: flex; flex-direction: column;
      touch-action: manipulation;
    }
    header {
      min-height: 50px; padding: 6px 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid rgba(148,163,184,0.16); z-index: 30; flex-shrink: 0;
    }
    .brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex-shrink: 1; }
    .brand-dot {
      width: 26px; height: 26px; border-radius: 7px;
      background: linear-gradient(135deg, #f59e0b, #ea580c);
      display: flex; align-items: center; justify-content: center; font-weight: 800; color: #0f172a; font-size: 13px;
      flex-shrink: 0;
    }
    .brand-title { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; }
    .brand-author { font-size: 11px; color: ${themeStyle.muted}; white-space: nowrap; }
    .mode-pills {
      display: flex; align-items: center; gap: 4px; padding: 3px; border-radius: 10px;
      background: rgba(2, 6, 23, 0.45); border: 1px solid rgba(148,163,184,0.18);
      overflow-x: auto; max-width: 100%; scrollbar-width: none;
    }
    .mode-pills::-webkit-scrollbar { display: none; }
    .pill-btn {
      height: 28px; padding: 0 9px; border-radius: 7px; border: none; background: transparent;
      color: ${themeStyle.muted}; font-size: 11px; font-weight: 600; cursor: pointer; transition: all 0.16s;
      white-space: nowrap; flex-shrink: 0;
    }
    .pill-btn:hover { color: ${themeStyle.text}; }
    .pill-btn.active { background: #f59e0b; color: #0f172a; }
    .header-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    main {
      flex: 1; min-height: 0; width: 100%; position: relative;
      display: flex; align-items: center; justify-content: center;
      overflow: hidden; padding: 12px 52px;
    }
    main.scrollable { overflow: auto; }
    #zoom-stage {
      transition: transform 0.2s ease;
      display: flex; align-items: center; justify-content: center;
      transform-origin: center center;
      width: 100%; height: 100%;
    }
    #book-host {
      display: flex; align-items: center; justify-content: center;
      /* NOTE: Never use CSS filter:drop-shadow on #book-host because iOS Zalo WebKit turns child <canvas> black at (0,0)! */
    }
    #book-host .stf__wrapper {
      box-shadow: 0 20px 44px rgba(0, 0, 0, 0.5);
    }
    /* Pure Hardware-Accelerated Mobile / iOS Zalo WebView Reader (100% immune to WKWebView canvas black-box bug!) */
    #mobile-stage {
      display: none; width: 100%; height: 100%; align-items: center; justify-content: center;
      position: relative; perspective: 1400px; overflow: hidden; touch-action: pan-y;
    }
    #mobile-stage.active { display: flex; }
    .mob-sheet {
      display: flex; align-items: center; justify-content: center; gap: 2px;
      max-width: 100%; max-height: 100%;
      transition: transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.24s ease;
      transform-style: preserve-3d; will-change: transform, opacity;
    }
    .mob-sheet.turning-next { transform: rotateY(-22deg) translateX(-28px) scale(0.96); opacity: 0.35; }
    .mob-sheet.turning-prev { transform: rotateY(22deg) translateX(28px) scale(0.96); opacity: 0.35; }
    .mob-page-box {
      background: #ffffff; border-radius: 6px; overflow: hidden; position: relative;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.48); display: flex; align-items: center; justify-content: center;
    }
    .mob-page-box img {
      display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; background: #fff;
    }
    .book-page {
      background: #ffffff; overflow: hidden; position: relative; user-select: none;
      box-shadow: inset 0 0 22px rgba(0,0,0,0.08);
    }
    .book-page.--left { box-shadow: inset -12px 0 22px -10px rgba(0,0,0,0.22); }
    .book-page.--right { box-shadow: inset 12px 0 22px -10px rgba(0,0,0,0.20); }
    .book-page img {
      width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none; background: #fff;
    }
    .page-badge {
      position: absolute; bottom: 6px; right: 8px; font-size: 10px;
      background: rgba(15,23,42,0.58); color: #fff; padding: 2px 6px; border-radius: 999px;
      pointer-events: none;
    }
    /* Smooth Interactive 3D CoverFlow with Drag-to-Slide Physics */
    #coverflow-stage {
      display: none; width: 100%; height: 100%; position: relative;
      align-items: center; justify-content: center; perspective: 1500px;
      overflow: hidden; cursor: grab; user-select: none; touch-action: pan-y;
    }
    #coverflow-stage.active { display: flex; }
    #coverflow-stage.dragging { cursor: grabbing; }
    .cf-card {
      position: absolute; border-radius: 12px; overflow: hidden; background: #ffffff;
      box-shadow: 0 24px 52px rgba(0,0,0,0.55);
      transition: transform 0.48s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.38s ease, filter 0.38s ease;
      will-change: transform, opacity;
      user-select: none;
    }
    #coverflow-stage.dragging .cf-card {
      transition: none !important;
    }
    .cf-card img {
      display: block; max-height: 74dvh; max-width: 78vw; width: auto; height: auto;
      object-fit: contain; pointer-events: none; background: #fff;
    }
    .cf-hint {
      position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%);
      background: rgba(2,6,23,0.55); color: #cbd5e1; font-size: 11px;
      padding: 3px 10px; border-radius: 999px; pointer-events: none; white-space: nowrap;
    }
    .side-nav {
      position: absolute; top: 50%; transform: translateY(-50%);
      width: 40px; height: 58px; border-radius: 12px; border: 1px solid rgba(148,163,184,0.24);
      background: ${themeStyle.barBg}; color: ${themeStyle.text}; font-size: 24px; cursor: pointer;
      display: flex; align-items: center; justify-content: center; z-index: 25; transition: all 0.16s;
    }
    .side-nav:hover { background: #f59e0b; color: #0f172a; border-color: #f59e0b; }
    #btn-prev-side { left: 8px; }
    #btn-next-side { right: 8px; }
    footer {
      min-height: 52px; padding: 6px 12px; display: flex; align-items: center; justify-content: center; gap: 6px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      border-top: 1px solid rgba(148,163,184,0.16); z-index: 30; flex-wrap: wrap; flex-shrink: 0;
    }
    .ctrl-btn {
      height: 32px; padding: 0 9px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.22);
      background: rgba(148,163,184,0.12); color: ${themeStyle.text}; font-size: 12px; font-weight: 500;
      cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: all 0.16s; white-space: nowrap;
    }
    .ctrl-btn:hover { background: rgba(245,158,11,0.22); border-color: rgba(245,158,11,0.55); }
    .ctrl-btn.active { background: #f59e0b; color: #0f172a; border-color: #f59e0b; font-weight: 700; }
    .sep { width: 1px; height: 18px; background: rgba(148,163,184,0.22); margin: 0 2px; }
    .page-indicator { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 0 4px; }
    .page-indicator input {
      width: 44px; height: 28px; text-align: center; border-radius: 6px;
      border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.3); color: inherit; font-weight: 700;
    }
    /* Interactive Page Manager Drawer (Reorder + Delete + Re-Save HTML!) */
    #thumb-drawer {
      position: fixed; left: 0; right: 0; bottom: 52px; max-height: 215px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      border-top: 1px solid rgba(148,163,184,0.25);
      display: none; flex-direction: column; z-index: 28;
    }
    #thumb-drawer.open { display: flex; }
    .drawer-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 14px; border-bottom: 1px solid rgba(148,163,184,0.16); font-size: 11px;
    }
    .drawer-list {
      display: flex; align-items: center; gap: 10px; overflow-x: auto; padding: 10px 14px;
    }
    .thumb-card {
      flex-shrink: 0; width: 96px; border-radius: 8px; border: 2px solid rgba(148,163,184,0.2);
      background: rgba(15,23,42,0.75); overflow: hidden; display: flex; flex-direction: column;
      transition: transform 0.15s, border-color 0.15s;
    }
    .thumb-card.active { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245,158,11,0.35); }
    .thumb-card.drag-over { border-color: #38bdf8; transform: scale(1.05); }
    .thumb-img-wrap { position: relative; width: 100%; height: 96px; background: #fff; cursor: pointer; }
    .thumb-img-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none; }
    .thumb-num {
      position: absolute; top: 3px; left: 3px; background: rgba(0,0,0,0.78); color: #fff;
      font-size: 10px; font-weight: 700; padding: 1px 5px; border-radius: 4px;
    }
    .thumb-actions {
      display: flex; align-items: center; justify-content: space-between; padding: 3px 4px;
      background: rgba(2,6,23,0.7);
    }
    .thumb-act-btn {
      border: none; background: rgba(148,163,184,0.15); color: #e2e8f0; border-radius: 4px;
      width: 24px; height: 22px; font-size: 12px; cursor: pointer; display: inline-flex;
      align-items: center; justify-content: center;
    }
    .thumb-act-btn:hover { background: #f59e0b; color: #0f172a; }
    .thumb-act-btn.del:hover { background: #ef4444; color: #fff; }
    .thumb-act-btn:disabled { opacity: 0.25; cursor: not-allowed; }

    /* Mobile Portrait Responsive UI/UX */
    @media (max-width: 768px) {
      header { flex-wrap: wrap; padding: 6px 10px; gap: 6px; min-height: auto; }
      .brand-author, .hide-mobile { display: none !important; }
      .brand-title { max-width: 170px; font-size: 12px; }
      .mode-pills { order: 3; width: 100%; justify-content: flex-start; }
      main { padding: 8px 12px; }
      .side-nav { width: 32px; height: 48px; font-size: 20px; opacity: 0.82; }
      #btn-prev-side { left: 4px; }
      #btn-next-side { right: 4px; }
      footer { padding: 6px 8px; gap: 4px; }
      .ctrl-btn { height: 30px; padding: 0 7px; font-size: 11px; }
      .sep { display: none; }
      .cf-card img { max-height: 66dvh; max-width: 86vw; }
    }
    /* Mobile Landscape Compact Cinema Mode */
    @media (max-height: 500px) and (orientation: landscape) {
      header { padding: 3px 10px; min-height: 36px; flex-wrap: nowrap; }
      .brand-title, .brand-author { display: none; }
      .mode-pills { order: 0; width: auto; }
      .pill-btn { height: 24px; font-size: 10px; padding: 0 7px; }
      main { padding: 4px 40px; }
      footer { min-height: 38px; padding: 3px 8px; gap: 4px; }
      .ctrl-btn { height: 26px; padding: 0 6px; font-size: 10px; }
      .page-indicator input { height: 24px; width: 36px; font-size: 11px; }
      .cf-card img { max-height: 76dvh; max-width: 70vw; }
      #thumb-drawer { bottom: 38px; }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="brand-dot">F</div>
      <span class="brand-title">${escapeHtml(title)}</span>
      <span class="brand-author">— ${escapeHtml(author)}</span>
    </div>

    <div class="mode-pills" id="style-pills">
      <button class="pill-btn" data-style="book-hard" title="Sách gáy cứng 2 trang">📖 2 Trang (Bìa)</button>
      <button class="pill-btn" data-style="magazine-soft" title="Mở phẳng 2 trang">📰 2 Trang (Phẳng)</button>
      <button class="pill-btn" data-style="single-flip" title="Lật 1 trang">📄 1 Trang</button>
      <button class="pill-btn" data-style="cards-3d" title="Kéo trượt 3D CoverFlow">🎞 3D CoverFlow</button>
    </div>

    <div class="header-actions">
      <button class="ctrl-btn" id="btn-sound" title="Bật/tắt âm thanh">🔊<span class="hide-mobile"> Âm thanh</span></button>
      <button class="ctrl-btn" id="btn-fullscreen" title="Toàn màn hình (F)">⛶<span class="hide-mobile"> Toàn màn hình</span></button>
    </div>
  </header>

  <main id="main-stage">
    <button class="side-nav" id="btn-prev-side" title="Trang trước (←)">‹</button>
    <div id="zoom-stage">
      <div id="book-host"></div>
      <div id="mobile-stage"></div>
      <div id="coverflow-stage"></div>
    </div>
    <button class="side-nav" id="btn-next-side" title="Trang sau (→)">›</button>
  </main>

  <div id="thumb-drawer">
    <div class="drawer-head">
      <span><strong>Sắp xếp & Xóa trang</strong> (Kéo thả thẻ trang hoặc bấm ‹ › / ×)</span>
      <button class="ctrl-btn" id="btn-save-edited-html" style="height:24px;font-size:11px;background:#f59e0b;color:#0f172a;font-weight:700;">💾 Lưu bản HTML đã sửa</button>
    </div>
    <div class="drawer-list" id="thumb-list"></div>
  </div>

  <footer>
    <button class="ctrl-btn hide-mobile" id="btn-first" title="Trang đầu">⟪</button>
    <button class="ctrl-btn" id="btn-prev" title="Trang trước (←)">‹<span class="hide-mobile"> Trước</span></button>
    <div class="page-indicator">
      <input id="page-input" type="number" min="1" max="${pageSources.length}" value="1" />
      <span id="page-total">/ ${pageSources.length}</span>
    </div>
    <button class="ctrl-btn" id="btn-next" title="Trang sau (→)"><span class="hide-mobile">Sau </span>›</button>
    <button class="ctrl-btn hide-mobile" id="btn-last" title="Trang cuối">⟫</button>

    <div class="sep"></div>

    <button class="ctrl-btn active" id="btn-fit-screen" title="Căn vừa khít màn hình (Phím 0)">⛶<span class="hide-mobile"> Fit màn hình</span></button>
    <button class="ctrl-btn hide-mobile" id="btn-fit-width" title="Vừa chiều rộng">↔ Vừa rộng</button>
    <button class="ctrl-btn" id="btn-zoom-out" title="Thu nhỏ">−</button>
    <span id="zoom-label" style="font-size:11px;min-width:38px;text-align:center;font-weight:600;">100%</span>
    <button class="ctrl-btn" id="btn-zoom-in" title="Phóng to">+</button>

    <div class="sep"></div>

    <button class="ctrl-btn" id="btn-auto" title="Tự động lật">▶<span class="hide-mobile"> Tự lật</span></button>
    <button class="ctrl-btn" id="btn-thumbs" title="Sắp xếp / Xóa trang">☷<span class="hide-mobile"> Sắp xếp / Xóa</span></button>
  </footer>

  ${safeScript}
  <script>
    (function() {
      var PAGES = ${pagesJson};
      var RATIO = ${aspectWidth} / ${aspectHeight};
      var FLIP_TIME = ${options.flippingTime};

      var currentStyle = '${options.style}';
      var fitMode = '${options.fitMode}';
      var soundOn = ${options.soundEnabled ? 'true' : 'false'};
      var currentPage = 0;
      var zoom = 1;
      var autoTimer = null;
      var audioCtx = null;
      var pageFlip = null;
      var resizeTimer = null;
      var draggedThumbIdx = null;
      var userPickedStyle = false;

      // 3D CoverFlow drag physics state
      var cfCards = [];
      var cfDragging = false;
      var cfDragStartX = 0;
      var cfDragDeltaX = 0;
      var cfDragStartTime = 0;

      var mainStage = document.getElementById('main-stage');
      var zoomStage = document.getElementById('zoom-stage');
      var bookHost = document.getElementById('book-host');
      var mobileStage = document.getElementById('mobile-stage');
      var cfStage = document.getElementById('coverflow-stage');
      var usingMobileSafeEngine = false;
      var mobTouchStartX = 0;
      var pageInput = document.getElementById('page-input');
      var pageTotal = document.getElementById('page-total');
      var zoomLabel = document.getElementById('zoom-label');
      var thumbList = document.getElementById('thumb-list');
      var stylePills = document.querySelectorAll('#style-pills .pill-btn');
      var btnFitScreen = document.getElementById('btn-fit-screen');
      var btnFitWidth = document.getElementById('btn-fit-width');

      function playFlipAudio() {
        if (!soundOn) return;
        try {
          if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          if (audioCtx.state === 'suspended') audioCtx.resume();
          var dur = 0.19, sr = audioCtx.sampleRate, len = Math.floor(sr * dur);
          var buf = audioCtx.createBuffer(1, len, sr);
          var d = buf.getChannelData(0);
          for (var i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.sin(Math.pow(i / len, 0.72) * Math.PI) * 0.24;
          }
          var src = audioCtx.createBufferSource();
          src.buffer = buf;
          var filt = audioCtx.createBiquadFilter();
          filt.type = 'bandpass'; filt.frequency.value = 1500;
          var gain = audioCtx.createGain();
          gain.gain.setValueAtTime(0.01, audioCtx.currentTime);
          gain.gain.linearRampToValueAtTime(0.26, audioCtx.currentTime + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
          src.connect(filt); filt.connect(gain); gain.connect(audioCtx.destination);
          src.start();
        } catch (e) {}
      }

      function isMobilePortrait() {
        return window.innerWidth < 768 && window.innerHeight > window.innerWidth;
      }

      function syncUI(idx) {
        currentPage = Math.max(0, Math.min(PAGES.length - 1, idx));
        pageInput.max = PAGES.length;
        pageInput.value = currentPage + 1;
        pageTotal.textContent = '/ ' + PAGES.length;
        var cards = thumbList.querySelectorAll('.thumb-card');
        cards.forEach(function(el, i) { el.classList.toggle('active', i === currentPage); });
        stylePills.forEach(function(btn) {
          btn.classList.toggle('active', btn.dataset.style === currentStyle);
        });
        btnFitScreen.classList.toggle('active', fitMode === 'fit-screen' && zoom === 1);
        btnFitWidth.classList.toggle('active', fitMode === 'fit-width');
      }

      function applyZoom() {
        zoomStage.style.transform = 'scale(' + zoom + ')';
        zoomLabel.textContent = Math.round(zoom * 100) + '%';
        mainStage.classList.toggle('scrollable', zoom > 1.01 || fitMode === 'fit-width');
        btnFitScreen.classList.toggle('active', fitMode === 'fit-screen' && zoom === 1);
      }

      // Responsive size calculation that NEVER overflows or blanks out on mobile Portrait or Landscape!
      function computePageSize(isDouble) {
        var padX = window.innerWidth < 768 ? 24 : 108;
        var padY = window.innerHeight < 500 ? 10 : 24;
        var availW = Math.max(180, mainStage.clientWidth - padX);
        var availH = Math.max(150, mainStage.clientHeight - padY);
        var mult = isDouble ? 2 : 1;
        var pageW, pageH;

        if (fitMode === 'fit-width') {
          pageW = Math.floor(availW / mult);
          pageH = Math.round(pageW / RATIO);
        } else {
          pageH = Math.floor(availH);
          pageW = Math.round(pageH * RATIO);
          if (pageW * mult > availW) {
            pageW = Math.max(110, Math.floor(availW / mult));
            pageH = Math.round(pageW / RATIO);
          }
        }
        return { w: Math.max(110, pageW), h: Math.max(120, pageH) };
      }

      // ===== PERSISTENT SMOOTH 3D COVERFLOW ENGINE (Drag + Flick + Click) =====
      function buildCoverFlowCards() {
        cfStage.innerHTML = '';
        cfCards = PAGES.map(function(src, idx) {
          var card = document.createElement('div');
          card.className = 'cf-card';
          card.dataset.idx = String(idx);
          var img = document.createElement('img');
          img.src = src;
          img.alt = 'Trang ' + (idx + 1);
          img.draggable = false;
          card.appendChild(img);
          cfStage.appendChild(card);
          return card;
        });
        var hint = document.createElement('div');
        hint.className = 'cf-hint';
        hint.textContent = 'Kéo trượt trái/phải hoặc nhấp trang bên cạnh để lật 3D';
        cfStage.appendChild(hint);
        updateCoverFlowPositions(0);
      }

      function updateCoverFlowPositions(dragOffsetRatio) {
        var stepX = Math.min(340, Math.max(145, mainStage.clientWidth * 0.31));
        for (var i = 0; i < cfCards.length; i++) {
          var card = cfCards[i];
          var rel = (i - currentPage) + dragOffsetRatio;
          var absRel = Math.abs(rel);
          if (absRel > 2.6) {
            card.style.opacity = '0';
            card.style.pointerEvents = 'none';
            card.style.transform = 'translateX(' + (rel * stepX) + 'px) translateZ(-420px) scale(0.75)';
            card.style.zIndex = '1';
            continue;
          }
          var tx = rel * stepX;
          var tz = -absRel * 170;
          var ry = Math.max(-42, Math.min(42, -rel * 34));
          var sc = Math.max(0.76, 1 - absRel * 0.11);
          var op = Math.max(0.18, 1 - absRel * 0.36);
          card.style.zIndex = String(Math.round(30 - absRel * 10));
          card.style.opacity = String(op);
          card.style.pointerEvents = 'auto';
          card.style.filter = absRel < 0.35 ? 'brightness(1)' : 'brightness(0.84)';
          card.style.transform = 'translateX(' + tx + 'px) translateZ(' + tz + 'px) rotateY(' + ry + 'deg) scale(' + sc + ')';
        }
      }

      cfStage.addEventListener('pointerdown', function(e) {
        if (currentStyle !== 'cards-3d') return;
        cfDragging = true;
        cfDragStartX = e.clientX;
        cfDragDeltaX = 0;
        cfDragStartTime = Date.now();
        cfStage.classList.add('dragging');
        try { cfStage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      cfStage.addEventListener('pointermove', function(e) {
        if (!cfDragging) return;
        cfDragDeltaX = e.clientX - cfDragStartX;
        var norm = cfDragDeltaX / Math.max(160, mainStage.clientWidth * 0.34);
        updateCoverFlowPositions(Math.max(-1.4, Math.min(1.4, norm)));
      });
      function finishCoverFlowDrag(e) {
        if (!cfDragging) return;
        cfDragging = false;
        cfStage.classList.remove('dragging');
        var dt = Math.max(1, Date.now() - cfDragStartTime);
        var velocity = cfDragDeltaX / dt;
        var threshold = Math.max(48, mainStage.clientWidth * 0.1);

        if (Math.abs(cfDragDeltaX) < 8 && e && e.target) {
          var clickedCard = e.target.closest ? e.target.closest('.cf-card') : null;
          if (clickedCard) {
            var targetIdx = parseInt(clickedCard.dataset.idx, 10);
            if (!isNaN(targetIdx) && targetIdx !== currentPage) {
              goToPage(targetIdx);
              return;
            }
          }
        }

        if (cfDragDeltaX < -threshold || velocity < -0.45) {
          goToPage(currentPage + 1);
        } else if (cfDragDeltaX > threshold || velocity > 0.45) {
          goToPage(currentPage - 1);
        } else {
          updateCoverFlowPositions(0);
        }
      }
      cfStage.addEventListener('pointerup', finishCoverFlowDrag);
      cfStage.addEventListener('pointercancel', finishCoverFlowDrag);

      // ===== INTERACTIVE PAGE REORDER & DELETE DRAWER =====
      function renderThumbDrawer() {
        thumbList.innerHTML = '';
        PAGES.forEach(function(src, idx) {
          var card = document.createElement('div');
          card.className = 'thumb-card' + (idx === currentPage ? ' active' : '');
          card.draggable = true;

          card.ondragstart = function(e) {
            draggedThumbIdx = idx;
            e.dataTransfer.effectAllowed = 'move';
          };
          card.ondragover = function(e) {
            e.preventDefault();
            card.classList.add('drag-over');
          };
          card.ondragleave = function() {
            card.classList.remove('drag-over');
          };
          card.ondrop = function(e) {
            e.preventDefault();
            card.classList.remove('drag-over');
            if (draggedThumbIdx !== null && draggedThumbIdx !== idx) {
              movePageInBook(draggedThumbIdx, idx);
            }
            draggedThumbIdx = null;
          };

          var wrap = document.createElement('div');
          wrap.className = 'thumb-img-wrap';
          wrap.innerHTML = '<img src="' + src + '" alt="T' + (idx + 1) + '" /><span class="thumb-num">' + (idx + 1) + '</span>';
          wrap.onclick = function() { goToPage(idx); };

          var acts = document.createElement('div');
          acts.className = 'thumb-actions';

          var btnL = document.createElement('button');
          btnL.className = 'thumb-act-btn';
          btnL.textContent = '‹';
          btnL.title = 'Chuyển sang trái';
          btnL.disabled = idx === 0;
          btnL.onclick = function() { movePageInBook(idx, idx - 1); };

          var btnR = document.createElement('button');
          btnR.className = 'thumb-act-btn';
          btnR.textContent = '›';
          btnR.title = 'Chuyển sang phải';
          btnR.disabled = idx === PAGES.length - 1;
          btnR.onclick = function() { movePageInBook(idx, idx + 1); };

          var btnDel = document.createElement('button');
          btnDel.className = 'thumb-act-btn del';
          btnDel.textContent = '×';
          btnDel.title = 'Xóa trang này';
          btnDel.disabled = PAGES.length <= 1;
          btnDel.onclick = function() { deletePageFromBook(idx); };

          acts.appendChild(btnL);
          acts.appendChild(btnR);
          acts.appendChild(btnDel);

          card.appendChild(wrap);
          card.appendChild(acts);
          thumbList.appendChild(card);
        });
      }

      function movePageInBook(fromIdx, toIdx) {
        if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= PAGES.length || toIdx >= PAGES.length) return;
        var moved = PAGES.splice(fromIdx, 1)[0];
        PAGES.splice(toIdx, 0, moved);
        currentPage = toIdx;
        renderThumbDrawer();
        mountViewer();
      }

      function deletePageFromBook(idx) {
        if (PAGES.length <= 1) return;
        PAGES.splice(idx, 1);
        currentPage = Math.max(0, Math.min(PAGES.length - 1, currentPage));
        renderThumbDrawer();
        mountViewer();
      }

      // Re-export the modified standalone HTML with the user's new page order & deletions!
      document.getElementById('btn-save-edited-html').onclick = function() {
        var docHtml = '<!DOCTYPE html>\\n' + document.documentElement.outerHTML;
        var updatedHtml = docHtml.replace(/var PAGES = \\[.*?\\];/, 'var PAGES = ' + JSON.stringify(PAGES) + ';');
        var blob = new Blob([updatedHtml], { type: 'text/html;charset=utf-8' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = '${escapeHtml(title).replace(/[^a-zA-Z0-9_-]/g, '-')}-da-sap-xep.html';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function() { URL.revokeObjectURL(url); }, 1500);
      };

      function isIosOrSmallMobile() {
        var ua = navigator.userAgent || '';
        return /iPhone|iPad|iPod|Android|Zalo/i.test(ua) || window.innerWidth < 768 || window.innerHeight < 500;
      }

      function renderMobileSafeSpread(isDouble, animDir) {
        mobileStage.innerHTML = '';
        var padX = window.innerWidth < 768 ? 16 : 64;
        var padY = window.innerHeight < 500 ? 8 : 18;
        var availW = Math.max(200, (mainStage.clientWidth || window.innerWidth) - padX);
        var availH = Math.max(160, (mainStage.clientHeight || (window.innerHeight - 130)) - padY);

        var indices = [currentPage];
        if (isDouble && PAGES.length > 1) {
          if (currentStyle === 'book-hard' && currentPage === 0) {
            indices = [0];
          } else {
            var leftIdx = currentStyle === 'book-hard'
              ? (currentPage % 2 === 1 ? currentPage : currentPage - 1)
              : (currentPage % 2 === 0 ? currentPage : currentPage - 1);
            leftIdx = Math.max(0, leftIdx);
            indices = leftIdx + 1 < PAGES.length ? [leftIdx, leftIdx + 1] : [leftIdx];
          }
        }

        var mult = indices.length;
        var pageH = Math.floor(availH);
        var pageW = Math.round(pageH * RATIO);
        if (pageW * mult > availW) {
          pageW = Math.max(100, Math.floor(availW / mult));
          pageH = Math.round(pageW / RATIO);
        }

        var sheet = document.createElement('div');
        sheet.className = 'mob-sheet';
        if (animDir === 'next') sheet.classList.add('turning-next');
        else if (animDir === 'prev') sheet.classList.add('turning-prev');

        indices.forEach(function(pIdx) {
          var box = document.createElement('div');
          box.className = 'mob-page-box';
          box.style.width = pageW + 'px';
          box.style.height = pageH + 'px';
          box.innerHTML = '<img src="' + PAGES[pIdx] + '" alt="Trang ' + (pIdx + 1) + '" /><span class="page-badge">' + (pIdx + 1) + '</span>';
          sheet.appendChild(box);
        });
        mobileStage.appendChild(sheet);

        if (animDir) {
          requestAnimationFrame(function() {
            sheet.classList.remove('turning-next', 'turning-prev');
          });
        }
      }

      mobileStage.addEventListener('touchstart', function(e) {
        if (e.touches && e.touches.length === 1) mobTouchStartX = e.touches[0].clientX;
      }, { passive: true });
      mobileStage.addEventListener('touchend', function(e) {
        if (!usingMobileSafeEngine || !e.changedTouches || e.changedTouches.length !== 1) return;
        var dx = e.changedTouches[0].clientX - mobTouchStartX;
        if (dx < -40) goNext();
        else if (dx > 40) goPrev();
      }, { passive: true });

      function mountViewer() {
        if (pageFlip) {
          try { pageFlip.destroy(); } catch (e) {}
          pageFlip = null;
        }
        bookHost.innerHTML = '';
        mobileStage.innerHTML = '';
        mobileStage.classList.remove('active');
        usingMobileSafeEngine = false;

        var effectiveStyle = currentStyle;
        if (!userPickedStyle && isMobilePortrait() && (effectiveStyle === 'book-hard' || effectiveStyle === 'magazine-soft')) {
          effectiveStyle = 'single-flip';
        }

        if (effectiveStyle === 'cards-3d') {
          bookHost.style.display = 'none';
          cfStage.classList.add('active');
          buildCoverFlowCards();
          syncUI(currentPage);
          applyZoom();
          return;
        }

        cfStage.classList.remove('active');
        cfStage.innerHTML = '';
        cfCards = [];

        var isDouble = (effectiveStyle === 'book-hard' || effectiveStyle === 'magazine-soft');

        // Use pure hardware-accelerated DOM 3D page-turn engine on iOS/Android/Zalo WebViews so it NEVER shows a black canvas box!
        if (isIosOrSmallMobile()) {
          usingMobileSafeEngine = true;
          bookHost.style.display = 'none';
          mobileStage.classList.add('active');
          renderMobileSafeSpread(isDouble, null);
          syncUI(currentPage);
          applyZoom();
          return;
        }

        bookHost.style.display = 'flex';
        var showCover = (effectiveStyle === 'book-hard');
        var dim = computePageSize(isDouble);

        var wrapper = document.createElement('div');
        bookHost.appendChild(wrapper);

        var nodes = PAGES.map(function(src, idx) {
          var div = document.createElement('div');
          var isHard = showCover && (idx === 0 || idx === PAGES.length - 1);
          div.className = 'book-page' + (isHard ? ' hard' : '');
          div.dataset.density = isHard ? 'hard' : 'soft';
          div.style.width = dim.w + 'px';
          div.style.height = dim.h + 'px';
          div.innerHTML = '<img src="' + src + '" alt="Trang ' + (idx + 1) + '" draggable="false" /><span class="page-badge">' + (idx + 1) + '</span>';
          wrapper.appendChild(div);
          return div;
        });

        pageFlip = new St.PageFlip(wrapper, {
          width: dim.w,
          height: dim.h,
          size: 'fixed',
          minWidth: 100,
          maxWidth: 1800,
          minHeight: 100,
          maxHeight: 1800,
          maxShadowOpacity: 0.5,
          showCover: showCover,
          mobileScrollSupport: true,
          flippingTime: FLIP_TIME,
          usePortrait: !isDouble,
          drawShadow: true,
          autoSize: true,
          startPage: Math.min(currentPage, PAGES.length - 1)
        });

        pageFlip.loadFromHTML(nodes);
        pageFlip.on('flip', function(e) {
          playFlipAudio();
          syncUI(e.data);
        });
        syncUI(currentPage);
        applyZoom();
      }

      function goToPage(idx, animDir) {
        var clamped = Math.max(0, Math.min(PAGES.length - 1, idx));
        if (currentStyle === 'cards-3d') {
          if (clamped !== currentPage) playFlipAudio();
          syncUI(clamped);
          updateCoverFlowPositions(0);
        } else if (usingMobileSafeEngine) {
          if (clamped !== currentPage) playFlipAudio();
          var dir = animDir || (clamped > currentPage ? 'next' : 'prev');
          var effectiveStyle = (!userPickedStyle && isMobilePortrait() && (currentStyle === 'book-hard' || currentStyle === 'magazine-soft')) ? 'single-flip' : currentStyle;
          var isDouble = (effectiveStyle === 'book-hard' || effectiveStyle === 'magazine-soft');
          syncUI(clamped);
          renderMobileSafeSpread(isDouble, dir);
        } else if (pageFlip) {
          pageFlip.flip(clamped);
        }
      }

      function goPrev() {
        if (currentStyle === 'cards-3d') { goToPage(currentPage - 1); return; }
        if (usingMobileSafeEngine) {
          var effectiveStyle = (!userPickedStyle && isMobilePortrait() && (currentStyle === 'book-hard' || currentStyle === 'magazine-soft')) ? 'single-flip' : currentStyle;
          var step = (effectiveStyle === 'book-hard' || effectiveStyle === 'magazine-soft') ? 2 : 1;
          goToPage(currentPage - step, 'prev');
          return;
        }
        if (pageFlip) pageFlip.flipPrev();
      }

      function goNext() {
        if (currentStyle === 'cards-3d') { goToPage(currentPage + 1); return; }
        if (usingMobileSafeEngine) {
          var effectiveStyle = (!userPickedStyle && isMobilePortrait() && (currentStyle === 'book-hard' || currentStyle === 'magazine-soft')) ? 'single-flip' : currentStyle;
          var step = (effectiveStyle === 'book-hard' || effectiveStyle === 'magazine-soft') ? (currentStyle === 'book-hard' && currentPage === 0 ? 1 : 2) : 1;
          goToPage(currentPage + step, 'next');
          return;
        }
        if (pageFlip) pageFlip.flipNext();
      }

      // Wire style switcher pills
      stylePills.forEach(function(btn) {
        btn.onclick = function() {
          userPickedStyle = true;
          currentStyle = btn.dataset.style;
          zoom = 1;
          mountViewer();
        };
      });

      document.getElementById('btn-prev').onclick = goPrev;
      document.getElementById('btn-next').onclick = goNext;
      document.getElementById('btn-prev-side').onclick = goPrev;
      document.getElementById('btn-next-side').onclick = goNext;
      document.getElementById('btn-first').onclick = function() { goToPage(0); };
      document.getElementById('btn-last').onclick = function() { goToPage(PAGES.length - 1); };

      pageInput.onchange = function() {
        goToPage((parseInt(pageInput.value, 10) || 1) - 1);
      };

      btnFitScreen.onclick = function() { fitMode = 'fit-screen'; zoom = 1; mountViewer(); };
      btnFitWidth.onclick = function() { fitMode = 'fit-width'; zoom = 1; mountViewer(); };
      document.getElementById('btn-zoom-in').onclick = function() { zoom = Math.min(2.4, +(zoom + 0.15).toFixed(2)); applyZoom(); };
      document.getElementById('btn-zoom-out').onclick = function() { zoom = Math.max(0.55, +(zoom - 0.15).toFixed(2)); applyZoom(); };
      zoomStage.ondblclick = function() { if (currentStyle !== 'cards-3d') { zoom = zoom === 1 ? 1.45 : 1; applyZoom(); } };

      var btnSound = document.getElementById('btn-sound');
      function updateSoundBtn() {
        btnSound.classList.toggle('active', soundOn);
      }
      updateSoundBtn();
      btnSound.onclick = function() { soundOn = !soundOn; updateSoundBtn(); };

      var btnAuto = document.getElementById('btn-auto');
      btnAuto.onclick = function() {
        if (autoTimer) {
          clearInterval(autoTimer); autoTimer = null;
          btnAuto.classList.remove('active');
        } else {
          btnAuto.classList.add('active');
          autoTimer = setInterval(function() {
            if (currentPage >= PAGES.length - 1) goToPage(0);
            else goNext();
          }, 3500);
        }
      };

      var drawer = document.getElementById('thumb-drawer');
      var btnThumbs = document.getElementById('btn-thumbs');
      btnThumbs.onclick = function() {
        drawer.classList.toggle('open');
        btnThumbs.classList.toggle('active', drawer.classList.contains('open'));
        if (drawer.classList.contains('open')) renderThumbDrawer();
      };

      document.getElementById('btn-fullscreen').onclick = function() {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen();
        } else if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen();
        }
      };

      function handleResponsiveRefit() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function() { mountViewer(); }, 180);
      }
      window.addEventListener('resize', handleResponsiveRefit);
      window.addEventListener('orientationchange', handleResponsiveRefit);
      document.addEventListener('fullscreenchange', handleResponsiveRefit);

      window.addEventListener('keydown', function(e) {
        if (document.activeElement === pageInput) return;
        if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); goNext(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
        else if (e.key === 'f' || e.key === 'F') { document.getElementById('btn-fullscreen').click(); }
        else if (e.key === '0') { btnFitScreen.click(); }
      });

      renderThumbDrawer();
      // Wait 1 paint frame so mobile viewport dimensions settle accurately before mounting StPageFlip
      requestAnimationFrame(function() { mountViewer(); });
    })();
  </script>
</body>
</html>`;
}

// Export a SINGLE standalone offline .html flipbook file
export async function exportStandaloneFlipbookHtml(
  doc: BookDocument,
  settings: FlipbookSettings,
  overrides?: Partial<FlipbookExportOptions>,
  onProgress?: (percent: number, label: string) => void
): Promise<{ sizeBytes: number; filename: string }> {
  const opts: FlipbookExportOptions = {
    title: overrides?.title || doc.title,
    author: overrides?.author || doc.author,
    quality: overrides?.quality ?? 0.82,
    maxWidth: overrides?.maxWidth ?? 1400,
    theme: overrides?.theme ?? settings.deskTheme,
    style: overrides?.style ?? settings.style,
    fitMode: overrides?.fitMode ?? settings.fitMode,
    showCover: overrides?.showCover ?? settings.showCover,
    soundEnabled: overrides?.soundEnabled ?? settings.soundEnabled,
    flippingTime: overrides?.flippingTime ?? settings.flippingTime,
    pageIds: overrides?.pageIds,
  };

  const selectedPages = opts.pageIds?.length
    ? opts.pageIds
        .map((id) => doc.pages.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
    : doc.pages;

  const pageSources: string[] = [];
  let aspectW = 840;
  let aspectH = 1188;

  for (let i = 0; i < selectedPages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / selectedPages.length) * 85),
      `Đang tối ưu & nhúng trang ${i + 1} / ${selectedPages.length}...`
    );
    const opt = await optimizePageImage(
      selectedPages[i].imageUrl,
      opts.maxWidth,
      opts.quality
    );
    if (i === 0) {
      aspectW = opt.width;
      aspectH = opt.height;
    }
    pageSources.push(opt.dataUrl);
  }

  onProgress?.(92, 'Đang đóng gói StPageFlip + 3D CoverFlow kéo mượt + Responsive Mobile...');
  const html = buildFlipbookHtmlShell({
    title: opts.title,
    author: opts.author,
    pageSources,
    aspectWidth: aspectW,
    aspectHeight: aspectH,
    options: opts,
    inlineScript: pageFlipBrowserCode,
  });

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const safeName =
    opts.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'flipbook';
  const filename = `${safeName}-flipbook.html`;

  onProgress?.(100, 'Xuất sách lật trang hoàn tất!');
  downloadBlob(blob, filename);
  return { sizeBytes: blob.size, filename };
}

// Export a web-hosting ready .zip bundle (index.html + js/ + pages/)
export async function exportFlipbookWebZip(
  doc: BookDocument,
  settings: FlipbookSettings,
  overrides?: Partial<FlipbookExportOptions>,
  onProgress?: (percent: number, label: string) => void
): Promise<void> {
  const opts: FlipbookExportOptions = {
    title: overrides?.title || doc.title,
    author: overrides?.author || doc.author,
    quality: overrides?.quality ?? 0.85,
    maxWidth: overrides?.maxWidth ?? 1500,
    theme: overrides?.theme ?? settings.deskTheme,
    style: overrides?.style ?? settings.style,
    fitMode: overrides?.fitMode ?? settings.fitMode,
    showCover: overrides?.showCover ?? settings.showCover,
    soundEnabled: overrides?.soundEnabled ?? settings.soundEnabled,
    flippingTime: overrides?.flippingTime ?? settings.flippingTime,
    pageIds: overrides?.pageIds,
  };

  const selectedPages = opts.pageIds?.length
    ? opts.pageIds
        .map((id) => doc.pages.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
    : doc.pages;

  const zip = new JSZip();
  zip.file('js/page-flip.browser.js', pageFlipBrowserCode);

  const pagePaths: string[] = [];
  let aspectW = 840;
  let aspectH = 1188;

  for (let i = 0; i < selectedPages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / selectedPages.length) * 80),
      `Đang đóng gói trang ${i + 1} / ${selectedPages.length}...`
    );
    const opt = await optimizePageImage(
      selectedPages[i].imageUrl,
      opts.maxWidth,
      opts.quality
    );
    if (i === 0) {
      aspectW = opt.width;
      aspectH = opt.height;
    }
    const relPath = `pages/page-${String(i + 1).padStart(3, '0')}.jpg`;
    pagePaths.push(`./${relPath}`);
    zip.file(relPath, await dataUrlToBytes(opt.dataUrl));
  }

  onProgress?.(88, 'Đang tạo index.html và nén gói ZIP...');
  const html = buildFlipbookHtmlShell({
    title: opts.title,
    author: opts.author,
    pageSources: pagePaths,
    aspectWidth: aspectW,
    aspectHeight: aspectH,
    options: opts,
    inlineScript: null,
  });

  zip.file('index.html', html);
  const blob = await zip.generateAsync({ type: 'blob' });
  const safeName =
    opts.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'flipbook';
  onProgress?.(100, 'Hoàn tất!');
  downloadBlob(blob, `${safeName}-web-flipbook.zip`);
}
