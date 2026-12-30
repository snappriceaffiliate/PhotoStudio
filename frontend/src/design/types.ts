/** Album Design data. Positions are fractions of the open spread (both pages together). */

export interface Slot {
  x: number; y: number; w: number; h: number;
  /** From a PSD template: the drawing order, and a picture of the frame's shape if it is no rectangle. */
  z?: number; mask?: string;
}

/** A picture from a PSD template: the page's background (z = 0), or a decoration that lies over photos. */
export interface Art { name: string; x: number; y: number; w: number; h: number; z: number }
export type ArtUrls = Record<string, { full: string; screen: string; layers?: string }>;
/** The page's frames, and the PSD pictures that belong with them. */
export interface Layout {
  slots: Slot[]; art?: Art[];
  /** The file with the PSD's own layers, for the photo editor. */
  layers?: string;
}

/** Light and retouching settings. -100 to 100, except skin, vignette and auto: 0 to 100. */
export interface Look {
  exposure: number; contrast: number; highlights: number; shadows: number;
  warmth: number; saturation: number; skin: number; vignette: number;
  /** How much of the automatic light correction to apply. */
  auto: number;
}

export interface PlacedPhoto { id: string; cx: number; cy: number; zoom: number; look: Look }

export interface Style { background: string; gap: number; radius: number; border: number; border_color: string }

export interface Edited { name: string; width: number; height: number }

export interface AlbumPage extends Layout { id: string; photos: PlacedPhoto[]; style: Style; edited?: Edited | null }

export interface AlbumPhoto {
  id: string; filename: string; relative_path: string; width: number | null; height: number | null;
  has_hq: boolean; thumb_url: string; preview_url: string;
}

export type DesignStatus = 'draft' | 'shared' | 'changes' | 'approved';

export interface DesignSummary {
  id: string; title: string; event_id: string; event_title: string; from_folder: boolean; status: DesignStatus; page_count: number;
  share_token: string | null; client_comment: string; answered_at: string | null; updated_at: string;
}

export interface Design extends DesignSummary {
  pages: AlbumPage[]; photos: AlbumPhoto[]; watermarked: boolean; edited_urls: Record<string, string>; art_urls?: ArtUrls;
}

export interface TemplateData { style: Style; layouts: Layout[] }
export interface Template { id: string; name: string; note?: string; data: TemplateData; art_urls?: ArtUrls }
export interface LookPreset { id: string; name: string; data: Look }

export const STATUS_LABELS: Record<DesignStatus, string> = {
  draft: 'Designing', shared: 'With the client', changes: 'Changes asked', approved: 'Approved',
};

/** The server's limit. */
export const MAX_PAGES = 80;

/** The prototype makes one album size: 12 × 36 inches open, printed at 300 dots per inch. */
export const SHEET = { width: 36, height: 12, dpi: 300, label: '12 × 36 inch' };
export const ASPECT = SHEET.width / SHEET.height;
export const PRINT_WIDTH = SHEET.width * SHEET.dpi;
/** Pages open in the photo editor at 200 dots per inch: at 300, the layers of one page need more
 * than 1 GB of memory, and the editor stops to warn about it. */
export const EDIT_WIDTH = SHEET.width * 200;
