import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCurrentUser, fetchUserAttributes, signOut } from 'aws-amplify/auth';
import {
  ScanSearch,
  LogOut,
  RefreshCw,
  Image as ImageIcon,
  Mic,
  LayoutGrid,
  Filter,
  Loader2,
  AlertCircle,
  Wrench,
  Sun,
  Moon,
} from 'lucide-react';
import { isConfigured, missingEnvVars } from './config/amplify';
import { useTheme } from './hooks/useTheme';
import { fetchMedia, deleteMedia } from './services/api';
import AuthCognito from './components/AuthCognito';
import MediaUploader from './components/MediaUploader';
import ImageGallery from './components/ImageGallery';
import AudioAnalysis from './components/AudioAnalysis';

const POLL_INTERVAL_MS = 4000;

function ThemeButton({ theme, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
    >
      {theme === 'dark' ? (
        <Sun className="w-3.5 h-3.5 text-amber-400" />
      ) : (
        <Moon className="w-3.5 h-3.5 text-zinc-600" />
      )}
      <span className="hidden sm:inline">{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
    </button>
  );
}

function MissingConfigScreen({ theme, onToggleTheme }) {
  return (
    <div className="min-h-screen relative flex items-center justify-center p-6 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 transition-colors">
      <div className="absolute top-5 right-5">
        <ThemeButton theme={theme} onToggle={onToggleTheme} />
      </div>
      <div className="max-w-lg w-full rounded-2xl border border-amber-300 dark:border-amber-500/30 bg-white dark:bg-zinc-900 p-8 shadow-sm dark:shadow-none space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center">
            <Wrench className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-white">
              Falta configuración de entorno
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Variables Vite requeridas para conectar con AWS
            </p>
          </div>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Crea{' '}
          <code className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-teal-700 dark:text-teal-300">
            frontend/.env.local
          </code>{' '}
          a partir de{' '}
          <code className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800">.env.example</code>{' '}
          usando los outputs de Terraform:
        </p>
        <ul className="list-disc list-inside text-sm text-rose-600 dark:text-rose-300 space-y-1">
          {missingEnvVars.map((name) => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function MetricTile({ label, value, valueClass = 'text-zinc-900 dark:text-white', dotClass = 'bg-zinc-400' }) {
  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 px-3.5 py-3">
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
        <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
      </div>
      <p className={`text-2xl font-semibold tabular-nums mt-1 ${valueClass}`}>{value}</p>
    </div>
  );
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [authChecked, setAuthChecked] = useState(false);
  const [userEmail, setUserEmail] = useState(null);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  const [activeTab, setActiveTab] = useState('ALL');
  const [moderationFilter, setModerationFilter] = useState('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const checkSession = useCallback(async () => {
    if (!isConfigured) {
      setAuthChecked(true);
      return;
    }
    try {
      const current = await getCurrentUser();
      let email = current.signInDetails?.loginId || current.username;
      try {
        const attrs = await fetchUserAttributes();
        if (attrs.email) email = attrs.email;
      } catch {
        // Fallback to username if attributes fetch fails
      }
      setUserEmail(email);
    } catch {
      setUserEmail(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const loadMedia = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await fetchMedia();
      setItems(data?.items || []);
    } catch (err) {
      setError(err?.message || 'No se pudieron cargar los resultados.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (userEmail) {
      loadMedia();
    }
  }, [userEmail, loadMedia]);

  const hasProcessing = useMemo(
    () => items.some((item) => item.status === 'PROCESSING'),
    [items]
  );

  useEffect(() => {
    if (!userEmail || !hasProcessing) return undefined;
    const timer = setInterval(() => {
      loadMedia({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [userEmail, hasProcessing, loadMedia]);

  const handleSignOut = async () => {
    await signOut();
    setUserEmail(null);
    setItems([]);
  };

  const handleDelete = async (mediaId) => {
    setDeletingId(mediaId);
    setError('');
    try {
      await deleteMedia(mediaId);
      setItems((prev) => prev.filter((item) => item.mediaId !== mediaId));
    } catch (err) {
      setError(err?.message || 'No se pudo eliminar el archivo.');
    } finally {
      setDeletingId(null);
    }
  };

  const stats = useMemo(() => {
    const total = items.length;
    const processing = items.filter((i) => i.status === 'PROCESSING').length;
    const approved = items.filter((i) => i.moderationStatus === 'APPROVED').length;
    const flagged = items.filter((i) => i.moderationStatus === 'FLAGGED').length;
    const highUrgency = items.filter((i) => i.urgency === 'HIGH').length;
    return { total, processing, approved, flagged, highUrgency };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (activeTab !== 'ALL' && item.mediaType !== activeTab) return false;
      if (moderationFilter !== 'ALL' && item.moderationStatus !== moderationFilter) return false;
      if (urgencyFilter !== 'ALL' && item.urgency !== urgencyFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      return true;
    });
  }, [items, activeTab, moderationFilter, urgencyFilter, statusFilter]);

  const imageItems = useMemo(
    () => filteredItems.filter((i) => i.mediaType === 'IMAGE'),
    [filteredItems]
  );
  const audioItems = useMemo(
    () => filteredItems.filter((i) => i.mediaType === 'AUDIO'),
    [filteredItems]
  );

  const hasActiveFilters =
    moderationFilter !== 'ALL' || urgencyFilter !== 'ALL' || statusFilter !== 'ALL';

  const resetFilters = () => {
    setModerationFilter('ALL');
    setUrgencyFilter('ALL');
    setStatusFilter('ALL');
  };

  if (!isConfigured) {
    return <MissingConfigScreen theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-50 dark:bg-zinc-950 text-zinc-400">
        <Loader2 className="w-6 h-6 animate-spin text-teal-600 dark:text-teal-400" />
      </div>
    );
  }

  if (!userEmail) {
    return (
      <AuthCognito
        onAuthenticated={checkSession}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 transition-colors">
      <header className="sticky top-0 z-20 border-b border-zinc-200 dark:border-zinc-800 bg-white/85 dark:bg-zinc-950/85 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 flex items-center justify-center shrink-0">
              <ScanSearch className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-zinc-900 dark:text-white truncate">
                Media Analyzer
              </h1>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 hidden sm:block">
                Consola de Moderación &amp; Urgencia · AWS IA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hasProcessing && (
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs font-medium text-amber-700 dark:text-amber-300">
                <Loader2 className="w-3 h-3 animate-spin" />
                En vivo
              </span>
            )}

            <button
              type="button"
              onClick={() => loadMedia()}
              disabled={loading}
              title="Actualizar resultados"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            <ThemeButton theme={theme} onToggle={toggleTheme} />

            <span
              className="hidden lg:inline-flex items-center px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 max-w-48 truncate"
              title={userEmail}
            >
              {userEmail}
            </span>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-rose-300 dark:hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-300 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* Top split workspace: Metrics (left) + Uploader (right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs dark:shadow-none flex flex-col justify-between gap-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                Resumen operativo
              </span>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-white mt-0.5">
                Estado de moderación y triaje
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
              <MetricTile label="Total archivos" value={stats.total} dotClass="bg-teal-500" />
              <MetricTile
                label="Procesando"
                value={stats.processing}
                valueClass="text-amber-600 dark:text-amber-300"
                dotClass="bg-amber-500"
              />
              <MetricTile
                label="Aprobados"
                value={stats.approved}
                valueClass="text-emerald-600 dark:text-emerald-300"
                dotClass="bg-emerald-500"
              />
              <MetricTile
                label="Marcados (Flagged)"
                value={stats.flagged}
                valueClass="text-rose-600 dark:text-rose-300"
                dotClass="bg-rose-500"
              />
              <div className="col-span-2 sm:col-span-1 lg:col-span-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 px-3.5 py-2.5 flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                    Audios con Urgencia Alta
                  </p>
                  <p className="text-[11px] text-rose-600/80 dark:text-rose-300/70">
                    Sentimiento negativo ≥ 75%
                  </p>
                </div>
                <p className="text-2xl font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                  {stats.highUrgency}
                </p>
              </div>
            </div>
          </section>

          <div className="lg:col-span-7 flex flex-col">
            <MediaUploader onUploadComplete={() => loadMedia({ silent: true })} />
          </div>
        </div>

        {/* Tabs & Filters */}
        <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs dark:shadow-none flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-950 p-1 border border-zinc-200 dark:border-zinc-800 self-start">
            {[
              { id: 'ALL', label: 'Todos', Icon: LayoutGrid },
              { id: 'IMAGE', label: 'Imágenes', Icon: ImageIcon },
              { id: 'AUDIO', label: 'Audios', Icon: Mic },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  activeTab === id
                    ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-zinc-950 shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400 mr-1">
              <Filter className="w-3.5 h-3.5" /> Filtros:
            </span>

            <select
              aria-label="Filtrar por moderación"
              value={moderationFilter}
              onChange={(e) => setModerationFilter(e.target.value)}
              className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">Moderación: Todas</option>
              <option value="APPROVED">APPROVED</option>
              <option value="FLAGGED">FLAGGED</option>
            </select>

            <select
              aria-label="Filtrar por urgencia"
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value)}
              className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">Urgencia: Todas</option>
              <option value="HIGH">Alta (HIGH)</option>
              <option value="MEDIUM">Media (MEDIUM)</option>
              <option value="LOW">Baja (LOW)</option>
            </select>

            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">Estado: Todos</option>
              <option value="PROCESSING">Procesando</option>
              <option value="COMPLETED">Completado</option>
              <option value="FAILED">Error</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline px-2 py-1 cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </div>
        </section>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-500 dark:text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-zinc-500 dark:text-zinc-400 gap-2">
            <Loader2 className="w-7 h-7 animate-spin text-teal-600 dark:text-teal-400" />
            <p className="text-sm">Cargando tus archivos...</p>
          </div>
        ) : (
          <div className="space-y-8">
            {(activeTab === 'ALL' || activeTab === 'IMAGE') && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    Imágenes ({imageItems.length})
                  </h2>
                </div>
                <ImageGallery
                  items={imageItems}
                  onDelete={handleDelete}
                  deletingId={deletingId}
                />
              </section>
            )}

            {(activeTab === 'ALL' || activeTab === 'AUDIO') && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200 flex items-center gap-2">
                    <Mic className="w-4 h-4 text-orange-600 dark:text-orange-400" />
                    Notas de voz ({audioItems.length})
                  </h2>
                </div>
                <AudioAnalysis
                  items={audioItems}
                  onDelete={handleDelete}
                  deletingId={deletingId}
                />
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
