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
  barBg: string;
  text: string;
  muted: string;
} {
  switch (theme) {
    case 'warm':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #3f2e21 0%, #261a12 65%, #160e09 100%)',
        barBg: 'rgba(22, 14, 9, 0.88)',
        text: '#fef3c7',
        muted: '#d6bc98',
      };
    case 'light':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #f8fafc 0%, #e2e8f0 70%, #cbd5e1 100%)',
        barBg: 'rgba(255, 255, 255, 0.94)',
        text: '#0f172a',
        muted: '#475569',
      };
    case 'emerald':
      return {
        bg: 'radial-gradient(circle at 50% 42%, #0f2e2a 0%, #081c1a 68%, #030e0d 100%)',
        barBg: 'rgba(3, 14, 13, 0.90)',
        text: '#ecfdf5',
        muted: '#6ee7b7',
      };
    default:
      return {
        bg: 'radial-gradient(circle at 50% 42%, #1e293b 0%, #0f172a 65%, #020617 100%)',
        barBg: 'rgba(15, 23, 42, 0.90)',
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

  const thumbsHtml = pageSources
    .map(
      (src, idx) =>
        `<button class="thumb-item" data-page="${idx}" title="Trang ${idx + 1}"><img src="${src}" alt="T${idx + 1}"/><span>${idx + 1}</span></button>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Sách Lật Trang Chuyên Nghiệp</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      height: 100%; width: 100%; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: ${themeStyle.bg};
      color: ${themeStyle.text};
      display: flex; flex-direction: column;
    }
    header {
      height: 54px; padding: 0 18px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(12px);
      border-bottom: 1px solid rgba(148,163,184,0.16); z-index: 30;
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-dot {
      width: 28px; height: 28px; border-radius: 8px;
      background: linear-gradient(135deg, #f59e0b, #ea580c);
      display: flex; align-items: center; justify-content: center; font-weight: 800; color: #0f172a; font-size: 14px;
      flex-shrink: 0;
    }
    .brand-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .brand-author { font-size: 12px; color: ${themeStyle.muted}; margin-left: 4px; white-space: nowrap; }
    .mode-pills {
      display: flex; align-items: center; gap: 4px; padding: 3px; border-radius: 10px;
      background: rgba(2, 6, 23, 0.45); border: 1px solid rgba(148,163,184,0.18);
    }
    .pill-btn {
      height: 28px; padding: 0 10px; border-radius: 7px; border: none; background: transparent;
      color: ${themeStyle.muted}; font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.16s;
      white-space: nowrap;
    }
    .pill-btn:hover { color: ${themeStyle.text}; }
    .pill-btn.active { background: #f59e0b; color: #0f172a; }
    .header-actions { display: flex; align-items: center; gap: 6px; }
    main {
      flex: 1; position: relative; display: flex; align-items: center; justify-content: center;
      overflow: hidden; padding: 14px 56px;
    }
    main.scrollable { overflow: auto; }
    #zoom-stage {
      transition: transform 0.2s ease;
      display: flex; align-items: center; justify-content: center;
      transform-origin: center center;
    }
    #book-host {
      filter: drop-shadow(0 24px 44px rgba(0, 0, 0, 0.55));
    }
    .book-page {
      background: #fff; overflow: hidden; position: relative; user-select: none;
      box-shadow: inset 0 0 24px rgba(0,0,0,0.09);
    }
    .book-page.--left { box-shadow: inset -14px 0 24px -10px rgba(0,0,0,0.24); }
    .book-page.--right { box-shadow: inset 14px 0 24px -10px rgba(0,0,0,0.22); }
    .book-page img {
      width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none;
    }
    .page-badge {
      position: absolute; bottom: 8px; right: 10px; font-size: 11px;
      background: rgba(15,23,42,0.58); color: #fff; padding: 2px 7px; border-radius: 999px;
      pointer-events: none;
    }
    /* 3D CoverFlow Mode */
    #coverflow-stage {
      display: none; width: 100%; height: 100%; position: relative;
      align-items: center; justify-content: center; perspective: 1500px;
    }
    #coverflow-stage.active { display: flex; }
    .cf-card {
      position: absolute; border-radius: 12px; overflow: hidden; background: #fff;
      box-shadow: 0 28px 56px rgba(0,0,0,0.55); transition: all 0.45s cubic-bezier(0.22, 1, 0.36, 1);
      cursor: pointer;
    }
    .cf-card img { display: block; max-height: 76vh; max-width: 72vw; width: auto; height: auto; object-fit: contain; pointer-events: none; }
    .side-nav {
      position: absolute; top: 50%; transform: translateY(-50%);
      width: 42px; height: 62px; border-radius: 12px; border: 1px solid rgba(148,163,184,0.24);
      background: ${themeStyle.barBg}; color: ${themeStyle.text}; font-size: 24px; cursor: pointer;
      display: flex; align-items: center; justify-content: center; z-index: 25; transition: all 0.16s;
    }
    .side-nav:hover { background: #f59e0b; color: #0f172a; border-color: #f59e0b; }
    #btn-prev-side { left: 12px; }
    #btn-next-side { right: 12px; }
    footer {
      min-height: 56px; padding: 6px 16px; display: flex; align-items: center; justify-content: center; gap: 6px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(12px);
      border-top: 1px solid rgba(148,163,184,0.16); z-index: 30; flex-wrap: wrap;
    }
    .ctrl-btn {
      height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.22);
      background: rgba(148,163,184,0.12); color: ${themeStyle.text}; font-size: 12px; font-weight: 500;
      cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: all 0.16s;
    }
    .ctrl-btn:hover { background: rgba(245,158,11,0.22); border-color: rgba(245,158,11,0.55); }
    .ctrl-btn.active { background: #f59e0b; color: #0f172a; border-color: #f59e0b; font-weight: 700; }
    .sep { width: 1px; height: 20px; background: rgba(148,163,184,0.22); margin: 0 2px; }
    .page-indicator {
      display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 0 6px;
    }
    .page-indicator input {
      width: 46px; height: 28px; text-align: center; border-radius: 6px;
      border: 1px solid rgba(148,163,184,0.3); background: rgba(15,23,42,0.3); color: inherit; font-weight: 700;
    }
    #thumb-drawer {
      position: fixed; left: 0; right: 0; bottom: 56px; height: 136px;
      background: ${themeStyle.barBg}; backdrop-filter: blur(14px);
      border-top: 1px solid rgba(148,163,184,0.2);
      display: none; align-items: center; gap: 10px; overflow-x: auto; padding: 10px 18px; z-index: 28;
    }
    #thumb-drawer.open { display: flex; }
    .thumb-item {
      flex-shrink: 0; width: 88px; height: 108px; border-radius: 6px; overflow: hidden;
      border: 2px solid transparent; background: #fff; cursor: pointer; position: relative; padding: 0;
    }
    .thumb-item.active { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245,158,11,0.35); }
    .thumb-item img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .thumb-item span {
      position: absolute; bottom: 3px; right: 3px; background: rgba(0,0,0,0.72); color: #fff;
      font-size: 10px; padding: 1px 5px; border-radius: 4px;
    }
    @media (max-width: 820px) {
      .brand-author { display: none; }
      main { padding: 10px 44px; }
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
      <button class="pill-btn" data-style="book-hard" title="Sách gáy cứng 2 trang đối xứng">📖 2 Trang (Bìa cứng)</button>
      <button class="pill-btn" data-style="magazine-soft" title="Tạp chí / Hồ sơ mở 2 trang ngay">📰 2 Trang (Mở phẳng)</button>
      <button class="pill-btn" data-style="single-flip" title="Lật từng tờ đơn">📄 1 Trang</button>
      <button class="pill-btn" data-style="cards-3d" title="Trình chiếu thẻ 3D">🎞 3D Slide</button>
    </div>

    <div class="header-actions">
      <button class="ctrl-btn" id="btn-sound" title="Bật/tắt âm thanh lật giấy">🔊 Âm thanh</button>
      <button class="ctrl-btn" id="btn-fullscreen" title="Toàn màn hình (F)">⛶ Toàn màn hình</button>
    </div>
  </header>

  <main id="main-stage">
    <button class="side-nav" id="btn-prev-side" title="Trang trước (←)">‹</button>
    <div id="zoom-stage">
      <div id="book-host"></div>
      <div id="coverflow-stage"></div>
    </div>
    <button class="side-nav" id="btn-next-side" title="Trang sau (→)">›</button>
  </main>

  <div id="thumb-drawer">${thumbsHtml}</div>

  <footer>
    <button class="ctrl-btn" id="btn-first" title="Trang đầu">⟪</button>
    <button class="ctrl-btn" id="btn-prev" title="Trang trước (←)">‹ Trước</button>
    <div class="page-indicator">
      <span>Trang</span>
      <input id="page-input" type="number" min="1" max="${pageSources.length}" value="1" />
      <span>/ ${pageSources.length}</span>
    </div>
    <button class="ctrl-btn" id="btn-next" title="Trang sau (→)">Sau ›</button>
    <button class="ctrl-btn" id="btn-last" title="Trang cuối">⟫</button>

    <div class="sep"></div>

    <button class="ctrl-btn active" id="btn-fit-screen" title="Căn vừa khít màn hình (Phím 0)">⛶ Fit màn hình</button>
    <button class="ctrl-btn" id="btn-fit-width" title="Căn vừa chiều rộng màn hình">↔ Vừa rộng</button>
    <button class="ctrl-btn" id="btn-zoom-out" title="Thu nhỏ">−</button>
    <span id="zoom-label" style="font-size:12px;min-width:42px;text-align:center;font-weight:600;">100%</span>
    <button class="ctrl-btn" id="btn-zoom-in" title="Phóng to">+</button>

    <div class="sep"></div>

    <button class="ctrl-btn" id="btn-auto" title="Tự động lật trang">▶ Tự lật</button>
    <button class="ctrl-btn" id="btn-thumbs" title="Xem danh sách trang">☷ Các trang</button>
  </footer>

  ${safeScript}
  <script>
    (function() {
      var PAGES = ${pagesJson};
      var RATIO = ${aspectWidth} / ${aspectHeight};
      var FLIP_TIME = ${options.flippingTime};

      var currentStyle = '${options.style}'; // book-hard | magazine-soft | single-flip | cards-3d
      var fitMode = '${options.fitMode}'; // fit-screen | fit-width | fit-height | actual
      var soundOn = ${options.soundEnabled ? 'true' : 'false'};
      var currentPage = 0;
      var zoom = 1;
      var autoTimer = null;
      var audioCtx = null;
      var pageFlip = null;
      var resizeTimer = null;

      var mainStage = document.getElementById('main-stage');
      var zoomStage = document.getElementById('zoom-stage');
      var bookHost = document.getElementById('book-host');
      var cfStage = document.getElementById('coverflow-stage');
      var pageInput = document.getElementById('page-input');
      var zoomLabel = document.getElementById('zoom-label');
      var thumbs = document.querySelectorAll('.thumb-item');
      var stylePills = document.querySelectorAll('#style-pills .pill-btn');
      var btnFitScreen = document.getElementById('btn-fit-screen');
      var btnFitWidth = document.getElementById('btn-fit-width');

      function playFlipAudio() {
        if (!soundOn) return;
        try {
          if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          if (audioCtx.state === 'suspended') audioCtx.resume();
          var dur = 0.2, sr = audioCtx.sampleRate, len = Math.floor(sr * dur);
          var buf = audioCtx.createBuffer(1, len, sr);
          var d = buf.getChannelData(0);
          for (var i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.sin(Math.pow(i / len, 0.72) * Math.PI) * 0.25;
          }
          var src = audioCtx.createBufferSource();
          src.buffer = buf;
          var filt = audioCtx.createBiquadFilter();
          filt.type = 'bandpass'; filt.frequency.value = 1500;
          var gain = audioCtx.createGain();
          gain.gain.setValueAtTime(0.01, audioCtx.currentTime);
          gain.gain.linearRampToValueAtTime(0.28, audioCtx.currentTime + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
          src.connect(filt); filt.connect(gain); gain.connect(audioCtx.destination);
          src.start();
        } catch (e) {}
      }

      function syncUI(idx) {
        currentPage = Math.max(0, Math.min(PAGES.length - 1, idx));
        pageInput.value = currentPage + 1;
        thumbs.forEach(function(el, i) { el.classList.toggle('active', i === currentPage); });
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

      function computePageSize(isDouble) {
        var availW = Math.max(300, mainStage.clientWidth - 112);
        var availH = Math.max(260, mainStage.clientHeight - 28);
        var mult = isDouble ? 2 : 1;
        var pageW, pageH;

        if (fitMode === 'fit-width') {
          pageW = Math.floor(availW / mult);
          pageH = Math.round(pageW / RATIO);
        } else {
          // fit-screen: maximize inside viewport cleanly with zero clipping
          pageH = Math.floor(availH);
          pageW = Math.round(pageH * RATIO);
          if (pageW * mult > availW) {
            pageW = Math.max(180, Math.floor(availW / mult));
            pageH = Math.round(pageW / RATIO);
          }
        }
        return { w: Math.max(180, pageW), h: Math.max(220, pageH) };
      }

      function renderCoverFlow() {
        cfStage.innerHTML = '';
        for (var i = 0; i < PAGES.length; i++) {
          var offset = i - currentPage;
          if (Math.abs(offset) > 2) continue;
          var card = document.createElement('div');
          card.className = 'cf-card';
          card.dataset.idx = i;
          var tx = offset * 340;
          var tz = -Math.abs(offset) * 180;
          var ry = offset === 0 ? 0 : (offset < 0 ? 34 : -34);
          var op = offset === 0 ? 1 : (Math.abs(offset) === 1 ? 0.65 : 0.28);
          card.style.zIndex = 20 - Math.abs(offset);
          card.style.opacity = op;
          card.style.transform = 'translateX(' + tx + 'px) translateZ(' + tz + 'px) rotateY(' + ry + 'deg)';
          var img = document.createElement('img');
          img.src = PAGES[i];
          img.alt = 'Trang ' + (i + 1);
          card.appendChild(img);
          (function(targetIdx) {
            card.onclick = function() { if (targetIdx !== currentPage) goToPage(targetIdx); };
          })(i);
          cfStage.appendChild(card);
        }
      }

      function mountViewer() {
        if (pageFlip) {
          try { pageFlip.destroy(); } catch (e) {}
          pageFlip = null;
        }
        bookHost.innerHTML = '';

        if (currentStyle === 'cards-3d') {
          bookHost.style.display = 'none';
          cfStage.classList.add('active');
          renderCoverFlow();
          syncUI(currentPage);
          applyZoom();
          return;
        }

        cfStage.classList.remove('active');
        cfStage.innerHTML = '';
        bookHost.style.display = 'block';

        var isDouble = (currentStyle === 'book-hard' || currentStyle === 'magazine-soft');
        var showCover = (currentStyle === 'book-hard');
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
          minWidth: 160,
          maxWidth: 1800,
          minHeight: 200,
          maxHeight: 1800,
          maxShadowOpacity: 0.55,
          showCover: showCover,
          mobileScrollSupport: false,
          flippingTime: FLIP_TIME,
          // CRITICAL: Force true 2-page spread when isDouble is true!
          usePortrait: !isDouble,
          drawShadow: true,
          autoSize: true,
          startPage: currentPage
        });

        pageFlip.loadFromHTML(nodes);
        pageFlip.on('flip', function(e) {
          playFlipAudio();
          syncUI(e.data);
        });
        syncUI(currentPage);
        applyZoom();
      }

      function goToPage(idx) {
        var clamped = Math.max(0, Math.min(PAGES.length - 1, idx));
        if (currentStyle === 'cards-3d') {
          playFlipAudio();
          syncUI(clamped);
          renderCoverFlow();
        } else if (pageFlip) {
          pageFlip.flip(clamped);
        }
      }

      function goPrev() {
        if (currentStyle === 'cards-3d') goToPage(currentPage - 1);
        else if (pageFlip) pageFlip.flipPrev();
      }

      function goNext() {
        if (currentStyle === 'cards-3d') goToPage(currentPage + 1);
        else if (pageFlip) pageFlip.flipNext();
      }

      // Wire style switcher pills
      stylePills.forEach(function(btn) {
        btn.onclick = function() {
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

      btnFitScreen.onclick = function() {
        fitMode = 'fit-screen'; zoom = 1; mountViewer();
      };
      btnFitWidth.onclick = function() {
        fitMode = 'fit-width'; zoom = 1; mountViewer();
      };
      document.getElementById('btn-zoom-in').onclick = function() { zoom = Math.min(2.2, +(zoom + 0.15).toFixed(2)); applyZoom(); };
      document.getElementById('btn-zoom-out').onclick = function() { zoom = Math.max(0.55, +(zoom - 0.15).toFixed(2)); applyZoom(); };
      zoomStage.ondblclick = function() { zoom = zoom === 1 ? 1.35 : 1; applyZoom(); };

      var btnSound = document.getElementById('btn-sound');
      function updateSoundBtn() {
        btnSound.textContent = soundOn ? '🔊 Âm thanh' : '🔇 Tắt tiếng';
        btnSound.classList.toggle('active', soundOn);
      }
      updateSoundBtn();
      btnSound.onclick = function() { soundOn = !soundOn; updateSoundBtn(); };

      var btnAuto = document.getElementById('btn-auto');
      btnAuto.onclick = function() {
        if (autoTimer) {
          clearInterval(autoTimer); autoTimer = null;
          btnAuto.classList.remove('active'); btnAuto.textContent = '▶ Tự lật';
        } else {
          btnAuto.classList.add('active'); btnAuto.textContent = '⏸ Dừng lật';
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
      };
      thumbs.forEach(function(btn) {
        btn.onclick = function() { goToPage(parseInt(btn.dataset.page, 10)); };
      });

      document.getElementById('btn-fullscreen').onclick = function() {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen();
        else document.exitFullscreen();
      };

      function handleResponsiveRefit() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function() { mountViewer(); }, 180);
      }
      window.addEventListener('resize', handleResponsiveRefit);
      document.addEventListener('fullscreenchange', handleResponsiveRefit);

      window.addEventListener('keydown', function(e) {
        if (document.activeElement === pageInput) return;
        if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); goNext(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
        else if (e.key === 'f' || e.key === 'F') { document.getElementById('btn-fullscreen').click(); }
        else if (e.key === '0') { btnFitScreen.click(); }
      });

      mountViewer();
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
  };

  const pageSources: string[] = [];
  let aspectW = 840;
  let aspectH = 1188;

  for (let i = 0; i < doc.pages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / doc.pages.length) * 85),
      `Đang tối ưu & nhúng trang ${i + 1} / ${doc.pages.length}...`
    );
    const opt = await optimizePageImage(
      doc.pages[i].imageUrl,
      opts.maxWidth,
      opts.quality
    );
    if (i === 0) {
      aspectW = opt.width;
      aspectH = opt.height;
    }
    pageSources.push(opt.dataUrl);
  }

  onProgress?.(92, 'Đang đóng gói động cơ StPageFlip 2 trang + Fit màn hình...');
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
  };

  const zip = new JSZip();
  zip.file('js/page-flip.browser.js', pageFlipBrowserCode);

  const pagePaths: string[] = [];
  let aspectW = 840;
  let aspectH = 1188;

  for (let i = 0; i < doc.pages.length; i++) {
    onProgress?.(
      Math.round(((i + 0.5) / doc.pages.length) * 80),
      `Đang đóng gói trang ${i + 1} / ${doc.pages.length}...`
    );
    const opt = await optimizePageImage(
      doc.pages[i].imageUrl,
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
