import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'Terjadi kesalahan tidak terduga pada aplikasi.';
    const lower = raw.toLowerCase();
    const isQuotaError =
      lower.includes('quota exceeded') || lower.includes('resource-exhausted');

    let friendly = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        friendly = `Akses database ditolak atau gagal (${parsed.operationType || 'read'} pada ${
          parsed.path || 'Firestore'
        }): ${parsed.error}`;
      }
    } catch {
      // keep raw message
    }

    return {
      hasError: true,
      errorMessage: friendly,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('CBT ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-7 space-y-5">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">
                  Gangguan Koneksi atau Izin Database
                </h1>
                <p className="text-xs text-slate-600">
                  Sistem CBT mendeteksi kendala saat berkomunikasi dengan layanan Firebase
                  Firestore.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 font-mono break-words">
              {this.state.errorMessage}
            </div>

            {this.state.isQuotaError && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1">
                <div className="font-bold">Kuota Harian Firestore Spark Tercapai</div>
                <p>
                  Layanan paket gratis (Spark) memiliki batas kuota harian. Anda dapat memantau atau
                  meningkatkan kuota melalui konsol Firebase proyek Anda.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <RefreshCw className="h-4 w-4" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
