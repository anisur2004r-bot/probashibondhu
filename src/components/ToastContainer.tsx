import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="h-4.5 w-4.5 text-[#2F7D95] shrink-0 mt-0.5" />,
          info: <Info className="h-4.5 w-4.5 text-[#0B2238] shrink-0 mt-0.5" />,
          warning: <AlertCircle className="h-4.5 w-4.5 text-amber-700 shrink-0 mt-0.5" />,
          error: <AlertCircle className="h-4.5 w-4.5 text-rose-700 shrink-0 mt-0.5" />,
        };

        return (
          <div
            key={toast.id}
            className="pointer-events-auto animate-fade-up flex items-start gap-3 rounded-lg bg-[#F2EFE5] border border-[#0B2238]/20 px-4 py-3 shadow-lg shadow-[#0B2238]/12"
          >
            {iconMap[toast.type]}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#0B2238] leading-snug">{toast.title}</p>
              {toast.description && (
                <p className="text-xs text-[#4A5D6E] mt-0.5 leading-relaxed">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="text-[#4A5D6E] hover:text-[#0B2238] transition-colors p-0.5 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
