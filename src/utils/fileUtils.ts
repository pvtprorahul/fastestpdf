export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB per file

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_PDF_TYPES = ['application/pdf'] as const;

export type AllowedImageMime = (typeof ALLOWED_IMAGE_TYPES)[number];

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function sanitizeFilename(name: string, fallback = 'fastestpdf-file'): string {
  const withoutExt = name.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
  return cleaned || fallback;
}

export function truncateDisplayName(name: string, max = 38): string {
  if (name.length <= max) return name;
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx > 0 && name.length - dotIdx <= 6) {
    const ext = name.slice(dotIdx);
    const base = name.slice(0, Math.max(8, max - ext.length - 3));
    return `${base}...${ext}`;
  }
  return `${name.slice(0, max - 3)}...`;
}

async function readHeaderBytes(file: File, length = 12): Promise<Uint8Array> {
  const buffer = await file.slice(0, length).arrayBuffer();
  return new Uint8Array(buffer);
}

function matchesJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function matchesPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function matchesWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

function matchesPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

export async function validateImageFile(file: File): Promise<ValidationResult> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as AllowedImageMime)) {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" is not a supported image format. Please choose JPG, PNG, or WebP.`,
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" appears to be empty.`,
    };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" exceeds the 50 MB per-file safety limit.`,
    };
  }

  try {
    const header = await readHeaderBytes(file, 12);
    const signatureValid =
      (file.type === 'image/jpeg' && matchesJpeg(header)) ||
      (file.type === 'image/png' && matchesPng(header)) ||
      (file.type === 'image/webp' && matchesWebp(header));

    if (!signatureValid) {
      return {
        valid: false,
        error: `"${truncateDisplayName(file.name, 28)}" failed file signature verification. Please use a valid JPG, PNG, or WebP file.`,
      };
    }
  } catch {
    return {
      valid: false,
      error: `Could not read "${truncateDisplayName(file.name, 28)}". Please try again.`,
    };
  }

  return { valid: true };
}

export async function validatePdfFile(file: File): Promise<ValidationResult> {
  if (file.type !== 'application/pdf') {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" is not a valid PDF document.`,
    };
  }
  if (file.size === 0) {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" appears to be empty.`,
    };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      valid: false,
      error: `"${truncateDisplayName(file.name, 28)}" exceeds the 50 MB per-file safety limit.`,
    };
  }

  try {
    const header = await readHeaderBytes(file, 8);
    if (!matchesPdf(header)) {
      return {
        valid: false,
        error: `"${truncateDisplayName(file.name, 28)}" is missing a valid PDF header and cannot be processed.`,
      };
    }
  } catch {
    return {
      valid: false,
      error: `Could not read "${truncateDisplayName(file.name, 28)}". Please try again.`,
    };
  }

  return { valid: true };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file as Data URL.'));
      }
    };
    reader.onerror = () => reject(new Error('Error reading file.'));
    reader.readAsDataURL(file);
  });
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image data.'));
    img.src = src;
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Browser failed to encode the image.'));
        }
      },
      mimeType,
      quality,
    );
  });
}

/**
 * Triggers a client-side Blob download and revokes the temporary object URL
 * immediately after the browser begins handling the download to prevent memory leaks.
 */
export function downloadBlobWithCleanup(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getExtensionForMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}
