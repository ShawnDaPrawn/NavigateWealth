/**
 * Brand / Corporate Identity — Service Layer
 *
 * Manages logo variants, colour palettes, typography config, brand collateral,
 * and brand guidelines.  Binary assets live in Supabase Storage; metadata and
 * configuration live in the KV store.
 *
 * Guidelines:
 *   SS4.2  — Backend module structure (service owns business logic & KV access)
 *   SS5.4  — KV key naming conventions
 *   SS12.3 — Multi-entry consistency
 */

import * as kv from './kv_store.tsx';
import { createModuleLogger } from './stderr-logger.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';
import { APIError } from './error.middleware.ts';

const log = createModuleLogger('brand-service');

// ============================================================================
// CONSTANTS
// ============================================================================

const BUCKET_NAME = 'make-91ed8379-brand-assets';

/** Lazy Supabase admin client */
const getSupabase = () =>
  createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '');

/**
 * Remove stored brand files before their entry goes, and refuse when Storage
 * does: dropping the entry anyway left the files stored with nothing pointing
 * at them. A file that is already missing is no error here.
 */
async function removeBrandFiles(
  supabase: ReturnType<typeof getSupabase>,
  paths: string[],
  noun: 'logo' | 'file',
): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET_NAME).remove(paths);
  if (error) {
    log.error('Brand asset removal failed', error);
    throw new APIError(
      `The ${noun} could not be removed from storage, so it is still there. Please try again.`,
      502,
      'BRAND_ASSET_REMOVE_FAILED',
    );
  }
}

// ============================================================================
// KV KEYS
// ============================================================================

const KEYS = {
  logosMetadata: 'brand:logos:metadata',
  colourPalette: 'brand:colours:palette',
  typographyConfig: 'brand:typography:config',
  collateralIndex: 'brand:collateral:index',
  guidelineRules: 'brand:guidelines:rules',
  guidelineVoice: 'brand:guidelines:voice',
  guidelinePdf: 'brand:guidelines:pdf',
  lastUpdated: 'brand:meta:last_updated',
} as const;

// ============================================================================
// TYPES
// ============================================================================

export interface LogoEntry {
  id: string;
  variant:
    | 'light_combined_1'
    | 'light_combined_2'
    | 'light_icon_only'
    | 'light_logo_only'
    | 'dark_combined_1'
    | 'dark_combined_2'
    | 'dark_icon_only'
    | 'dark_logo_only';
  label: string;
  assets: {
    format: 'png' | 'jpeg' | 'svg' | 'pdf';
    fileName: string;
    storagePath: string;
    mimeType: string;
    fileSize: number;
    uploadedAt: string;
    uploadedBy: string;
  }[];
  fileName: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  width?: number;
  height?: number;
  hasTransparency?: boolean;
  usageNotes: string;
  uploadedAt: string;
  uploadedBy: string;
  previousVersions?: { storagePath: string; uploadedAt: string; uploadedBy: string }[];
}

export interface ColourSwatch {
  id: string;
  name: string;
  hex: string;
  rgb: { r: number; g: number; b: number };
  cmyk?: { c: number; m: number; y: number; k: number };
  group: 'primary' | 'secondary' | 'accent' | 'neutral' | 'semantic';
  order: number;
}

export interface ColourPalette {
  swatches: ColourSwatch[];
  updatedAt: string;
  updatedBy: string;
}

export interface TypographyConfig {
  fonts: {
    id: string;
    role: 'heading' | 'body' | 'mono' | 'display';
    family: string;
    weights: number[];
    fallback: string;
  }[];
  scale: {
    token: string;
    label: string;
    size: string;
    lineHeight: string;
    weight: number;
  }[];
  notes: string;
  updatedAt: string;
  updatedBy: string;
}

export interface CollateralItem {
  id: string;
  name: string;
  category:
    | 'letterhead'
    | 'email_banner'
    | 'social_template'
    | 'watermark'
    | 'presentation'
    | 'business_card'
    | 'other';
  description: string;
  fileName: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  width?: number;
  height?: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface BrandRule {
  id: string;
  title: string;
  description: string;
  doImagePath?: string;
  dontImagePath?: string;
  order: number;
}

export interface BrandGuidelines {
  rules: BrandRule[];
  voice: {
    tone: string;
    terminology: string;
    notes: string;
  };
  pdfStoragePath?: string;
  pdfFileName?: string;
  lastReviewedAt?: string;
  updatedAt: string;
  updatedBy: string;
}

export interface BrandSummary {
  logoCount: number;
  colourCount: number;
  collateralCount: number;
  lastUpdated: string | null;
}

// ============================================================================
// SERVICE
// ============================================================================

export class BrandService {
  private getDisplayAsset(
    entry: Pick<
      LogoEntry,
      'assets' | 'storagePath' | 'fileName' | 'mimeType' | 'fileSize' | 'uploadedAt' | 'uploadedBy'
    >,
  ) {
    if (entry.assets.length > 0) {
      return (
        entry.assets.find((asset) => asset.format === 'png') ||
        entry.assets.find((asset) => asset.format === 'svg') ||
        entry.assets.find((asset) => asset.format === 'jpeg') ||
        entry.assets.find((asset) => asset.format === 'pdf') ||
        entry.assets[0]
      );
    }

    return {
      format: 'png' as const,
      fileName: entry.fileName,
      storagePath: entry.storagePath,
      mimeType: entry.mimeType,
      fileSize: entry.fileSize,
      uploadedAt: entry.uploadedAt,
      uploadedBy: entry.uploadedBy,
    };
  }

  private normalizeLogoEntry(entry: LogoEntry): LogoEntry {
    const assets =
      entry.assets && entry.assets.length > 0
        ? entry.assets
        : [
            {
              format: (entry.mimeType === 'application/pdf'
                ? 'pdf'
                : entry.mimeType === 'image/svg+xml'
                  ? 'svg'
                  : entry.mimeType === 'image/jpeg'
                    ? 'jpeg'
                    : 'png') as 'png' | 'jpeg' | 'svg' | 'pdf',
              fileName: entry.fileName,
              storagePath: entry.storagePath,
              mimeType: entry.mimeType,
              fileSize: entry.fileSize,
              uploadedAt: entry.uploadedAt,
              uploadedBy: entry.uploadedBy,
            },
          ];

    const displayAsset = this.getDisplayAsset({
      assets,
      storagePath: entry.storagePath,
      fileName: entry.fileName,
      mimeType: entry.mimeType,
      fileSize: entry.fileSize,
      uploadedAt: entry.uploadedAt,
      uploadedBy: entry.uploadedBy,
    });

    return {
      ...entry,
      assets,
      fileName: displayAsset.fileName,
      storagePath: displayAsset.storagePath,
      mimeType: displayAsset.mimeType,
      fileSize: displayAsset.fileSize,
      uploadedAt: displayAsset.uploadedAt,
      uploadedBy: displayAsset.uploadedBy,
    };
  }
  // ------------------------------------------------------------------
  // Bucket — idempotent creation
  // ------------------------------------------------------------------

  async ensureBucket(): Promise<void> {
    const supabase = getSupabase();
    const { data: buckets } = await supabase.storage.listBuckets();
    const exists = buckets?.some((b: { name: string }) => b.name === BUCKET_NAME);
    if (!exists) {
      const { error } = await supabase.storage.createBucket(BUCKET_NAME, { public: false });
      if (error) log.error('Failed to create brand assets bucket:', error);
      else log.info('Created brand assets bucket');
    }
  }

  // ------------------------------------------------------------------
  // Summary (stat cards)
  // ------------------------------------------------------------------

  async getSummary(): Promise<BrandSummary> {
    const [logos, palette, collateral, lastUpdated] = await Promise.all([
      kv.get(KEYS.logosMetadata),
      kv.get(KEYS.colourPalette),
      kv.get(KEYS.collateralIndex),
      kv.get(KEYS.lastUpdated),
    ]);
    const logoArr = (logos as LogoEntry[] | null) || [];
    const paletteObj = palette as ColourPalette | null;
    const collateralArr = (collateral as CollateralItem[] | null) || [];
    return {
      logoCount: logoArr.length,
      colourCount: paletteObj?.swatches?.length || 0,
      collateralCount: collateralArr.length,
      lastUpdated: (lastUpdated as string) || null,
    };
  }

  private async touchLastUpdated(): Promise<void> {
    await kv.set(KEYS.lastUpdated, new Date().toISOString());
  }

  // ------------------------------------------------------------------
  // LOGOS
  // ------------------------------------------------------------------

  async getLogos(): Promise<LogoEntry[]> {
    const data = await kv.get(KEYS.logosMetadata);
    return ((data as LogoEntry[] | null) || []).map((entry) => this.normalizeLogoEntry(entry));
  }

  async upsertLogo(entry: LogoEntry): Promise<LogoEntry[]> {
    const logos = await this.getLogos();
    const idx = logos.findIndex((l) => l.variant === entry.variant);
    const normalizedEntry = this.normalizeLogoEntry(entry);
    if (idx >= 0) {
      const prev = logos[idx];
      const existingAssets = prev.assets || [];
      const incomingFormats = new Set(normalizedEntry.assets.map((asset) => asset.format));
      const mergedAssets = [
        ...existingAssets.filter((asset) => !incomingFormats.has(asset.format)),
        ...normalizedEntry.assets,
      ];
      logos[idx] = this.normalizeLogoEntry({
        ...prev,
        ...normalizedEntry,
        assets: mergedAssets,
        usageNotes: normalizedEntry.usageNotes,
        label: normalizedEntry.label,
      });
    } else {
      logos.push(normalizedEntry);
    }
    await Promise.all([kv.set(KEYS.logosMetadata, logos), this.touchLastUpdated()]);
    return logos;
  }

  async deleteLogo(variant: string): Promise<LogoEntry[]> {
    let logos = await this.getLogos();
    const target = logos.find((l) => l.variant === variant);
    if (target) {
      // Delete from storage
      const supabase = getSupabase();
      const pathsToDelete = target.assets?.length
        ? target.assets.map((asset) => asset.storagePath)
        : [target.storagePath];
      if (target.previousVersions) {
        pathsToDelete.push(...target.previousVersions.map((v) => v.storagePath));
      }
      await removeBrandFiles(supabase, pathsToDelete, 'logo');
    }
    logos = logos.filter((l) => l.variant !== variant);
    await Promise.all([kv.set(KEYS.logosMetadata, logos), this.touchLastUpdated()]);
    return logos;
  }

  /** Download raw bytes for a brand asset (e.g. a logo) for server-side embedding. */
  async downloadBrandAsset(storagePath: string): Promise<Uint8Array | null> {
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase.storage.from(BUCKET_NAME).download(storagePath);
      if (error || !data) {
        log.warn('Failed to download brand asset', { storagePath, error: error?.message });
        return null;
      }
      return new Uint8Array(await data.arrayBuffer());
    } catch (error) {
      log.warn('Brand asset download error', { storagePath, error: String(error) });
      return null;
    }
  }

  async getLogoSignedUrl(storagePath: string): Promise<string | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .createSignedUrl(storagePath, 3600); // 1 hour
    if (error) {
      log.error('Failed to create signed URL:', error);
      return null;
    }
    return data.signedUrl;
  }

  // ------------------------------------------------------------------
  // COLOURS
  // ------------------------------------------------------------------

  async getColourPalette(): Promise<ColourPalette | null> {
    const data = await kv.get(KEYS.colourPalette);
    return (data as ColourPalette | null) || null;
  }

  async saveColourPalette(palette: ColourPalette): Promise<ColourPalette> {
    await Promise.all([kv.set(KEYS.colourPalette, palette), this.touchLastUpdated()]);
    return palette;
  }

  // ------------------------------------------------------------------
  // TYPOGRAPHY
  // ------------------------------------------------------------------

  async getTypography(): Promise<TypographyConfig | null> {
    const data = await kv.get(KEYS.typographyConfig);
    return (data as TypographyConfig | null) || null;
  }

  async saveTypography(config: TypographyConfig): Promise<TypographyConfig> {
    await Promise.all([kv.set(KEYS.typographyConfig, config), this.touchLastUpdated()]);
    return config;
  }

  // ------------------------------------------------------------------
  // COLLATERAL
  // ------------------------------------------------------------------

  async getCollateral(): Promise<CollateralItem[]> {
    const data = await kv.get(KEYS.collateralIndex);
    return (data as CollateralItem[] | null) || [];
  }

  async upsertCollateral(item: CollateralItem): Promise<CollateralItem[]> {
    const items = await this.getCollateral();
    const idx = items.findIndex((c) => c.id === item.id);
    if (idx >= 0) {
      items[idx] = item;
    } else {
      items.push(item);
    }
    await Promise.all([kv.set(KEYS.collateralIndex, items), this.touchLastUpdated()]);
    return items;
  }

  async deleteCollateral(id: string): Promise<CollateralItem[]> {
    let items = await this.getCollateral();
    const target = items.find((c) => c.id === id);
    if (target) {
      await removeBrandFiles(getSupabase(), [target.storagePath], 'file');
    }
    items = items.filter((c) => c.id !== id);
    await Promise.all([kv.set(KEYS.collateralIndex, items), this.touchLastUpdated()]);
    return items;
  }

  async getCollateralSignedUrl(storagePath: string): Promise<string | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .createSignedUrl(storagePath, 3600);
    if (error) {
      log.error('Failed to create collateral signed URL:', error);
      return null;
    }
    return data.signedUrl;
  }

  // ------------------------------------------------------------------
  // GUIDELINES
  // ------------------------------------------------------------------

  async getGuidelines(): Promise<BrandGuidelines | null> {
    const [rules, voice, pdf] = await Promise.all([
      kv.get(KEYS.guidelineRules),
      kv.get(KEYS.guidelineVoice),
      kv.get(KEYS.guidelinePdf),
    ]);
    if (!rules && !voice && !pdf) return null;
    return {
      rules: (rules as BrandRule[] | null) || [],
      voice: (voice as BrandGuidelines['voice'] | null) || { tone: '', terminology: '', notes: '' },
      ...((pdf as { pdfStoragePath?: string; pdfFileName?: string; lastReviewedAt?: string }) ||
        {}),
      updatedAt: '',
      updatedBy: '',
    };
  }

  async saveGuidelineRules(rules: BrandRule[], _updatedBy: string): Promise<void> {
    await Promise.all([kv.set(KEYS.guidelineRules, rules), this.touchLastUpdated()]);
  }

  async saveGuidelineVoice(voice: BrandGuidelines['voice'], _updatedBy: string): Promise<void> {
    await Promise.all([kv.set(KEYS.guidelineVoice, voice), this.touchLastUpdated()]);
  }

  async saveGuidelinePdf(meta: { pdfStoragePath: string; pdfFileName: string }): Promise<void> {
    await Promise.all([kv.set(KEYS.guidelinePdf, meta), this.touchLastUpdated()]);
  }

  // ------------------------------------------------------------------
  // FILE UPLOAD (shared helper)
  // ------------------------------------------------------------------

  async uploadFile(
    file: Uint8Array,
    path: string,
    contentType: string,
  ): Promise<{ storagePath: string }> {
    await this.ensureBucket();
    const supabase = getSupabase();
    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(path, file, { contentType, upsert: true });
    if (error) {
      log.error('Upload failed:', error);
      throw new Error(`File upload failed: ${error.message}`);
    }
    return { storagePath: path };
  }
}
