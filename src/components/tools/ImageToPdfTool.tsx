import { useCallback, useEffect, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  GripVertical,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadBlobWithCleanup,
  formatBytes,
  generateId,
  loadImageElement,
  sanitizeFilename,
  truncateDisplayName,
  validateImageFile,
} from '../../utils/fileUtils';

interface ImageItem {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

interface ImageToPdfToolProps {
  incomingFiles: File[];
  onIncomingConsumed: () => void;
  onNotify: (type: 'error' | 'success' | 'info', message: string) => void;
}

type OrientationOption = 'portrait' | 'landscape';
type PageSizeOption = 'a4' | 'letter' | 'fit';
type MarginOption = 0 | 8 | 15;

export function ImageToPdfTool({
  incomingFiles,
  onIncomingConsumed,
  onNotify,
}: ImageToPdfToolProps) {
  const [items, setItems] = useState<ImageItem[]>([]);
  const [orientation, setOrientation] = useState<OrientationOption>('portrait');
  const [pageSize, setPageSize] = useState<PageSizeOption>('a4');
  const [marginMm, setMarginMm] = useState<MarginOption>(8);
  const [outputName, setOutputName] = useState('fastestpdf-images');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [lastResult, setLastResult] = useState<{ pages: number; size: number } | null>(
    null,
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<ImageItem[]>([]);
  itemsRef.current = items;

  // Revoke all object URLs on unmount to avoid memory leaks
  useEffect(() => {
    return () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsLoadingFiles(true);
      const validNewItems: ImageItem[] = [];
      let rejectedCount = 0;
      let firstError = '';

      for (const file of files) {
        const validation = await validateImageFile(file);
        if (!validation.valid) {
          rejectedCount += 1;
          if (!firstError && validation.error) {
            firstError = validation.error;
          }
          continue;
        }

        const previewUrl = URL.createObjectURL(file);
        try {
          const img = await loadImageElement(previewUrl);
          validNewItems.push({
            id: generateId(),
            file,
            previewUrl,
            width: img.naturalWidth,
            height: img.naturalHeight,
          });
        } catch {
          URL.revokeObjectURL(previewUrl);
          rejectedCount += 1;
          if (!firstError) {
            firstError = `Could not decode "${truncateDisplayName(file.name, 28)}".`;
          }
        }
      }

      if (validNewItems.length > 0) {
        setItems((prev) => [...prev, ...validNewItems]);
        setLastResult(null);
      }

      if (rejectedCount > 0) {
        onNotify(
          'error',
          rejectedCount === 1
            ? firstError
            : `${rejectedCount} files were skipped. ${firstError}`,
        );
      } else if (validNewItems.length > 0) {
        onNotify(
          'success',
          `Added ${validNewItems.length} ${validNewItems.length === 1 ? 'image' : 'images'} locally in browser memory.`,
        );
      }

      setIsLoadingFiles(false);
    },
    [onNotify],
  );

  // Consume files forwarded from the hero dropzone
  useEffect(() => {
    if (incomingFiles.length > 0) {
      void addFiles(incomingFiles);
      onIncomingConsumed();
    }
  }, [incomingFiles, addFiles, onIncomingConsumed]);

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((it) => it.id !== id);
    });
    setLastResult(null);
  };

  const clearAll = () => {
    items.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    setItems([]);
    setLastResult(null);
    setProgress(0);
    setProgressLabel('');
  };

  const moveItem = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
  };

  const handleReorderDrop = (dropIdx: number) => {
    if (dragIndex === null || dragIndex === dropIdx) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      next.splice(dropIdx, 0, moved);
      return next;
    });
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const renderImageDataForPdf = async (
    item: ImageItem,
  ): Promise<{ dataUrl: string; format: 'JPEG' | 'PNG' }> => {
    const img = await loadImageElement(item.previewUrl);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable in this browser.');
    }

    const isPng = item.file.type === 'image/png';
    if (isPng) {
      ctx.drawImage(img, 0, 0);
      return { dataUrl: canvas.toDataURL('image/png'), format: 'PNG' };
    }

    // White matte for WebP/JPEG so any alpha channel never turns black
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.92), format: 'JPEG' };
  };

  const generatePdf = async () => {
    if (items.length === 0 || isGenerating) return;

    setIsGenerating(true);
    setProgress(5);
    setProgressLabel('Initializing PDF document...');
    setLastResult(null);

    try {
      let pdf: jsPDF | null = null;
      const pxToMm = 0.264583;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        setProgressLabel(`Embedding page ${i + 1} of ${items.length}...`);
        setProgress(Math.round(10 + (i / items.length) * 80));

        const { dataUrl, format } = await renderImageDataForPdf(item);

        if (pageSize === 'fit') {
          const wMm = Math.max(20, item.width * pxToMm);
          const hMm = Math.max(20, item.height * pxToMm);
          const pageOrientation = wMm >= hMm ? 'landscape' : 'portrait';
          const docW = wMm + marginMm * 2;
          const docH = hMm + marginMm * 2;

          if (!pdf) {
            pdf = new jsPDF({
              orientation: pageOrientation,
              unit: 'mm',
              format: [docW, docH],
              compress: true,
            });
          } else {
            pdf.addPage([docW, docH], pageOrientation);
          }

          pdf.addImage(dataUrl, format, marginMm, marginMm, wMm, hMm, undefined, 'FAST');
        } else {
          if (!pdf) {
            pdf = new jsPDF({
              orientation,
              unit: 'mm',
              format: pageSize,
              compress: true,
            });
          } else {
            pdf.addPage(pageSize, orientation);
          }

          const pageW = pdf.internal.pageSize.getWidth();
          const pageH = pdf.internal.pageSize.getHeight();
          const availW = Math.max(10, pageW - marginMm * 2);
          const availH = Math.max(10, pageH - marginMm * 2);

          const imgRatio = item.width / item.height;
          const boxRatio = availW / availH;

          let drawW = availW;
          let drawH = availH;
          if (imgRatio > boxRatio) {
            drawW = availW;
            drawH = availW / imgRatio;
          } else {
            drawH = availH;
            drawW = availH * imgRatio;
          }

          const x = marginMm + (availW - drawW) / 2;
          const y = marginMm + (availH - drawH) / 2;
          pdf.addImage(dataUrl, format, x, y, drawW, drawH, undefined, 'FAST');
        }

        // Yield to UI thread so progress bar updates smoothly on large batches
        await new Promise((resolve) => window.setTimeout(resolve, 16));
      }

      if (!pdf) {
        throw new Error('No pages were generated.');
      }

      setProgress(95);
      setProgressLabel('Finalizing PDF...');
      const blob = pdf.output('blob');
      const safeName = `${sanitizeFilename(outputName, 'fastestpdf-images')}.pdf`;
      downloadBlobWithCleanup(blob, safeName);

      setProgress(100);
      setProgressLabel('PDF downloaded');
      setLastResult({ pages: items.length, size: blob.size });
      onNotify(
        'success',
        `Created ${safeName} (${items.length} ${items.length === 1 ? 'page' : 'pages'}, ${formatBytes(blob.size)}).`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'PDF generation failed.';
      onNotify('error', msg);
      setProgress(0);
      setProgressLabel('');
    } finally {
      setIsGenerating(false);
    }
  };

  const totalInputBytes = items.reduce((acc, it) => acc + it.file.size, 0);

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            JPG / PNG to <span className="text-[#00FF66]">PDF Converter</span>
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Combine multiple JPG, PNG, or WebP images into one crisp PDF. Drag thumbnails to reorder pages.
          </p>
        </div>
        {items.length > 0 && (
          <div className="flex items-center gap-3 text-xs text-[#A1A1AA] tabular-nums shrink-0">
            <span>
              <strong className="text-white">{items.length}</strong>{' '}
              {items.length === 1 ? 'image' : 'images'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(totalInputBytes)}</span>
            <button
              type="button"
              onClick={clearAll}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-[#2a2a2a] bg-[#161616] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-red-500/50 hover:text-red-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear all
            </button>
          </div>
        )}
      </div>

      {/* Dropzone */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload images to convert to PDF"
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
          if (e.dataTransfer.files?.length) {
            void addFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66] ${
          isDraggingOver ? 'dropzone-active' : 'dropzone-idle bg-[#0b0b0b]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void addFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#00FF66]/10 text-[#00FF66]">
          {isLoadingFiles ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          ) : items.length > 0 ? (
            <FilePlus2 className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Upload className="h-6 w-6" aria-hidden="true" />
          )}
        </div>
        <p className="text-sm sm:text-base font-semibold text-white">
          {items.length > 0
            ? 'Drop more images or click to add pages'
            : 'Drop JPG, PNG, or WebP images here'}
        </p>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Up to 50 MB per file · Magic-byte verified locally in your browser
        </p>
      </div>

      {/* Thumbnails + Options split */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Image Queue Grid */}
          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-4">
            {items.map((item, idx) => (
              <div
                key={item.id}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverIndex(idx);
                }}
                onDragLeave={() => setDragOverIndex(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleReorderDrop(idx);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                }}
                className={`group rounded-xl border bg-[#0e0e0e] overflow-hidden transition-all ${
                  dragOverIndex === idx
                    ? 'border-[#00FF66] ring-1 ring-[#00FF66]'
                    : 'border-[#222222] hover:border-[#383838]'
                } ${dragIndex === idx ? 'opacity-50' : 'opacity-100'}`}
              >
                <div className="relative aspect-[4/3] bg-[#080808] overflow-hidden">
                  <img
                    src={item.previewUrl}
                    alt={`Page ${idx + 1}: ${item.file.name}`}
                    className="h-full w-full object-contain p-1.5"
                    referrerPolicy="no-referrer"
                  />
                  <span className="absolute top-2 left-2 rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-semibold text-[#00FF66] tabular-nums">
                    Page {idx + 1}
                  </span>
                  <span
                    className="absolute top-2 right-2 rounded-md bg-black/75 p-1 text-zinc-400 cursor-grab active:cursor-grabbing"
                    title="Drag to reorder"
                  >
                    <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>

                <div className="p-3 space-y-2 border-t border-[#1e1e1e]">
                  <div>
                    <p
                      className="text-xs font-medium text-white truncate"
                      title={item.file.name}
                    >
                      {truncateDisplayName(item.file.name, 22)}
                    </p>
                    <p className="text-[11px] text-[#A1A1AA] tabular-nums mt-0.5">
                      {item.width} × {item.height} px · {formatBytes(item.file.size)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveItem(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move page ${idx + 1} earlier`}
                        className="rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-300 hover:border-[#00FF66] hover:text-[#00FF66] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5 -rotate-90" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveItem(idx, 1)}
                        disabled={idx === items.length - 1}
                        aria-label={`Move page ${idx + 1} later`}
                        className="rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-300 hover:border-[#00FF66] hover:text-[#00FF66] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5 -rotate-90" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label={`Remove ${item.file.name}`}
                      className="rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-400 hover:border-red-500/60 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Export Settings Panel */}
          <div className="lg:col-span-4 rounded-xl border border-[#222222] bg-[#0e0e0e] p-5 space-y-5 lg:sticky lg:top-24">
            <h3 className="text-base font-bold text-white">PDF Export Settings</h3>

            {/* Page Size */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#A1A1AA]">Page Size</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'a4', label: 'A4' },
                    { id: 'letter', label: 'Letter' },
                    { id: 'fit', label: 'Fit Image' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPageSize(opt.id)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      pageSize === opt.id
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3a3a3a] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Orientation */}
            <div className={`space-y-2 ${pageSize === 'fit' ? 'opacity-45 pointer-events-none' : ''}`}>
              <label className="text-xs font-medium text-[#A1A1AA]">
                Orientation {pageSize === 'fit' ? '(Auto)' : ''}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'portrait', label: 'Portrait' },
                    { id: 'landscape', label: 'Landscape' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOrientation(opt.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      orientation === opt.id
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3a3a3a] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Margin */}
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#A1A1AA]">Page Margin</label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 0, label: 'None' },
                    { value: 8, label: 'Compact' },
                    { value: 15, label: 'Standard' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMarginMm(opt.value)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      marginMm === opt.value
                        ? 'border-[#00FF66] bg-[#00FF66]/15 text-[#00FF66]'
                        : 'border-[#262626] bg-[#151515] text-zinc-300 hover:border-[#3a3a3a] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Output Filename */}
            <div className="space-y-2">
              <label htmlFor="pdf-output-name" className="text-xs font-medium text-[#A1A1AA]">
                Output Filename
              </label>
              <div className="flex items-center rounded-lg border border-[#262626] bg-[#141414] focus-within:border-[#00FF66]">
                <input
                  id="pdf-output-name"
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="fastestpdf-images"
                  className="w-full bg-transparent px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none"
                />
                <span className="pr-3 text-xs font-medium text-[#A1A1AA]">.pdf</span>
              </div>
            </div>

            {/* Progress Bar */}
            {(isGenerating || progress > 0) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#A1A1AA]">{progressLabel}</span>
                  <span className="font-semibold text-[#00FF66] tabular-nums">{progress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#1f1f1f]">
                  <div
                    className="h-full bg-[#00FF66] transition-all duration-200"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void generatePdf()}
              disabled={isGenerating}
              className="neon-glow-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00FF66] px-4 py-3 text-sm font-bold text-black hover:bg-[#00e05a] disabled:opacity-60 disabled:pointer-events-none transition-all cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Building PDF...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Generate &amp; Download PDF
                </>
              )}
            </button>

            {lastResult && (
              <p className="text-center text-xs text-[#A1A1AA] tabular-nums">
                Last export: <span className="text-white font-medium">{lastResult.pages} pages</span> ·{' '}
                <span className="text-[#00FF66] font-medium">{formatBytes(lastResult.size)}</span>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
