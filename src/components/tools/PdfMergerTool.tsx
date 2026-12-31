import { useCallback, useEffect, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  FileText,
  GripVertical,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  downloadBlobWithCleanup,
  formatBytes,
  generateId,
  sanitizeFilename,
  truncateDisplayName,
  validatePdfFile,
} from '../../utils/fileUtils';

interface PdfItem {
  id: string;
  file: File;
  pageCount: number;
}

interface PdfMergerToolProps {
  incomingFiles: File[];
  onIncomingConsumed: () => void;
  onNotify: (type: 'error' | 'success' | 'info', message: string) => void;
}

export function PdfMergerTool({
  incomingFiles,
  onIncomingConsumed,
  onNotify,
}: PdfMergerToolProps) {
  const [items, setItems] = useState<PdfItem[]>([]);
  const [outputName, setOutputName] = useState('merged-fastestpdf');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [lastResult, setLastResult] = useState<{ pages: number; size: number } | null>(
    null,
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const addPdfFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsReading(true);
      const validItems: PdfItem[] = [];
      let skippedCount = 0;
      let firstError = '';

      for (const file of files) {
        const validation = await validatePdfFile(file);
        if (!validation.valid) {
          skippedCount += 1;
          if (!firstError && validation.error) {
            firstError = validation.error;
          }
          continue;
        }

        try {
          const buffer = await file.arrayBuffer();
          const doc = await PDFDocument.load(buffer, { ignoreEncryption: false });
          validItems.push({
            id: generateId(),
            file,
            pageCount: doc.getPageCount(),
          });
        } catch (err) {
          skippedCount += 1;
          const isEncrypted =
            err instanceof Error && err.message.toLowerCase().includes('encrypt');
          if (!firstError) {
            firstError = isEncrypted
              ? `"${truncateDisplayName(file.name, 26)}" is password-protected and cannot be merged without unlocking.`
              : `"${truncateDisplayName(file.name, 26)}" appears corrupted or unreadable.`;
          }
        }
      }

      if (validItems.length > 0) {
        setItems((prev) => [...prev, ...validItems]);
        setLastResult(null);
      }

      if (skippedCount > 0) {
        onNotify(
          'error',
          skippedCount === 1
            ? firstError
            : `${skippedCount} PDFs could not be added. ${firstError}`,
        );
      } else if (validItems.length > 0) {
        onNotify(
          'success',
          `Added ${validItems.length} ${validItems.length === 1 ? 'PDF' : 'PDFs'} ready to merge.`,
        );
      }

      setIsReading(false);
    },
    [onNotify],
  );

  useEffect(() => {
    if (incomingFiles.length > 0) {
      void addPdfFiles(incomingFiles);
      onIncomingConsumed();
    }
  }, [incomingFiles, addPdfFiles, onIncomingConsumed]);

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setLastResult(null);
  };

  const clearAll = () => {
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

  const mergePdfs = async () => {
    if (items.length < 2 || isMerging) {
      if (items.length < 2) {
        onNotify('info', 'Please add at least 2 PDF files to merge.');
      }
      return;
    }

    setIsMerging(true);
    setProgress(5);
    setProgressLabel('Creating combined document...');
    setLastResult(null);

    try {
      const mergedDoc = await PDFDocument.create();

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        setProgressLabel(`Merging ${i + 1} of ${items.length}...`);
        setProgress(Math.round(10 + (i / items.length) * 78));

        const bytes = await item.file.arrayBuffer();
        const sourceDoc = await PDFDocument.load(bytes);
        const copiedPages = await mergedDoc.copyPages(
          sourceDoc,
          sourceDoc.getPageIndices(),
        );
        copiedPages.forEach((page) => mergedDoc.addPage(page));

        await new Promise((resolve) => window.setTimeout(resolve, 16));
      }

      setProgress(93);
      setProgressLabel('Saving merged PDF...');
      const mergedBytes = await mergedDoc.save({ useObjectStreams: true });
      const pdfBytesCopy = new Uint8Array(mergedBytes);
      const blob = new Blob([pdfBytesCopy], { type: 'application/pdf' });
      const safeName = `${sanitizeFilename(outputName, 'merged-fastestpdf')}.pdf`;

      downloadBlobWithCleanup(blob, safeName);

      const totalPagesCount = mergedDoc.getPageCount();
      setProgress(100);
      setProgressLabel('Merged PDF downloaded');
      setLastResult({ pages: totalPagesCount, size: blob.size });
      onNotify(
        'success',
        `Merged ${items.length} PDFs into ${safeName} (${totalPagesCount} pages, ${formatBytes(blob.size)}).`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'PDF merge failed.';
      onNotify('error', msg);
      setProgress(0);
      setProgressLabel('');
    } finally {
      setIsMerging(false);
    }
  };

  const totalPages = items.reduce((sum, it) => sum + it.pageCount, 0);
  const totalBytes = items.reduce((sum, it) => sum + it.file.size, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            PDF <span className="text-[#00FF66]">Merger</span>
          </h2>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Combine multiple PDF files in your exact order using pdf-lib. Nothing is ever uploaded.
          </p>
        </div>
        {items.length > 0 && (
          <div className="flex items-center gap-3 text-xs text-[#A1A1AA] tabular-nums shrink-0">
            <span>
              <strong className="text-white">{items.length}</strong>{' '}
              {items.length === 1 ? 'file' : 'files'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{totalPages} pages</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(totalBytes)}</span>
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
        aria-label="Upload PDF files to merge"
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
            void addPdfFiles(e.dataTransfer.files);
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
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void addPdfFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#00FF66]/10 text-[#00FF66]">
          {isReading ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          ) : items.length > 0 ? (
            <FilePlus2 className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Upload className="h-6 w-6" aria-hidden="true" />
          )}
        </div>
        <p className="text-sm sm:text-base font-semibold text-white">
          {items.length > 0
            ? 'Drop more PDF files or click to append'
            : 'Drop multiple PDF files here to merge them'}
        </p>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          Up to 50 MB per PDF · Verified locally against the %PDF- specification
        </p>
      </div>

      {/* Queue + Export Panel */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Ordered PDF List */}
          <div className="lg:col-span-8 space-y-2.5">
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
                className={`flex items-center gap-3 rounded-xl border bg-[#0e0e0e] px-3.5 py-3 transition-all ${
                  dragOverIndex === idx
                    ? 'border-[#00FF66] ring-1 ring-[#00FF66]'
                    : 'border-[#222222] hover:border-[#383838]'
                } ${dragIndex === idx ? 'opacity-50' : 'opacity-100'}`}
              >
                <span
                  className="text-zinc-500 cursor-grab active:cursor-grabbing shrink-0"
                  title="Drag to reorder"
                >
                  <GripVertical className="h-4 w-4" aria-hidden="true" />
                </span>

                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#00FF66]/10 text-[#00FF66] shrink-0">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="text-sm font-medium text-white truncate"
                    title={item.file.name}
                  >
                    {truncateDisplayName(item.file.name, 48)}
                  </p>
                  <p className="text-xs text-[#A1A1AA] tabular-nums mt-0.5">
                    Position {idx + 1} · {item.pageCount}{' '}
                    {item.pageCount === 1 ? 'page' : 'pages'} · {formatBytes(item.file.size)}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveItem(idx, -1)}
                    disabled={idx === 0}
                    aria-label={`Move ${item.file.name} up`}
                    className="rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-300 hover:border-[#00FF66] hover:text-[#00FF66] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(idx, 1)}
                    disabled={idx === items.length - 1}
                    aria-label={`Move ${item.file.name} down`}
                    className="rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-300 hover:border-[#00FF66] hover:text-[#00FF66] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="ml-1 rounded-md border border-[#262626] bg-[#161616] p-1.5 text-zinc-400 hover:border-red-500/60 hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Merge Summary & Controls */}
          <div className="lg:col-span-4 rounded-xl border border-[#222222] bg-[#0e0e0e] p-5 space-y-5 lg:sticky lg:top-24">
            <h3 className="text-base font-bold text-white">Merge Summary</h3>

            <div className="space-y-2.5 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">PDF Files Queued</span>
                <span className="font-semibold text-white">{items.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Total Pages</span>
                <span className="font-semibold text-[#00FF66]">{totalPages}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#A1A1AA]">Combined Input Size</span>
                <span className="font-semibold text-white">{formatBytes(totalBytes)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="merge-output-name" className="text-xs font-medium text-[#A1A1AA]">
                Output Filename
              </label>
              <div className="flex items-center rounded-lg border border-[#262626] bg-[#141414] focus-within:border-[#00FF66]">
                <input
                  id="merge-output-name"
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  placeholder="merged-fastestpdf"
                  className="w-full bg-transparent px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none"
                />
                <span className="pr-3 text-xs font-medium text-[#A1A1AA]">.pdf</span>
              </div>
            </div>

            {(isMerging || progress > 0) && (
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
              onClick={() => void mergePdfs()}
              disabled={isMerging || items.length < 2}
              className="neon-glow-btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00FF66] px-4 py-3 text-sm font-bold text-black hover:bg-[#00e05a] disabled:opacity-50 disabled:pointer-events-none transition-all cursor-pointer"
            >
              {isMerging ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Merging PDFs...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {items.length < 2 ? 'Add at least 2 PDFs' : 'Merge & Download PDF'}
                </>
              )}
            </button>

            {lastResult && (
              <p className="text-center text-xs text-[#A1A1AA] tabular-nums">
                Last merge: <span className="text-white font-medium">{lastResult.pages} pages</span> ·{' '}
                <span className="text-[#00FF66] font-medium">{formatBytes(lastResult.size)}</span>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
