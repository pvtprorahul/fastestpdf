import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  canvasToBlob,
  downloadBlobWithCleanup,
  formatBytes,
  getExtensionForMime,
  loadImageElement,
  sanitizeFilename,
  truncateDisplayName,
  validateImageFile,
} from '../../utils/fileUtils';

interface ImageCompressorToolProps {
  incomingFiles: File[];
  onIncomingConsumed: () => void;
  onNotify: (type: 'error' | 'success' | 'info', message: string) => void;
}

type CompressMode = 'target' | 'quality';
type OutputFormat = 'image/jpeg' | 'image/webp';

const KB_PRESETS = [20, 50, 100, 200, 500];

export function ImageCompressorTool({
  incomingFiles,
  onIncomingConsumed,
  onNotify,
}: ImageCompressorToolProps) {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceDims, setSourceDims] = useState<{ width: number; height: number } | null>(
    null,
  );

  const [mode, setMode] = useState<CompressMode>('target');
  const [targetKb, setTargetKb] = useState<number>(100);
  const [qualityPct, setQualityPct] = useState<number>(75);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/jpeg');

  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [compressedUrl, setCompressedUrl] = useState<string | null>(null);
  const [compressedDims, setCompressedDims] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [appliedQuality, setAppliedQuality] = useState<number>(75);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const compressedUrlRef = useRef<string | null>(null);
  const runCounterRef = useRef(0);

  sourceUrlRef.current = sourceUrl;
  compressedUrlRef.current = compressedUrl;

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      if (compressedUrlRef.current) URL.revokeObjectURL(compressedUrlRef.current);
    };
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const validation = await validateImageFile(file);
      if (!validation.valid) {
        onNotify('error', validation.error || 'Unsupported image file.');
        return;
      }

      const newUrl = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(newUrl);
        if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
        setSourceFile(file);
        setSourceUrl(newUrl);
        setSourceDims({ width: img.naturalWidth, height: img.naturalHeight });
        // Automatically suggest a realistic target KB if original is already small
        const origKb = Math.round(file.size / 1024);
        if (origKb > 0 && origKb < 100) {
          setTargetKb(Math.max(10, Math.round(origKb * 0.5)));
        }
      } catch {
        URL.revokeObjectURL(newUrl);
        onNotify('error', `Could not decode "${truncateDisplayName(file.name, 28)}".`);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (incomingFiles.length > 0) {
      void loadFile(incomingFiles[0]);
      onIncomingConsumed();
    }
  }, [incomingFiles, loadFile, onIncomingConsumed]);

  const runCompression = useCallback(async () => {
    if (!sourceUrl || !sourceDims) return;

    const currentRun = ++runCounterRef.current;
    setIsCompressing(true);

    try {
      const img = await loadImageElement(sourceUrl);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      const drawScaled = (scale: number) => {
        const w = Math.max(32, Math.round(img.naturalWidth * scale));
        const h = Math.max(32, Math.round(img.naturalHeight * scale));
        canvas.width = w;
        canvas.height = h;
        if (outputFormat === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
        } else {
          ctx.clearRect(0, 0, w, h);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        return { w, h };
      };

      let bestBlob: Blob;
      let bestDims: { width: number; height: number };
      let bestQuality: number;

      if (mode === 'quality') {
        const q = Math.min(1, Math.max(0.05, qualityPct / 100));
        const dims = drawScaled(1);
        bestBlob = await canvasToBlob(canvas, outputFormat, q);
        bestDims = { width: dims.w, height: dims.h };
        bestQuality = qualityPct;
      } else {
        const targetBytes = Math.max(5 * 1024, Math.min(10 * 1024 * 1024, targetKb * 1024));
        let scale = 1;
        let foundBlob: Blob | null = null;
        let foundQuality = 0.8;
        let foundDims = { width: img.naturalWidth, height: img.naturalHeight };

        // Binary search over quality, scaling down dimensions if minimum quality still exceeds target
        for (let pass = 0; pass < 6; pass += 1) {
          const dims = drawScaled(scale);
          foundDims = { width: dims.w, height: dims.h };

          let low = 0.05;
          let high = 0.96;
          let bestCandidate: { blob: Blob; quality: number } | null = null;
          let lowestBlob: { blob: Blob; quality: number } | null = null;

          for (let step = 0; step < 7; step += 1) {
            const mid = (low + high) / 2;
            const blob = await canvasToBlob(canvas, outputFormat, mid);
            if (!lowestBlob || blob.size < lowestBlob.blob.size) {
              lowestBlob = { blob, quality: mid };
            }
            if (blob.size <= targetBytes) {
              bestCandidate = { blob, quality: mid };
              low = mid;
            } else {
              high = mid;
            }
          }

          if (bestCandidate) {
            foundBlob = bestCandidate.blob;
            foundQuality = bestCandidate.quality;
            break;
          }

          if (lowestBlob) {
            foundBlob = lowestBlob.blob;
            foundQuality = lowestBlob.quality;
          }

          if (scale <= 0.25 || Math.min(dims.w, dims.h) <= 120) {
            break;
          }
          scale *= 0.78;
        }

        if (!foundBlob) {
          throw new Error('Could not compress image.');
        }

        bestBlob = foundBlob;
        bestDims = foundDims;
        bestQuality = Math.round(foundQuality * 100);
      }

      if (currentRun !== runCounterRef.current) return;

      const nextUrl = URL.createObjectURL(bestBlob);
      if (compressedUrlRef.current) URL.revokeObjectURL(compressedUrlRef.current);
      setCompressedBlob(bestBlob);
      setCompressedUrl(nextUrl);
      setCompressedDims(bestDims);
      setAppliedQuality(bestQuality);
    } catch (error) {
      if (currentRun === runCounterRef.current) {
        const msg = error instanceof Error ? error.message : 'Compression failed.';
        onNotify('error', msg);
      }
    } finally {
      if (currentRun === runCounterRef.current) {
        setIsCompressing(false);
      }
    }
  }, [sourceUrl, sourceDims, mode, targetKb, qualityPct, outputFormat, onNotify]);

  // Debounced live compression preview whenever settings change
  useEffect(() => {
    if (!sourceUrl || !sourceDims) return;
    const timer = window.setTimeout(() => {
      void runCompression();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [sourceUrl, sourceDims, runCompression]);

  const handleDownload = () => {
    if (!compressedBlob || !sourceFile) return;
    const ext = getExtensionForMime(outputFormat);
    const filename = `${sanitizeFilename(sourceFile.name, 'image')}-compressed.${ext}`;
    downloadBlobWithCleanup(compressedBlob, filename);
    onNotify('success', `Downloaded ${filename} (${formatBytes(compressedBlob.size)}).`);
  };

  const resetTool = () => {
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    if (compressedUrlRef.current) URL.revokeObjectURL(compressedUrlRef.current);
    setSourceFile(null);
    setSourceUrl(null);
    setSourceDims(null);
    setCompressedBlob(null);
    setCompressedUrl(null);
    setCompressedDims(null);
  };

  const savedBytes =
    sourceFile && compressedBlob ? sourceFile.size - compressedBlob.size : 0;
  const savedPct =
    sourceFile && compressedBlob && sourceFile.size > 0
      ? Math.round((savedBytes / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Smart Image <span className="text-[#00FF66]">Compressor</span>
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Reduce images to exact KB limits for online forms and portals, or dial in quality manually with live previews.
          </p>
        </div>
        {sourceFile && (
          <button
            type="button"
            onClick={resetTool}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a2a2a] bg-[#161616] px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-[#00FF66] hover:text-white transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Choose another image
          </button>
        )}
      </div>

      {/* Empty Upload Zone */}
      {!sourceFile && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload an image to compress"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            if (e.dataTransfer.files?.[0]) {
              void loadFile(e.dataTransfer.files[0]);
            }
          }}
          className={`rounded-2xl border-2 border-dashed p-10 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66] ${
            isDraggingOver ? 'dropzone-active' : 'dropzone-idle bg-[#0b0b0b]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.[0]) {
                void loadFile(e.target.files[0]);
              }
              e.target.value = '';
            }}
          />
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#00FF66]/10 text-[#00FF66]">
            <Upload className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="text-base font-semibold text-white">
            Drop an image here to shrink it to your exact KB target
          </p>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Supports JPG, PNG, and WebP up to 50 MB · Instant local processing
          </p>
        </div>
      )}

      {/* Active Compressor Workspace */}
      {sourceFile && sourceUrl && sourceDims && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="lg:col-span-4 rounded-xl border border-[#222222] bg-[#0e0e0e] p-5 space-y-5">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#161616] p-1 border border-[#242424]">
              <button
                type="button"
                onClick={() => setMode('target')}
                className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'target'
                    ? 'bg-[#00FF66] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Target KB
              </button>
              <button
                type="button"
                onClick={() => setMode('quality')}
                className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'quality'
                    ? 'bg-[#00FF66] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Quality Slider
              </button>
            </div>

            {mode === 'target' ? (
              <div className="space-y-3">
                <label
                  htmlFor="target-kb-input"
                  className="flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>Target File Size</span>
                  <span className="text-white tabular-nums">Max {targetKb} KB</span>
                </label>
                <div className="flex items-center rounded-lg border border-[#262626] bg-[#141414] focus-within:border-[#00FF66]">
                  <input
                    id="target-kb-input"
                    type="number"
                    min={5}
                    max={10000}
                    step={5}
                    value={targetKb}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        setTargetKb(Math.max(5, Math.min(10000, val)));
                      }
                    }}
                    className="w-full bg-transparent px-3 py-2 text-sm font-semibold text-white tabular-nums focus:outline-none"
                  />
                  <span className="pr-3 text-xs font-semibold text-[#00FF66]">KB</span>
                </div>

                {/* Quick Presets */}
                <div className="space-y-1.5">
                  <span className="text-[11px] text-[#A1A1AA]">Online Form Presets</span>
                  <div className="flex flex-wrap gap-2">
                    {KB_PRESETS.map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        onClick={() => setTargetKb(kb)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          targetKb === kb
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3d3d3d] hover:text-white'
                        }`}
                      >
                        {kb} KB
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <label
                  htmlFor="compress-quality-slider"
                  className="flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>Compression Quality</span>
                  <span className="font-bold text-[#00FF66] tabular-nums">{qualityPct}%</span>
                </label>
                <input
                  id="compress-quality-slider"
                  type="range"
                  min={5}
                  max={100}
                  step={1}
                  value={qualityPct}
                  onChange={(e) => setQualityPct(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
                <div className="flex justify-between text-[11px] text-zinc-500 tabular-nums">
                  <span>Smaller size (5%)</span>
                  <span>Max detail (100%)</span>
                </div>
              </div>
            )}

            {/* Output Format */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#A1A1AA]">Output Format</label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'image/jpeg', label: 'JPG (Universal)' },
                    { id: 'image/webp', label: 'WebP (Smallest)' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setOutputFormat(fmt.id)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      outputFormat === fmt.id
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3d3d3d] hover:text-white'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Stats Summary */}
            <div className="border-t border-[#222222] pt-4 space-y-2 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Original Size</span>
                <span className="text-white font-medium">{formatBytes(sourceFile.size)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Compressed Size</span>
                <span className="text-[#00FF66] font-bold">
                  {isCompressing
                    ? 'Optimizing...'
                    : compressedBlob
                      ? formatBytes(compressedBlob.size)
                      : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Applied Quality</span>
                <span className="text-white font-medium">{appliedQuality}%</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Savings</span>
                <span
                  className={`font-semibold ${
                    savedBytes > 0 ? 'text-[#00FF66]' : 'text-amber-400'
                  }`}
                >
                  {compressedBlob
                    ? savedBytes >= 0
                      ? `-${formatBytes(savedBytes)} (${savedPct}%)`
                      : `+${formatBytes(Math.abs(savedBytes))} (already optimal)`
                    : '—'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!compressedBlob || isCompressing}
              className="neon-glow-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00FF66] px-4 py-3 text-sm font-bold text-black hover:bg-[#00e05a] disabled:opacity-50 disabled:pointer-events-none transition-all cursor-pointer"
            >
              {isCompressing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Compressing...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Compressed Image
                </>
              )}
            </button>
          </div>

          {/* Live Side-by-Side Comparison */}
          <div className="lg:col-span-8 space-y-4">
            <div className="rounded-xl border border-[#222222] bg-[#0e0e0e] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="font-medium text-white truncate max-w-full sm:max-w-[55%]">
                {truncateDisplayName(sourceFile.name, 42)}
              </span>
              <div className="flex items-center gap-2 text-[#A1A1AA]">
                <span>{formatBytes(sourceFile.size)}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#00FF66]" aria-hidden="true" />
                <span className="font-bold text-[#00FF66]">
                  {compressedBlob ? formatBytes(compressedBlob.size) : '...'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Original */}
              <div className="rounded-xl border border-[#222222] bg-[#0e0e0e] overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#1e1e1e] px-4 py-2.5 text-xs">
                  <span className="font-semibold text-zinc-300">Original</span>
                  <span className="text-[#A1A1AA] tabular-nums">
                    {sourceDims.width} × {sourceDims.height} px · {formatBytes(sourceFile.size)}
                  </span>
                </div>
                <div className="aspect-[4/3] bg-[#070707] flex items-center justify-center p-2">
                  <img
                    src={sourceUrl}
                    alt="Original uploaded preview"
                    className="max-h-full max-w-full object-contain rounded"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>

              {/* Compressed */}
              <div className="rounded-xl border border-[#00FF66]/45 bg-[#0e0e0e] overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#1e1e1e] px-4 py-2.5 text-xs">
                  <span className="font-semibold text-[#00FF66]">Compressed</span>
                  <span className="text-white tabular-nums">
                    {compressedDims
                      ? `${compressedDims.width} × ${compressedDims.height} px`
                      : '—'}{' '}
                    · {compressedBlob ? formatBytes(compressedBlob.size) : '—'}
                  </span>
                </div>
                <div className="relative aspect-[4/3] bg-[#070707] flex items-center justify-center p-2">
                  {compressedUrl ? (
                    <img
                      src={compressedUrl}
                      alt="Compressed output preview"
                      className="max-h-full max-w-full object-contain rounded"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Loader2 className="h-6 w-6 animate-spin text-[#00FF66]" aria-hidden="true" />
                  )}
                  {isCompressing && (
                    <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                      <span className="inline-flex items-center gap-2 rounded-lg border border-[#00FF66]/50 bg-black/85 px-3 py-1.5 text-xs font-semibold text-[#00FF66]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Calculating...
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {mode === 'target' &&
              compressedBlob &&
              compressedBlob.size > targetKb * 1024 && (
                <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                  Note: Even after strong compression and resizing, this image reached{' '}
                  <strong className="tabular-nums">{formatBytes(compressedBlob.size)}</strong>. Try switching to{' '}
                  <strong>WebP</strong> format for an even smaller file size.
                </p>
              )}
          </div>
        </div>
      )}
    </div>
  );
}
