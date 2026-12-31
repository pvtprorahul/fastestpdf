import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'error' | 'success' | 'info';
  message: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const isError = toast.type === 'error';
  const isSuccess = toast.type === 'success';

  const containerClasses = isError
    ? 'border-red-500/40 bg-[#1a0d0e] text-red-100'
    : isSuccess
      ? 'border-[#00FF66]/45 bg-[#081a10] text-white'
      : 'border-[#333333] bg-[#141414] text-zinc-100';

  const iconColor = isError
    ? 'text-red-400'
    : isSuccess
      ? 'text-[#00FF66]'
      : 'text-zinc-300';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className="fixed bottom-5 right-5 left-5 sm:left-auto sm:max-w-md z-50 transition-all duration-200"
    >
      <div
        className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 shadow-2xl ${containerClasses}`}
      >
        <span className={`mt-0.5 shrink-0 ${iconColor}`}>
          {isError ? (
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          ) : isSuccess ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Info className="h-5 w-5" aria-hidden="true" />
          )}
        </span>
        <p className="text-sm leading-snug flex-1 break-words">{toast.message}</p>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="shrink-0 rounded-md p-1 text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
