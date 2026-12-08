import { useState } from 'react';
import {
  Eye,
  EyeOff,
  Tag,
  FileText,
  Trash2,
  ShieldAlert,
  Loader2,
  Image as ImageIcon,
  AlertCircle,
} from 'lucide-react';
import { ModerationBadge, StatusBadge, formatDate } from './Badges';

function ImageCard({ item, onDelete, deleting }) {
  const isFlagged = item.moderationStatus === 'FLAGGED';
  const [revealed, setRevealed] = useState(false);

  const moderationItems =
    item.moderationLabels?.length > 0
      ? item.moderationLabels
      : (item.moderationReasons || []).map((name) => ({ name }));

  return (
    <article
      className={`flex flex-col rounded-2xl border bg-white dark:bg-zinc-900 overflow-hidden shadow-xs dark:shadow-none transition ${
        isFlagged
          ? 'border-rose-300 dark:border-rose-500/40'
          : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className="relative aspect-video bg-zinc-100 dark:bg-zinc-950 flex items-center justify-center overflow-hidden border-b border-zinc-200 dark:border-zinc-800">
        {item.previewUrl ? (
          <>
            <img
              src={item.previewUrl}
              alt={item.fileName}
              loading="lazy"
              className={`w-full h-full object-cover transition duration-300 ${
                isFlagged && !revealed ? 'blur-xl scale-105 opacity-60' : ''
              }`}
            />
            {isFlagged && !revealed && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/65 p-4 text-center">
                <ShieldAlert className="w-7 h-7 text-rose-400 mb-2" />
                <p className="text-xs font-medium text-rose-100 mb-2">
                  Contenido marcado por moderación
                </p>
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-100 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" /> Mostrar imagen
                </button>
              </div>
            )}
            {isFlagged && revealed && (
              <button
                type="button"
                onClick={() => setRevealed(false)}
                className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950/80 hover:bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 cursor-pointer"
              >
                <EyeOff className="w-3.5 h-3.5" /> Ocultar
              </button>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 text-zinc-400 dark:text-zinc-500">
            {item.status === 'PROCESSING' ? (
              <>
                <Loader2 className="w-6 h-6 animate-spin text-amber-500 dark:text-amber-400" />
                <span className="text-xs">Analizando con Rekognition...</span>
              </>
            ) : (
              <>
                <ImageIcon className="w-6 h-6" />
                <span className="text-xs">Sin vista previa</span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="p-4 flex-1 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3
              className="text-sm font-semibold text-zinc-900 dark:text-white truncate"
              title={item.fileName}
            >
              {item.fileName}
            </h3>
            <p className="text-[11px] text-zinc-500">{formatDate(item.createdAt)}</p>
          </div>
          <button
            type="button"
            onClick={() => onDelete(item.mediaId)}
            disabled={deleting}
            title="Eliminar archivo"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-50 transition cursor-pointer"
          >
            {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={item.status} />
          <ModerationBadge moderationStatus={item.moderationStatus} />
        </div>

        {item.status === 'FAILED' && item.errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400 mt-0.5" />
            <span className="break-words">{item.errorMessage}</span>
          </div>
        )}

        {moderationItems.length > 0 && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300 mb-1.5">
              Motivos de moderación
            </p>
            <div className="flex flex-wrap gap-1.5">
              {moderationItems.map((m, idx) => (
                <span
                  key={`${m.name}-${idx}`}
                  className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 text-xs font-medium"
                >
                  {m.name}
                  {m.confidence != null ? ` (${Number(m.confidence).toFixed(0)}%)` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {item.labels?.length > 0 && (
          <div>
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
              <Tag className="w-3 h-3" /> Etiquetas
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.labels.map((lbl, idx) => (
                <span
                  key={`${lbl.name}-${idx}`}
                  className="px-2 py-0.5 rounded-md bg-zinc-100 border border-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-200 text-xs"
                >
                  {lbl.name}
                  <span className="text-zinc-500 dark:text-zinc-400 ml-1 tabular-nums">
                    {Number(lbl.confidence).toFixed(0)}%
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {item.detectedText?.length > 0 && (
          <div>
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
              <FileText className="w-3 h-3" /> Texto detectado (OCR)
            </p>
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-2.5 text-xs text-zinc-700 dark:text-zinc-300 space-y-1 max-h-28 overflow-y-auto">
              {item.detectedText.map((line, idx) => (
                <div key={idx} className="flex justify-between gap-2">
                  <span className="break-words">{line.text}</span>
                  <span className="text-zinc-400 dark:text-zinc-500 shrink-0 tabular-nums">
                    {Number(line.confidence).toFixed(0)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function ImageGallery({ items, onDelete, deletingId }) {
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/40 p-10 text-center text-zinc-500 dark:text-zinc-400">
        <ImageIcon className="w-8 h-8 mx-auto mb-2 text-zinc-400 dark:text-zinc-600" />
        <p className="text-sm">No hay imágenes que coincidan con los filtros actuales.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
      {items.map((item) => (
        <ImageCard
          key={item.mediaId}
          item={item}
          onDelete={onDelete}
          deleting={deletingId === item.mediaId}
        />
      ))}
    </div>
  );
}
