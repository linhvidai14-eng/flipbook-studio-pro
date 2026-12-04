import JSZip from 'jszip';
import type { BookDocument, BookPage } from '../types';
import { buildPdfFromPages, loadImageElement, uid } from './pdfEngine';

const EMU_PER_INCH = 914400;

interface TransformBox {
  x: number;
  y: number;
  w: number;
  h: number;
  rotDeg?: number;
}

function getLocalName(el: Element): string {
  return el.localName || el.nodeName.split(':').pop() || '';
}

function findDirectChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    if (getLocalName(parent.children[i]) === localName) {
      return parent.children[i];
    }
  }
  return null;
}

function findDescendant(parent: Element, localName: string): Element | null {
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (getLocalName(all[i]) === localName) return all[i];
  }
  return null;
}

function findDescendants(parent: Element, localName: string): Element[] {
  const all = parent.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (getLocalName(all[i]) === localName) out.push(all[i]);
  }
  return out;
}

function resolveColor(
  fillParent: Element | null,
  themeColors: Record<string, string>,
  fallback: string | null = null
): string | null {
  if (!fillParent) return fallback;
  const srgb = findDescendant(fillParent, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val) return `#${val}`;
  }
  const scheme = findDescendant(fillParent, 'schemeClr');
  if (scheme) {
    const val = scheme.getAttribute('val') || '';
    if (themeColors[val]) return themeColors[val];
    if (val === 'bg1' || val === 'lt1') return themeColors.lt1 || '#ffffff';
    if (val === 'tx1' || val === 'dk1') return themeColors.dk1 || '#0f172a';
    if (val === 'bg2' || val === 'lt2') return themeColors.lt2 || '#f1f5f9';
    if (val === 'tx2' || val === 'dk2') return themeColors.dk2 || '#334155';
  }
  return fallback;
}

function extractBox(xfrm: Element | null): TransformBox | null {
  if (!xfrm) return null;
  const off = findDirectChild(xfrm, 'off');
  const ext = findDirectChild(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = Number(off.getAttribute('x') || 0);
  const y = Number(off.getAttribute('y') || 0);
  const w = Number(ext.getAttribute('cx') || 0);
  const h = Number(ext.getAttribute('cy') || 0);
  const rotRaw = Number(xfrm.getAttribute('rot') || 0);
  return { x, y, w, h, rotDeg: rotRaw ? rotRaw / 60000 : 0 };
}

function parseRels(xmlText: string | null): Record<string, string> {
  const map: Record<string, string> = {};
  if (!xmlText) return map;
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const rels = findDescendants(doc.documentElement, 'Relationship');
  for (const r of rels) {
    const id = r.getAttribute('Id');
    const target = r.getAttribute('Target');
    if (id && target) map[id] = target;
  }
  return map;
}

function resolveZipPath(baseDir: string, relTarget: string): string {
  const combined = relTarget.startsWith('/')
    ? relTarget.slice(1)
    : `${baseDir}/${relTarget}`;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function guessMimeFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  return 'image/png';
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [''];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Parse and render a PowerPoint (.pptx) file into crisp BookPages + integrated PDF buffer
export async function loadPptxToBook(
  file: File,
  onProgress?: (percent: number, label: string) => void
): Promise<BookDocument> {
  onProgress?.(5, 'Đang giải nén tệp PowerPoint (.pptx)...');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const presXmlText = await zip.file('ppt/presentation.xml')?.async('string');
  if (!presXmlText) {
    throw new Error('Tệp .pptx không hợp lệ (thiếu ppt/presentation.xml).');
  }
  const presRelsText =
    (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) || null;
  const presRels = parseRels(presRelsText);
  const presDoc = new DOMParser().parseFromString(presXmlText, 'application/xml');

  // Slide size in EMUs (default 16:9 widescreen 12192000 x 6858000)
  const sldSz = findDescendant(presDoc.documentElement, 'sldSz');
  const slideWidthEmu = Number(sldSz?.getAttribute('cx') || 12192000);
  const slideHeightEmu = Number(sldSz?.getAttribute('cy') || 6858000);

  const canvasW = 1440;
  const canvasH = Math.max(600, Math.round((slideHeightEmu / slideWidthEmu) * canvasW));
  const scaleX = canvasW / slideWidthEmu;
  const scaleY = canvasH / slideHeightEmu;
  const ptToPx = (canvasW / (slideWidthEmu / EMU_PER_INCH)) / 72;

  // Parse theme colors if available
  const themeColors: Record<string, string> = {
    lt1: '#ffffff',
    dk1: '#0f172a',
    lt2: '#f1f5f9',
    dk2: '#334155',
    accent1: '#2563eb',
    accent2: '#f59e0b',
    accent3: '#10b981',
    accent4: '#8b5cf6',
    accent5: '#ec4899',
    accent6: '#06b6d4',
  };
  const themeXmlText = await zip.file('ppt/theme/theme1.xml')?.async('string');
  if (themeXmlText) {
    const themeDoc = new DOMParser().parseFromString(themeXmlText, 'application/xml');
    const clrScheme = findDescendant(themeDoc.documentElement, 'clrScheme');
    if (clrScheme) {
      for (let i = 0; i < clrScheme.children.length; i++) {
        const ch = clrScheme.children[i];
        const key = getLocalName(ch);
        const srgb = findDescendant(ch, 'srgbClr');
        const sys = findDescendant(ch, 'sysClr');
        const hex = srgb?.getAttribute('val') || sys?.getAttribute('lastClr');
        if (hex) themeColors[key] = `#${hex}`;
      }
    }
  }

  // Ordered slide file paths from sldIdLst
  const slidePaths: string[] = [];
  const sldIds = findDescendants(presDoc.documentElement, 'sldId');
  for (const sldId of sldIds) {
    const rId =
      sldId.getAttribute('r:id') ||
      sldId.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id'
      );
    if (rId && presRels[rId]) {
      slidePaths.push(resolveZipPath('ppt', presRels[rId]));
    }
  }

  // Fallback: scan ppt/slides/slide*.xml numerically
  if (slidePaths.length === 0) {
    Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .forEach((p) => slidePaths.push(p));
  }

  if (slidePaths.length === 0) {
    throw new Error('Không tìm thấy trang chiếu (slide) nào trong tệp .pptx.');
  }

  // Image cache so shared media across slides decodes only once
  const mediaCache = new Map<string, HTMLImageElement | null>();
  const loadZipImage = async (zipPath: string): Promise<HTMLImageElement | null> => {
    if (mediaCache.has(zipPath)) return mediaCache.get(zipPath) || null;
    const entry = zip.file(zipPath);
    if (!entry) {
      mediaCache.set(zipPath, null);
      return null;
    }
    try {
      const b64 = await entry.async('base64');
      const mime = guessMimeFromPath(zipPath);
      const img = await loadImageElement(`data:${mime};base64,${b64}`);
      mediaCache.set(zipPath, img);
      return img;
    } catch {
      mediaCache.set(zipPath, null);
      return null;
    }
  };

  const pages: BookPage[] = [];
  const outline: BookDocument['outline'] = [];

  for (let idx = 0; idx < slidePaths.length; idx++) {
    onProgress?.(
      12 + Math.round(((idx + 0.5) / slidePaths.length) * 76),
      `Đang kết xuất trang chiếu ${idx + 1} / ${slidePaths.length}...`
    );

    const slidePath = slidePaths[idx];
    const slideXmlText = await zip.file(slidePath)?.async('string');
    if (!slideXmlText) continue;

    const slideDir = slidePath.substring(0, slidePath.lastIndexOf('/'));
    const slideFile = slidePath.substring(slidePath.lastIndexOf('/') + 1);
    const relsPath = `${slideDir}/_rels/${slideFile}.rels`;
    const slideRels = parseRels((await zip.file(relsPath)?.async('string')) || null);

    const slideDoc = new DOMParser().parseFromString(slideXmlText, 'application/xml');
    const cSld = findDescendant(slideDoc.documentElement, 'cSld');

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d')!;

    // 1. Background fill / image
    ctx.fillStyle = themeColors.lt1 || '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const bgEl = cSld ? findDirectChild(cSld, 'bg') : null;
    if (bgEl) {
      const bgPr = findDescendant(bgEl, 'bgPr');
      const bgSolid = bgPr ? findDirectChild(bgPr, 'solidFill') : null;
      const bgHex = resolveColor(bgSolid, themeColors);
      if (bgHex) {
        ctx.fillStyle = bgHex;
        ctx.fillRect(0, 0, canvasW, canvasH);
      }
      const bgBlip = bgPr ? findDescendant(bgPr, 'blip') : null;
      const bgEmbed =
        bgBlip?.getAttribute('r:embed') ||
        bgBlip?.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        );
      if (bgEmbed && slideRels[bgEmbed]) {
        const bgImg = await loadZipImage(resolveZipPath(slideDir, slideRels[bgEmbed]));
        if (bgImg) ctx.drawImage(bgImg, 0, 0, canvasW, canvasH);
      }
    }

    const slideTexts: string[] = [];

    const renderShapeTree = async (
      treeEl: Element,
      offsetX = 0,
      offsetY = 0,
      mulX = 1,
      mulY = 1
    ) => {
      for (let i = 0; i < treeEl.children.length; i++) {
        const node = treeEl.children[i];
        const tag = getLocalName(node);

        if (tag === 'grpSp') {
          const grpSpPr = findDirectChild(node, 'grpSpPr');
          const xfrm = grpSpPr ? findDirectChild(grpSpPr, 'xfrm') : null;
          const box = extractBox(xfrm);
          const chOff = xfrm ? findDirectChild(xfrm, 'chOff') : null;
          const chExt = xfrm ? findDirectChild(xfrm, 'chExt') : null;
          if (box && chOff && chExt) {
            const chX = Number(chOff.getAttribute('x') || 0);
            const chY = Number(chOff.getAttribute('y') || 0);
            const chW = Math.max(1, Number(chExt.getAttribute('cx') || box.w));
            const chH = Math.max(1, Number(chExt.getAttribute('cy') || box.h));
            const nextMulX = mulX * (box.w / chW);
            const nextMulY = mulY * (box.h / chH);
            const nextOffX = offsetX + box.x * mulX - chX * nextMulX;
            const nextOffY = offsetY + box.y * mulY - chY * nextMulY;
            await renderShapeTree(node, nextOffX, nextOffY, nextMulX, nextMulY);
          } else {
            await renderShapeTree(node, offsetX, offsetY, mulX, mulY);
          }
          continue;
        }

        if (tag === 'pic') {
          const spPr = findDirectChild(node, 'spPr');
          const box = extractBox(spPr ? findDirectChild(spPr, 'xfrm') : null);
          const blip = findDescendant(node, 'blip');
          const rEmbed =
            blip?.getAttribute('r:embed') ||
            blip?.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed'
            );
          if (box && rEmbed && slideRels[rEmbed]) {
            const img = await loadZipImage(resolveZipPath(slideDir, slideRels[rEmbed]));
            if (img) {
              const dx = (offsetX + box.x * mulX) * scaleX;
              const dy = (offsetY + box.y * mulY) * scaleY;
              const dw = box.w * mulX * scaleX;
              const dh = box.h * mulY * scaleY;
              ctx.save();
              if (box.rotDeg) {
                ctx.translate(dx + dw / 2, dy + dh / 2);
                ctx.rotate((box.rotDeg * Math.PI) / 180);
                ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
              } else {
                ctx.drawImage(img, dx, dy, dw, dh);
              }
              ctx.restore();
            }
          }
          continue;
        }

        if (tag === 'sp') {
          const spPr = findDirectChild(node, 'spPr');
          const box = extractBox(spPr ? findDirectChild(spPr, 'xfrm') : null);
          const dx = box ? (offsetX + box.x * mulX) * scaleX : 72;
          const dy = box ? (offsetY + box.y * mulY) * scaleY : 72;
          const dw = box ? box.w * mulX * scaleX : canvasW - 144;
          const dh = box ? box.h * mulY * scaleY : 160;

          // Shape geometry & fill
          const prstGeom = spPr ? findDirectChild(spPr, 'prstGeom') : null;
          const geomType = prstGeom?.getAttribute('prst') || 'rect';
          const solidFill = spPr ? findDirectChild(spPr, 'solidFill') : null;
          const fillHex = resolveColor(solidFill, themeColors);
          const ln = spPr ? findDirectChild(spPr, 'ln') : null;
          const strokeHex = ln
            ? resolveColor(findDirectChild(ln, 'solidFill'), themeColors)
            : null;

          if (box && (fillHex || strokeHex)) {
            ctx.save();
            if (box.rotDeg) {
              ctx.translate(dx + dw / 2, dy + dh / 2);
              ctx.rotate((box.rotDeg * Math.PI) / 180);
              ctx.translate(-(dx + dw / 2), -(dy + dh / 2));
            }
            ctx.beginPath();
            if (geomType === 'ellipse') {
              ctx.ellipse(dx + dw / 2, dy + dh / 2, dw / 2, dh / 2, 0, 0, Math.PI * 2);
            } else if (geomType === 'roundRect') {
              const r = Math.min(20, dw * 0.12, dh * 0.25);
              ctx.roundRect(dx, dy, dw, dh, r);
            } else {
              ctx.rect(dx, dy, dw, dh);
            }
            if (fillHex) {
              ctx.fillStyle = fillHex;
              ctx.fill();
            }
            if (strokeHex) {
              ctx.strokeStyle = strokeHex;
              ctx.lineWidth = Math.max(1.5, (Number(ln?.getAttribute('w') || 12700) / 12700) * 1.5);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Text body inside shape — measure, auto-fit to exact box (dw, dh), and clip strictly to prevent overlap!
          const txBody = findDirectChild(node, 'txBody');
          if (txBody) {
            const nvSpPr = findDirectChild(node, 'nvSpPr');
            const ph = nvSpPr ? findDescendant(nvSpPr, 'ph') : null;
            const phType = ph?.getAttribute('type') || '';
            const isTitle = phType === 'title' || phType === 'ctrTitle';

            const bodyPr = findDirectChild(txBody, 'bodyPr');
            const normAutofit = bodyPr ? findDirectChild(bodyPr, 'normAutofit') : null;
            const autofitScale = normAutofit?.getAttribute('fontScale')
              ? Math.max(0.45, Math.min(1, Number(normAutofit.getAttribute('fontScale')) / 100000))
              : 1;
            const lInsPx = bodyPr?.getAttribute('lIns')
              ? Number(bodyPr.getAttribute('lIns')) * scaleX
              : Math.min(14, dw * 0.03);
            const rInsPx = bodyPr?.getAttribute('rIns')
              ? Number(bodyPr.getAttribute('rIns')) * scaleX
              : Math.min(14, dw * 0.03);
            const tInsPx = bodyPr?.getAttribute('tIns')
              ? Number(bodyPr.getAttribute('tIns')) * scaleY
              : Math.min(8, dh * 0.05);
            const bInsPx = bodyPr?.getAttribute('bIns')
              ? Number(bodyPr.getAttribute('bIns')) * scaleY
              : Math.min(8, dh * 0.05);
            const anchor = bodyPr?.getAttribute('anchor') || 't';

            const paragraphs = Array.from(txBody.children).filter(
              (c) => getLocalName(c) === 'p'
            );

            // Step 1: Parse all paragraphs with accurate default font sizes
            interface ParsedPara {
              text: string;
              algn: CanvasTextAlign;
              fontPx: number;
              isBold: boolean;
              isItalic: boolean;
              color: string;
              spcAftPx: number;
            }
            const parsedParas: ParsedPara[] = [];

            for (const p of paragraphs) {
              const pPr = findDirectChild(p, 'pPr');
              const algnRaw = pPr?.getAttribute('algn') || (phType === 'ctrTitle' ? 'ctr' : 'l');
              const algn: CanvasTextAlign =
                algnRaw === 'ctr' ? 'center' : algnRaw === 'r' ? 'right' : 'left';
              const hasBullet =
                Boolean(pPr && findDirectChild(pPr, 'buChar')) ||
                Boolean(pPr && findDirectChild(pPr, 'buAutoNum'));
              const defRPr = pPr ? findDirectChild(pPr, 'defRPr') : null;
              const defSz = defRPr?.getAttribute('sz')
                ? Number(defRPr.getAttribute('sz')) / 100
                : null;

              const runs = Array.from(p.children).filter((c) => getLocalName(c) === 'r');
              let paraText = '';
              // Use tighter default (13pt for body/bullets instead of oversized 18pt so bullets never collide!)
              let fontSizePt = defSz || (isTitle ? 30 : 13.5);
              let foundExplicitSz = Boolean(defSz);
              let isBold = isTitle;
              let isItalic = false;
              let textColor =
                fillHex && isDarkHex(fillHex) ? '#ffffff' : themeColors.dk1 || '#0f172a';

              for (const r of runs) {
                const tEl = findDirectChild(r, 't');
                if (tEl?.textContent) paraText += tEl.textContent;
                const rPr = findDirectChild(r, 'rPr');
                if (rPr) {
                  const szAttr = rPr.getAttribute('sz');
                  if (szAttr) {
                    const pt = Math.max(8, Number(szAttr) / 100);
                    fontSizePt = foundExplicitSz ? Math.min(fontSizePt, pt) : pt;
                    foundExplicitSz = true;
                  }
                  if (rPr.getAttribute('b') === '1') isBold = true;
                  if (rPr.getAttribute('i') === '1') isItalic = true;
                  const rFill = findDirectChild(rPr, 'solidFill');
                  const c = resolveColor(rFill, themeColors);
                  if (c) textColor = c;
                }
              }

              const trimmed = paraText.trim();
              if (!trimmed) continue;
              slideTexts.push(trimmed);

              const displayText = hasBullet ? `• ${trimmed}` : trimmed;
              const fontPx = Math.max(
                10,
                Math.min(76, Math.round(fontSizePt * ptToPx * autofitScale))
              );
              parsedParas.push({
                text: displayText,
                algn,
                fontPx,
                isBold,
                isItalic,
                color: textColor,
                spcAftPx: Math.round(fontPx * 0.24),
              });
            }

            if (parsedParas.length > 0) {
              const maxTextW = Math.max(40, dw - lInsPx - rInsPx);
              const maxTextH = Math.max(16, dh - tInsPx - bInsPx);

              // Step 2: Measure & auto-shrink scaleFactor so text ALWAYS fits neatly inside (dw, dh) with ZERO overlap!
              const layoutAtScale = (sf: number) => {
                let totalH = 0;
                const laidOut = parsedParas.map((pp) => {
                  const fPx = Math.max(9, Math.round(pp.fontPx * sf));
                  const lh = Math.round(fPx * 1.24);
                  ctx.font = `${pp.isItalic ? 'italic ' : ''}${pp.isBold ? '700 ' : '400 '}${fPx}px "Be Vietnam Pro", "Segoe UI", Arial, sans-serif`;
                  const lines = wrapTextLines(ctx, pp.text, maxTextW);
                  const gap = Math.round(pp.spcAftPx * sf);
                  totalH += lines.length * lh + gap;
                  return { pp, fPx, lh, lines, gap };
                });
                return { totalH, laidOut };
              };

              let scaleFit = 1.0;
              let measured = layoutAtScale(scaleFit);
              while (measured.totalH > maxTextH * 1.04 && scaleFit > 0.56) {
                scaleFit = +(scaleFit - 0.06).toFixed(2);
                measured = layoutAtScale(scaleFit);
              }

              // Vertical anchor alignment (top / middle / bottom)
              let cursorY = dy + tInsPx;
              if (anchor === 'ctr' && measured.totalH < maxTextH) {
                cursorY = dy + tInsPx + (maxTextH - measured.totalH) / 2;
              } else if (anchor === 'b' && measured.totalH < maxTextH) {
                cursorY = dy + dh - bInsPx - measured.totalH;
              }

              // Step 3: Clip strictly to shape bounds so text NEVER bleeds over adjacent elements!
              ctx.save();
              ctx.beginPath();
              ctx.rect(dx - 2, dy - 2, dw + 4, dh + 4);
              ctx.clip();

              for (const item of measured.laidOut) {
                ctx.font = `${item.pp.isItalic ? 'italic ' : ''}${item.pp.isBold ? '700 ' : '400 '}${item.fPx}px "Be Vietnam Pro", "Segoe UI", Arial, sans-serif`;
                ctx.fillStyle = item.pp.color;
                ctx.textBaseline = 'top';
                ctx.textAlign = item.pp.algn;

                const drawX =
                  item.pp.algn === 'center'
                    ? dx + dw / 2
                    : item.pp.algn === 'right'
                      ? dx + dw - rInsPx
                      : dx + lInsPx;

                for (const line of item.lines) {
                  ctx.fillText(line, drawX, cursorY);
                  cursorY += item.lh;
                }
                cursorY += item.gap;
              }
              ctx.restore();
            }
          }
          continue;
        }

        if (tag === 'graphicFrame') {
          // Render PowerPoint tables (<a:tbl>) cleanly
          const xfrm = findDirectChild(node, 'xfrm');
          const box = extractBox(xfrm);
          const tbl = findDescendant(node, 'tbl');
          if (box && tbl) {
            const rows = findDescendants(tbl, 'tr');
            if (rows.length > 0) {
              const dx = (offsetX + box.x * mulX) * scaleX;
              const dy = (offsetY + box.y * mulY) * scaleY;
              const dw = box.w * mulX * scaleX;
              const dh = box.h * mulY * scaleY;
              const rowH = dh / rows.length;

              rows.forEach((tr, rIdx) => {
                const cells = Array.from(tr.children).filter(
                  (c) => getLocalName(c) === 'tc'
                );
                const colW = dw / Math.max(1, cells.length);
                cells.forEach((tc, cIdx) => {
                  const cx = dx + cIdx * colW;
                  const cy = dy + rIdx * rowH;
                  ctx.fillStyle = rIdx === 0 ? '#1e293b' : rIdx % 2 === 0 ? '#f8fafc' : '#ffffff';
                  ctx.fillRect(cx, cy, colW, rowH);
                  ctx.strokeStyle = '#cbd5e1';
                  ctx.lineWidth = 1;
                  ctx.strokeRect(cx, cy, colW, rowH);

                  const cellText = findDescendants(tc, 't')
                    .map((t) => t.textContent || '')
                    .join(' ')
                    .trim();
                  if (cellText) {
                    slideTexts.push(cellText);
                    ctx.fillStyle = rIdx === 0 ? '#ffffff' : '#1e293b';
                    ctx.font = `${rIdx === 0 ? '700' : '400'} 16px "Be Vietnam Pro", sans-serif`;
                    ctx.textBaseline = 'middle';
                    ctx.textAlign = 'left';
                    ctx.fillText(cellText.slice(0, 38), cx + 10, cy + rowH / 2);
                  }
                });
              });
            }
          }
        }
      }
    };

    const spTree = cSld ? findDirectChild(cSld, 'spTree') : null;
    if (spTree) {
      await renderShapeTree(spTree);
    }

    const firstHeading = slideTexts[0]?.slice(0, 64) || `Slide ${idx + 1}`;
    outline.push({ title: firstHeading, pageNumber: idx + 1, level: 0 });

    pages.push({
      id: uid('pptx_slide'),
      pageNumber: idx + 1,
      imageUrl: canvas.toDataURL('image/jpeg', 0.92),
      width: canvasW,
      height: canvasH,
      text: slideTexts.join('\n'),
      rotation: 0,
    });
  }

  onProgress?.(92, 'Đang tạo bộ đệm PDF tích hợp cho PowerPoint...');
  const pdfBytes = await buildPdfFromPages(pages);
  onProgress?.(100, 'Hoàn tất!');

  const title = file.name.replace(/\.pptx$/i, '');
  return {
    id: uid('pptx_doc'),
    title,
    author: 'PowerPoint Presentation',
    sourceType: 'pptx',
    fileName: file.name,
    fileSize: file.size,
    pdfBytes,
    pages,
    outline,
    createdAt: Date.now(),
  };
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 135;
}
