import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileImage,
  FileStack,
  Gauge,
  Lock,
  Maximize2,
  ShieldCheck,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { FastestLogo } from './components/FastestLogo';
import { ToastBanner, type ToastMessage } from './components/ToastBanner';
import { ImageCompressorTool } from './components/tools/ImageCompressorTool';
import { ImageResizerTool } from './components/tools/ImageResizerTool';
import { ImageToPdfTool } from './components/tools/ImageToPdfTool';
import { PdfMergerTool } from './components/tools/PdfMergerTool';
import { generateId } from './utils/fileUtils';

type ToolId = 'img-to-pdf' | 'compress' | 'merge-pdf' | 'resize';

interface ToolMeta {
  id: ToolId;
  shortLabel: string;
  title: string;
  description: string;
  formats: string;
  icon: typeof FileImage;
  spanClass: string;
}

const TOOLS: ToolMeta[] = [
  {
    id: 'img-to-pdf',
    shortLabel: 'JPG → PDF',
    title: 'JPG / PNG to PDF',
    description:
      'Combine multiple photos or scans into one crisp PDF with custom page size, orientation, and drag-and-drop ordering.',
    formats: 'JPG · PNG · WebP → PDF',
    icon: FileImage,
    spanClass: 'md:col-span-7',
  },
  {
    id: 'compress',
    shortLabel: 'Compress',
    title: 'Smart Image Compressor',
    description:
      'Shrink images to exact KB targets (20KB, 50KB, 100KB) for online forms with live side-by-side preview.',
    formats: 'JPG · WebP · Target KB',
    icon: Gauge,
    spanClass: 'md:col-span-5',
  },
  {
    id: 'merge-pdf',
    shortLabel: 'Merge PDF',
    title: 'PDF Merger',
    description:
      'Reorder and combine multiple PDF documents into a single clean file using local pdf-lib processing.',
    formats: 'Multiple PDFs → 1 PDF',
    icon: FileStack,
    spanClass: 'md:col-span-5',
  },
  {
    id: 'resize',
    shortLabel: 'Resize',
    title: 'Image Resizer & Converter',
    description:
      'Resize images precisely by pixels or percentage with aspect-ratio lock and convert between PNG, JPG, and WebP.',
    formats: 'PNG · JPG · WebP',
    icon: Maximize2,
    spanClass: 'md:col-span-7',
  },
];

export function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('img-to-pdf');
  const [pendingFiles, setPendingFiles] = useState<{
    tool: ToolId;
    files: File[];
  } | null>(null);
  const [heroDragActive, setHeroDragActive] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const heroInputRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (type: 'error' | 'success' | 'info', message: string) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: generateId(), type, message });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4500);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const switchTool = useCallback((toolId: ToolId, scrollToWorkspace = false) => {
    setActiveTool(toolId);
    if (scrollToWorkspace) {
      window.requestAnimationFrame(() => {
        workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, []);

  const handleIncomingConsumed = useCallback(() => {
    setPendingFiles(null);
  }, []);

  const routeHeroFiles = useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const pdfFiles = files.filter((f) => f.type === 'application/pdf');
      const imageFiles = files.filter((f) =>
        ['image/jpeg', 'image/png', 'image/webp'].includes(f.type),
      );

      if (pdfFiles.length > 0 && pdfFiles.length >= imageFiles.length) {
        setActiveTool('merge-pdf');
        setPendingFiles({ tool: 'merge-pdf', files: pdfFiles });
        workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (imageFiles.length > 0) {
          notify(
            'info',
            `Loaded ${pdfFiles.length} PDF ${pdfFiles.length === 1 ? 'file' : 'files'} into PDF Merger.`,
          );
        }
        return;
      }

      if (imageFiles.length > 0) {
        let targetTool: ToolId = activeTool;
        if (imageFiles.length > 1) {
          targetTool = 'img-to-pdf';
        } else if (activeTool === 'merge-pdf') {
          targetTool = 'img-to-pdf';
        }
        setActiveTool(targetTool);
        setPendingFiles({ tool: targetTool, files: imageFiles });
        workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      notify(
        'error',
        'Unsupported file type. Please drop valid JPG, PNG, WebP images or PDF documents (max 50 MB each).',
      );
    },
    [activeTool, notify],
  );

  return (
    <div className="min-h-screen bg-[#050505] text-white flex flex-col">
      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-[#1f1f1f] bg-[#050505]/92 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66] rounded-lg"
            aria-label="FastestPDF home"
          >
            <FastestLogo size="sm" />
          </a>

          <div className="flex items-center gap-3 min-w-0">
            {/* Glowing Green Privacy Badge */}
            <div className="hidden lg:inline-flex items-center gap-2 rounded-full border border-[#00FF66]/40 bg-[#00FF66]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00FF66] neon-glow-sm whitespace-nowrap shrink-0">
              <span className="h-2 w-2 rounded-full bg-[#00FF66] shrink-0" aria-hidden="true" />
              <span>100% Private · Local Browser Processing</span>
            </div>

            {/* Quick Tool Switcher Pills */}
            <nav
              aria-label="Quick tool switcher"
              className="hidden sm:flex items-center gap-1 rounded-full border border-[#222222] bg-[#111111] p-1"
            >
              {TOOLS.map((tool) => {
                const isActive = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => switchTool(tool.id, true)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-[#00FF66] text-black'
                        : 'text-zinc-300 hover:text-white hover:bg-[#1d1d1d]'
                    }`}
                  >
                    {tool.shortLabel}
                  </button>
                );
              })}
            </nav>

            {/* Mobile Privacy Compact Badge */}
            <div className="sm:hidden inline-flex items-center gap-1.5 rounded-full border border-[#00FF66]/40 bg-[#00FF66]/10 px-2.5 py-1 text-[11px] font-semibold text-[#00FF66] whitespace-nowrap shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00FF66]" aria-hidden="true" />
              <span>100% Private</span>
            </div>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-[#181818]">
          <div className="absolute inset-0 grid-backdrop pointer-events-none" aria-hidden="true" />
          <div
            className="absolute top-0 left-1/2 -translate-x-1/2 h-[340px] w-[760px] max-w-full rounded-full bg-[#00FF66]/[0.07] blur-[110px] pointer-events-none"
            aria-hidden="true"
          />

          <div className="relative mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-12 sm:pt-16 sm:pb-16 text-center">
            <h1
              className="mx-auto max-w-3xl text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight leading-[1.08] text-white"
              style={{ textWrap: 'balance' }}
            >
              <span className="text-[#00FF66]">Fastest</span> PDF &amp; Image Tools.{' '}
              Zero Limits.
            </h1>

            <p className="mx-auto mt-4 max-w-2xl text-sm sm:text-base text-[#A1A1AA] leading-relaxed">
              Convert, compress to target KB, merge, and resize files instantly right inside your browser. Zero uploads, zero queues, and zero tracking.
            </p>

            {/* Central Glowing Dashed Drag-and-Drop Zone */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Drop PDF or image files to launch the right tool instantly"
              onClick={() => heroInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  heroInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setHeroDragActive(true);
              }}
              onDragLeave={() => setHeroDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setHeroDragActive(false);
                if (e.dataTransfer.files?.length) {
                  routeHeroFiles(e.dataTransfer.files);
                }
              }}
              className={`mx-auto mt-8 max-w-2xl rounded-2xl border-2 border-dashed p-7 sm:p-9 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66] ${
                heroDragActive ? 'dropzone-active' : 'dropzone-idle bg-[#111111]/90'
              }`}
            >
              <input
                ref={heroInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    routeHeroFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
              />

              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00FF66]/12 text-[#00FF66]">
                <Upload className="h-7 w-7" aria-hidden="true" />
              </div>

              <p className="text-lg font-bold text-white">
                Drop images or PDFs here to start instantly
              </p>
              <p className="mt-1.5 text-xs sm:text-sm text-[#A1A1AA]">
                Supports JPG, PNG, WebP &amp; PDF · Max 50 MB per file · Processed 100% locally
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <span className="neon-glow-btn inline-flex items-center gap-2 rounded-xl bg-[#00FF66] px-5 py-2.5 text-sm font-bold text-black transition-all">
                  <Zap className="h-4 w-4" aria-hidden="true" />
                  Select Files from Device
                </span>
              </div>
            </div>

            {/* Quiet Trust Line (Mobile shows full privacy text here too) */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#00FF66]" aria-hidden="true" />
                Files never leave your device
              </span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>No account or watermarks</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>No external server APIs</span>
            </div>
          </div>
        </section>

        {/* Bento Grid Tool Selector */}
        <section
          aria-label="Choose a FastestPDF tool"
          className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 sm:pt-12"
        >
          <div className="mb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Choose a Tool
              </h2>
              <p className="text-xs sm:text-sm text-[#A1A1AA] mt-0.5">
                Switch instantaneously with zero page reloads. Your workspace stays fast and private.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {TOOLS.map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;

              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => switchTool(tool.id, true)}
                  aria-pressed={isActive}
                  className={`${tool.spanClass} card-interactive group text-left rounded-2xl border p-5 sm:p-6 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00FF66] ${
                    isActive
                      ? 'border-[#00FF66] bg-[#0e1711] shadow-[0_0_24px_rgba(0,255,102,0.12)]'
                      : 'border-[#222222] bg-[#111111] hover:bg-[#141414]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl transition-colors shrink-0 ${
                        isActive
                          ? 'bg-[#00FF66] text-black'
                          : 'bg-[#1a1a1a] text-[#00FF66] group-hover:bg-[#00FF66]/15'
                      }`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="text-xs font-medium text-[#A1A1AA] whitespace-nowrap">
                      {isActive ? (
                        <span className="text-[#00FF66] font-semibold">Active</span>
                      ) : (
                        tool.formats
                      )}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg sm:text-xl font-bold text-white tracking-tight">
                    {tool.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-[#A1A1AA] leading-relaxed">
                    {tool.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Interactive Workspace */}
        <section
          ref={workspaceRef}
          aria-label="Active tool workspace"
          className="mx-auto max-w-6xl px-4 sm:px-6 pt-8 pb-12 sm:pt-10 sm:pb-16 scroll-mt-20"
        >
          <div className="rounded-2xl border border-[#222222] bg-[#111111] p-5 sm:p-8">
            {activeTool === 'img-to-pdf' && (
              <ImageToPdfTool
                incomingFiles={
                  pendingFiles?.tool === 'img-to-pdf' ? pendingFiles.files : []
                }
                onIncomingConsumed={handleIncomingConsumed}
                onNotify={notify}
              />
            )}
            {activeTool === 'compress' && (
              <ImageCompressorTool
                incomingFiles={
                  pendingFiles?.tool === 'compress' ? pendingFiles.files : []
                }
                onIncomingConsumed={handleIncomingConsumed}
                onNotify={notify}
              />
            )}
            {activeTool === 'merge-pdf' && (
              <PdfMergerTool
                incomingFiles={
                  pendingFiles?.tool === 'merge-pdf' ? pendingFiles.files : []
                }
                onIncomingConsumed={handleIncomingConsumed}
                onNotify={notify}
              />
            )}
            {activeTool === 'resize' && (
              <ImageResizerTool
                incomingFiles={
                  pendingFiles?.tool === 'resize' ? pendingFiles.files : []
                }
                onIncomingConsumed={handleIncomingConsumed}
                onNotify={notify}
              />
            )}
          </div>
        </section>

        {/* Security & Privacy Architecture Strip */}
        <section className="border-t border-[#181818] bg-[#080808]">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 sm:py-12">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <Lock className="h-4 w-4 text-[#00FF66]" aria-hidden="true" />
                  <span>Zero Server Uploads</span>
                </div>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  All image encoding, KB optimization, and PDF assembly run strictly in your device RAM via HTML5 Canvas, jsPDF, and pdf-lib.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <ShieldCheck className="h-4 w-4 text-[#00FF66]" aria-hidden="true" />
                  <span>Strict File Verification</span>
                </div>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  Every dropped file is checked for valid MIME type, binary magic-byte header signature, and a 50 MB per-file safety limit.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-white font-semibold text-sm">
                  <Trash2 className="h-4 w-4 text-[#00FF66]" aria-hidden="true" />
                  <span>Automatic Memory Cleanup</span>
                </div>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  Temporary browser object URLs are revoked automatically after download or removal so your tab stays lightweight and leak-free.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer with Required Credits */}
      <footer className="border-t border-[#1f1f1f] bg-[#050505]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <FastestLogo size="sm" />
            <span className="hidden sm:inline text-zinc-700" aria-hidden="true">·</span>
            <p className="text-xs text-[#A1A1AA]">
              100% private client-side PDF &amp; image utility suite.
            </p>
          </div>

          <p className="text-sm font-medium text-zinc-300">
            Made by{' '}
            <span className="font-bold text-[#00FF66]">TECHTEAM</span>{' '}
            <span className="text-[#A1A1AA]">(also called</span>{' '}
            <span className="font-bold text-[#00FF66]">TECHNOSHIVA</span>
            <span className="text-[#A1A1AA]">)</span>
          </p>
        </div>
      </footer>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default App;
