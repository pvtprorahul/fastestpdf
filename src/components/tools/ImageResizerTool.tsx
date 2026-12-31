import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  Unlock,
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

interface ImageResizerToolProps {
  incomingFiles: File[];
  onIncomingConsumed: () => void;
  onNotify: (type: 'error' | 'success' | 'info', message: string) => void;
}

type ResizeMode = 'pixels' | 'percent';
type ConvertMime = 'image/png' | 'image/jpeg' | 'image/webp';

const PERCENT_PRESETS = [25, 50, 75, 100, 150, 200];
const WIDTH_PRESETS = [400, 800, 1280, 1920];

export function ImageResizerTool({
  incomingFiles,
  onIncomingConsumed,
  onNotify,
}: ImageResizerToolProps) {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [origW, setOrigW] = useState(0);
  const [origH, setOrigH] = useState(0);

  const [mode, setMode] = useState<ResizeMode>('pixels');
  const [targetW, setTargetW] = useState(0);
  const [targetH, setTargetH] = useState(0);
  const [lockRatio, setLockRatio] = useState(true);
  const [percent, setPercent] = useState(100);
  const [outputFormat, setOutputFormat] = useState<ConvertMime>('image/webp');
  const [qualityPct, setQualityPct] = useState(90);

  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const outputUrlRef = useRef<string | null>(null);
  const runCounterRef = useRef(0);

  sourceUrlRef.current = sourceUrl;
  outputUrlRef.current = outputUrl;

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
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
        setOrigW(img.naturalWidth);
        setOrigH(img.naturalHeight);
        setTargetW(img.naturalWidth);
        setTargetH(img.naturalHeight);
        setPercent(100);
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

  const handleWidthChange = (rawVal: number) => {
    if (Number.isNaN(rawVal)) return;
    const clampedW = Math.max(1, Math.min(10000, Math.round(rawVal)));
    setTargetW(clampedW);
    if (lockRatio && origW > 0 && origH > 0) {
      setTargetH(Math.max(1, Math.round((clampedW * origH) / origW)));
    }
  };

  const handleHeightChange = (rawVal: number) => {
    if (Number.isNaN(rawVal)) return;
    const clampedH = Math.max(1, Math.min(10000, Math.round(rawVal)));
    setTargetH(clampedH);
    if (lockRatio && origW > 0 && origH > 0) {
      setTargetW(Math.max(1, Math.round((clampedH * origW) / origH)));
    }
  };

  const finalW =
    mode === 'percent' ? Math.max(1, Math.round((origW * percent) / 100)) : Math.max(1, targetW);
  const finalH =
    mode === 'percent' ? Math.max(1, Math.round((origH * percent) / 100)) : Math.max(1, targetH);

  const renderOutput = useCallback(async () => {
    if (!sourceUrl || origW === 0 || origH === 0 || finalW < 1 || finalH < 1) return;

    const currentRun = ++runCounterRef.current;
    setIsProcessing(true);

    try {
      const img = await loadImageElement(sourceUrl);
      const canvas = document.createElement('canvas');
      canvas.width = finalW;
      canvas.height = finalH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      if (outputFormat === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, finalW, finalH);
      } else {
        ctx.clearRect(0, 0, finalW, finalH);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, finalW, finalH);

      const q = outputFormat === 'image/png' ? undefined : Math.max(0.05, Math.min(1, qualityPct / 100));
      const blob = await canvasToBlob(canvas, outputFormat, q);

      if (currentRun !== runCounterRef.current) return;

      const nextUrl = URL.createObjectURL(blob);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
      setOutputBlob(blob);
      setOutputUrl(nextUrl);
    } catch (error) {
      if (currentRun === runCounterRef.current) {
        const msg = error instanceof Error ? error.message : 'Resize failed.';
        onNotify('error', msg);
      }
    } finally {
      if (currentRun === runCounterRef.current) {
        setIsProcessing(false);
      }
    }
  }, [sourceUrl, origW, origH, finalW, finalH, outputFormat, qualityPct, onNotify]);

  useEffect(() => {
    if (!sourceUrl || origW === 0) return;
    const timer = window.setTimeout(() => {
      void renderOutput();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [sourceUrl, origW, renderOutput]);

  const handleDownload = () => {
    if (!outputBlob || !sourceFile) return;
    const ext = getExtensionForMime(outputFormat);
    const filename = `${sanitizeFilename(sourceFile.name, 'image')}-${finalW}x${finalH}.${ext}`;
    downloadBlobWithCleanup(outputBlob, filename);
    onNotify(
      'success',
      `Downloaded ${filename} (${finalW} × ${finalH} px, ${formatBytes(outputBlob.size)}).`,
    );
  };

  const resetTool = () => {
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    setSourceFile(null);
    setSourceUrl(null);
    setOutputBlob(null);
    setOutputUrl(null);
    setOrigW(0);
    setOrigH(0);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Image Resizer &amp; <span className="text-[#00FF66]">Format Converter</span>
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Resize precisely by pixel dimensions or percentage and convert cleanly between PNG, JPG, and WebP.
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

      {/* Empty Dropzone */}
      {!sourceFile && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload an image to resize or convert"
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
            Drop an image here to resize or convert its format
          </p>
          <p className="mt-1 text-xs text-[#A1A1AA]">
            Supports JPG, PNG, and WebP up to 50 MB · Instant HTML5 Canvas processing
          </p>
        </div>
      )}

      {/* Active Workspace */}
      {sourceFile && sourceUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="lg:col-span-4 rounded-xl border border-[#222222] bg-[#0e0e0e] p-5 space-y-5">
            {/* Mode Toggle */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#161616] p-1 border border-[#242424]">
              <button
                type="button"
                onClick={() => setMode('pixels')}
                className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'pixels'
                    ? 'bg-[#00FF66] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Pixels (W × H)
              </button>
              <button
                type="button"
                onClick={() => setMode('percent')}
                className={`rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'percent'
                    ? 'bg-[#00FF66] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                Percentage (%)
              </button>
            </div>

            {mode === 'pixels' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Dimensions (px)</span>
                  <button
                    type="button"
                    onClick={() => setLockRatio((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      lockRatio
                        ? 'border-[#00FF66]/50 bg-[#00FF66]/10 text-[#00FF66]'
                        : 'border-[#2a2a2a] bg-[#161616] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {lockRatio ? (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Unlock className="h-3 w-3" aria-hidden="true" />
                    )}
                    {lockRatio ? 'Ratio locked' : 'Ratio unlocked'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="resize-width" className="text-[11px] text-[#A1A1AA]">
                      Width
                    </label>
                    <input
                      id="resize-width"
                      type="number"
                      min={1}
                      max={10000}
                      value={targetW}
                      onChange={(e) => handleWidthChange(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#262626] bg-[#141414] px-3 py-2 text-sm font-semibold text-white tabular-nums focus:border-[#00FF66] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="resize-height" className="text-[11px] text-[#A1A1AA]">
                      Height
                    </label>
                    <input
                      id="resize-height"
                      type="number"
                      min={1}
                      max={10000}
                      value={targetH}
                      onChange={(e) => handleHeightChange(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#262626] bg-[#141414] px-3 py-2 text-sm font-semibold text-white tabular-nums focus:border-[#00FF66] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] text-[#A1A1AA]">Quick Width Presets</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {WIDTH_PRESETS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => handleWidthChange(w)}
                        className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                          targetW === w
                            ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                            : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3d3d3d] hover:text-white'
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label
                  htmlFor="resize-percent-slider"
                  className="flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>Scale Factor</span>
                  <span className="font-bold text-[#00FF66] tabular-nums">{percent}%</span>
                </label>
                <input
                  id="resize-percent-slider"
                  type="range"
                  min={10}
                  max={300}
                  step={5}
                  value={percent}
                  onChange={(e) => setPercent(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
                <div className="grid grid-cols-3 gap-2">
                  {PERCENT_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPercent(p)}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                        percent === p
                          ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                          : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3d3d3d] hover:text-white'
                      }`}
                    >
                      {p}%
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Format Converter */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#A1A1AA]">Convert To Format</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'image/png', label: 'PNG' },
                    { id: 'image/jpeg', label: 'JPG' },
                    { id: 'image/webp', label: 'WebP' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setOutputFormat(fmt.id)}
                    className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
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

            {outputFormat !== 'image/png' && (
              <div className="space-y-2">
                <label
                  htmlFor="resize-quality-slider"
                  className="flex items-center justify-between text-xs font-medium text-[#A1A1AA]"
                >
                  <span>Output Quality</span>
                  <span className="font-bold text-[#00FF66] tabular-nums">{qualityPct}%</span>
                </label>
                <input
                  id="resize-quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={qualityPct}
                  onChange={(e) => setQualityPct(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleDownload}
              disabled={!outputBlob || isProcessing}
              className="neon-glow-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00FF66] px-4 py-3 text-sm font-bold text-black hover:bg-[#00e05a] disabled:opacity-50 disabled:pointer-events-none transition-all cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Rendering...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download {getExtensionForMime(outputFormat).toUpperCase()}
                </>
              )}
            </button>
          </div>

          {/* Preview Panel */}
          <div className="lg:col-span-8 space-y-4">
            <div className="rounded-xl border border-[#222222] bg-[#0e0e0e] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="font-medium text-white truncate max-w-full sm:max-w-[48%]">
                {truncateDisplayName(sourceFile.name, 38)}
              </span>
              <div className="flex items-center gap-2 text-[#A1A1AA]">
                <span>
                  {origW} × {origH} px
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#00FF66]" aria-hidden="true" />
                <span className="font-bold text-[#00FF66]">
                  {finalW} × {finalH} px
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-white font-semibold">
                  {outputBlob ? formatBytes(outputBlob.size) : '...'}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-[#222222] bg-[#0e0e0e] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#1e1e1e] px-4 py-2.5 text-xs">
                <span className="font-semibold text-zinc-300">
                  Live Output Preview ({getExtensionForMime(outputFormat).toUpperCase()})
                </span>
                <span className="text-[#A1A1AA] tabular-nums">
                  Original {formatBytes(sourceFile.size)} → Output{' '}
                  <strong className="text-[#00FF66]">
                    {outputBlob ? formatBytes(outputBlob.size) : '—'}
                  </strong>
                </span>
              </div>
              <div className="relative min-h-[280px] max-h-[480px] bg-[#070707] flex items-center justify-center p-4">
                {outputUrl ? (
                  <img
                    src={outputUrl}
                    alt={`Resized ${finalW} by ${finalH} preview`}
                    className="max-h-[440px] max-w-full object-contain rounded"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Loader2 className="h-6 w-6 animate-spin text-[#00FF66]" aria-hidden="true" />
                )}
                {isProcessing && (
                  <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                    <span className="inline-flex items-center gap-2 rounded-lg border border-[#00FF66]/50 bg-black/85 px-3 py-1.5 text-xs font-semibold text-[#00FF66]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Updating preview...
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
