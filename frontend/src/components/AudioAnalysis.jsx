import {
  Mic,
  Trash2,
  Loader2,
  MessageSquareText,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { ModerationBadge, StatusBadge, UrgencyBadge, formatDate } from './Badges';

const SENTIMENT_META = {
  POSITIVE: {
    label: 'Positivo',
    color: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-500/30',
  },
  NEUTRAL: {
    label: 'Neutral',
    color: 'text-zinc-700 bg-zinc-100 border-zinc-200 dark:text-zinc-300 dark:bg-zinc-800 dark:border-zinc-700',
  },
  MIXED: {
    label: 'Mixto',
    color: 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30',
  },
  NEGATIVE: {
    label: 'Negativo',
    color: 'text-rose-700 bg-rose-50 border-rose-200 dark:text-rose-300 dark:bg-rose-500/15 dark:border-rose-500/30',
  },
};

const SCORE_ORDER = [
  { key: 'Negative', label: 'Negativo', bar: 'bg-rose-500' },
  { key: 'Mixed', label: 'Mixto', bar: 'bg-amber-500' },
  { key: 'Neutral', label: 'Neutral', bar: 'bg-zinc-400 dark:bg-zinc-500' },
  { key: 'Positive', label: 'Positivo', bar: 'bg-emerald-500' },
];

function AudioCard({ item, onDelete, deleting }) {
  const isHigh = item.urgency === 'HIGH';
  const sentimentInfo = SENTIMENT_META[item.sentiment];
  const hasScores = item.sentimentScores && Object.keys(item.sentimentScores).length > 0;

  return (
    <article
      className={`rounded-2xl border bg-white dark:bg-zinc-900 p-5 flex flex-col gap-4 shadow-xs dark:shadow-none transition ${
        isHigh
          ? 'border-rose-300 dark:border-rose-500/40'
          : 'border-zinc-200 dark:border-zinc-800'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 flex items-center justify-center shrink-0">
            <Mic className="w-5 h-5 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="min-w-0">
            <h3
              className="text-sm font-semibold text-zinc-900 dark:text-white truncate"
              title={item.fileName}
            >
              {item.fileName}
            </h3>
            <p className="text-[11px] text-zinc-500">{formatDate(item.createdAt)}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onDelete(item.mediaId)}
          disabled={deleting}
          title="Eliminar audio"
          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-50 transition cursor-pointer"
        >
          {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={item.status} />
        <UrgencyBadge urgency={item.urgency} />
        <ModerationBadge moderationStatus={item.moderationStatus} />
        {sentimentInfo && (
          <span className={`px-2.5 py-0.5 rounded-md text-xs font-medium border ${sentimentInfo.color}`}>
            Sentimiento: {sentimentInfo.label}
          </span>
        )}
      </div>

      {item.previewUrl ? (
        <audio controls preload="metadata" src={item.previewUrl} className="w-full h-10" />
      ) : item.status === 'PROCESSING' ? (
        <div className="flex items-center gap-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 px-3.5 py-3 text-xs text-zinc-600 dark:text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-amber-500 dark:text-amber-400 shrink-0" />
          <span>Transcribiendo con Amazon Transcribe y analizando con Comprehend...</span>
        </div>
      ) : null}

      {item.status === 'FAILED' && item.errorMessage && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400 mt-0.5" />
          <span className="break-words">{item.errorMessage}</span>
        </div>
      )}

      {item.status === 'COMPLETED' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-3">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
                <MessageSquareText className="w-3.5 h-3.5" /> Transcripción
              </p>
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-3.5 text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed max-h-44 overflow-y-auto">
                {item.transcript ? (
                  item.transcript
                ) : (
                  <span className="italic text-zinc-500">
                    Sin voz detectada (audio en silencio).
                  </span>
                )}
              </div>
            </div>

            {item.keyPhrases?.length > 0 && (
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> Frases clave
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {item.keyPhrases.map((phrase, idx) => (
                    <span
                      key={`${phrase}-${idx}`}
                      className="px-2.5 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 dark:bg-teal-500/10 dark:border-teal-500/30 dark:text-teal-200 text-xs font-medium"
                    >
                      {phrase}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {hasScores && (
            <div className="rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                Scores de sentimiento
              </p>
              {SCORE_ORDER.map(({ key, label, bar }) => {
                const raw = Number(item.sentimentScores[key] ?? 0);
                const pct = Math.min(100, Math.max(0, raw * 100));
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-zinc-700 dark:text-zinc-300">{label}</span>
                      <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export default function AudioAnalysis({ items, onDelete, deletingId }) {
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-zinc-900/40 p-10 text-center text-zinc-500 dark:text-zinc-400">
        <Mic className="w-8 h-8 mx-auto mb-2 text-zinc-400 dark:text-zinc-600" />
        <p className="text-sm">No hay notas de voz que coincidan con los filtros actuales.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {items.map((item) => (
        <AudioCard
          key={item.mediaId}
          item={item}
          onDelete={onDelete}
          deleting={deletingId === item.mediaId}
        />
      ))}
    </div>
  );
}
