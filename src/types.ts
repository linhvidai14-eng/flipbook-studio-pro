export type ActiveTab =
  | 'flipbook'
  | 'history'
  | 'compressor'
  | 'editor'
  | 'translator'
  | 'voice'
  | 'summarizer'
  | 'converter'
  | 'admin';

export type DeskTheme = 'dark' | 'warm' | 'light' | 'emerald';

export type ReadMode = 'flipbook' | 'single' | 'scroll';

export type FlipbookStyle =
  | 'book-hard'      // Sách 2 trang bìa cứng (StPageFlip 2-page spread + hard cover)
  | 'magazine-soft'  // Tạp chí / Hồ sơ năng lực 2 trang mở phẳng (2-page soft cover)
  | 'single-flip'    // Lật từng tờ 1 trang (Single sheet flip)
  | 'cards-3d';      // Trình chiếu 3D CoverFlow (modern 3D perspective slider)

export type FitMode = 'fit-screen' | 'fit-width' | 'fit-height' | 'actual';

export interface PageTextBlock {
  id: string;
  text: string;
  // Normalized coordinates (0..1) relative to page width & height
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number; // relative to 1000px base height
}

export interface BookPage {
  id: string;
  pageNumber: number;
  imageUrl: string;
  width: number;
  height: number;
  text: string;
  textBlocks?: PageTextBlock[];
  rotation: number; // 0, 90, 180, 270
}

export interface BookOutlineItem {
  title: string;
  pageNumber: number;
  level: number;
}

export interface BookDocument {
  id: string;
  title: string;
  author: string;
  sourceType: 'pdf' | 'images' | 'docx' | 'pptx' | 'markdown' | 'sample';
  fileName: string;
  fileSize: number;
  pdfBytes?: Uint8Array;
  pages: BookPage[];
  outline: BookOutlineItem[];
  createdAt: number;
}

export interface HistoryEntryMeta {
  id: string;
  title: string;
  author: string;
  sourceType: BookDocument['sourceType'];
  fileName: string;
  fileSize: number;
  pageCount: number;
  coverUrl: string;
  savedAt: number;
  lastOpenedAt: number;
  pinned?: boolean;
  flipStyle?: FlipbookStyle;
}

export interface FlipbookSettings {
  style: FlipbookStyle;
  spreadMode: 'double' | 'single';
  fitMode: FitMode;
  showCover: boolean;
  flippingTime: number; // ms
  maxShadowOpacity: number; // 0 to 1
  soundEnabled: boolean;
  deskTheme: DeskTheme;
  autoFlip: boolean;
  autoFlipSeconds: number;
  showPageNumbers: boolean;
}

export type AnnotationTool =
  | 'select'
  | 'hand'
  | 'edit-pdf-text'
  | 'text'
  | 'mosaic'
  | 'pen'
  | 'highlight'
  | 'rect';

export interface AnnotationItem {
  id: string;
  type: 'text' | 'text-replace' | 'mosaic' | 'pen' | 'highlight' | 'rect';
  color: string;
  strokeWidth: number;
  opacity: number;
  filled?: boolean; // For 'rect': false = Line border, true = Solid/Translucent Fill
  // Normalized coordinates (0..1) relative to page width & height
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
  fontSize?: number; // relative to 1000px base height
  bold?: boolean;
  italic?: boolean;
  bgColor?: string; // optional box fill (used for text background or PDF text-replace patch)
  bgOpacity?: number;
  // Original box covered by text-replace
  patchX?: number;
  patchY?: number;
  patchW?: number;
  patchH?: number;
  // Circular mosaic brush properties
  brushRadius?: number; // relative to 1000px base width
  mosaicSize?: number;  // square tile size relative to 1000px base width
  points?: Array<{ x: number; y: number }>;
}

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  color: string;
  opacity: number;
  fontSize: number;
  angle: number;
}

export interface PageNumberConfig {
  enabled: boolean;
  format: 'simple' | 'ofTotal' | 'vietnamese';
  position: 'bottom-center' | 'bottom-right' | 'top-right';
  fontSize: number;
}

export interface SummaryResult {
  executiveSummary: string;
  keyPoints: Array<{ text: string; pageNumber: number; score: number }>;
  keywords: Array<{ word: string; count: number }>;
  headings: Array<{ title: string; pageNumber: number }>;
  stats: {
    pageCount: number;
    wordCount: number;
    charCount: number;
    sentenceCount: number;
    readingMinutes: number;
  };
}

export interface CompressionOptions {
  preset: 'extreme' | 'balanced' | 'high' | 'custom';
  dpi: number;
  quality: number; // 0.3..0.95
  grayscale: boolean;
  stripMetadata: boolean;
}

export interface CompressionResult {
  bytes: Uint8Array;
  originalSize: number;
  compressedSize: number;
  savingsPercent: number;
  pageCount: number;
  previewOriginalUrl?: string;
  previewCompressedUrl?: string;
}
