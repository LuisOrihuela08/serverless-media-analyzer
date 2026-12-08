import { useRef, useState } from 'react';
import { UploadCloud, Image as ImageIcon, Mic, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { requestUploadUrl, uploadFileToS3 } from '../services/api';

const FILE_RULES = {
  '.jpg': { mediaType: 'IMAGE', defaultMime: 'image/jpeg', maxBytes: 15 * 1024 * 1024 },
  '.jpeg': { mediaType: 'IMAGE', defaultMime: 'image/jpeg', maxBytes: 15 * 1024 * 1024 },
  '.png': { mediaType: 'IMAGE', defaultMime: 'image/png', maxBytes: 15 * 1024 * 1024 },
  '.mp3': { mediaType: 'AUDIO', defaultMime: 'audio/mpeg', maxBytes: 25 * 1024 * 1024 },
  '.wav': { mediaType: 'AUDIO', defaultMime: 'audio/wav', maxBytes: 25 * 1024 * 1024 },
};

const ACCEPT_ATTR = Object.keys(FILE_RULES).join(',');

function validateFile(file) {
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  const rule = FILE_RULES[ext];
  if (!rule) {
    return {
      error: `Formato no soportado (${ext || 'sin extensión'}). Usa .jpg, .jpeg, .png, .mp3 o .wav.`,
    };
  }
  if (file.size === 0) {
    return { error: 'El archivo está vacío.' };
  }
  if (file.size > rule.maxBytes) {
    const mb = Math.round(rule.maxBytes / (1024 * 1024));
    return { error: `El archivo excede el límite de ${mb} MB.` };
  }
  return {
    mediaType: rule.mediaType,
    contentType: rule.defaultMime,
  };
}

export default function MediaUploader({ onUploadComplete }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentFile, setCurrentFile] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0 || uploading) return;

    setError('');
    setSuccess('');
    setUploading(true);

    let uploadedCount = 0;
    try {
      for (const file of files) {
        const validation = validateFile(file);
        if (validation.error) {
          setError(`${file.name}: ${validation.error}`);
          continue;
        }

        setCurrentFile(file.name);
        setProgress(0);

        const { uploadUrl } = await requestUploadUrl({
          fileName: file.name,
          contentType: validation.contentType,
          mediaType: validation.mediaType,
        });

        await uploadFileToS3(uploadUrl, file, validation.contentType, setProgress);
        uploadedCount += 1;
      }

      if (uploadedCount > 0) {
        setSuccess(
          uploadedCount === 1
            ? 'Archivo subido a S3. Procesando análisis automáticamente...'
            : `${uploadedCount} archivos subidos a S3. Procesando análisis automáticamente...`
        );
        onUploadComplete?.();
      }
    } catch (err) {
      setError(err?.message || 'Error al subir el archivo.');
    } finally {
      setUploading(false);
      setCurrentFile('');
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs dark:shadow-none flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
            Ingesta directa a S3
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Subida segura por Pre-signed URL con análisis automático.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-50 text-cyan-700 border border-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:border-cyan-500/30">
            <ImageIcon className="w-3 h-3" /> JPG / PNG · 15 MB
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:border-orange-500/30">
            <Mic className="w-3 h-3" /> MP3 / WAV · 25 MB
          </span>
        </div>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !uploading) inputRef.current?.click();
        }}
        className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 transition cursor-pointer ${
          dragging
            ? 'border-teal-500 bg-teal-50 dark:bg-teal-500/10'
            : 'border-zinc-300 dark:border-zinc-700 hover:border-teal-500 dark:hover:border-teal-400 bg-zinc-50 dark:bg-zinc-950/60'
        } ${uploading ? 'pointer-events-none opacity-80' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
        />

        {uploading ? (
          <div className="w-full max-w-sm text-center space-y-2.5">
            <Loader2 className="w-7 h-7 text-teal-600 dark:text-teal-400 animate-spin mx-auto" />
            <p className="text-sm text-zinc-800 dark:text-zinc-200 truncate">
              Subiendo {currentFile}...
            </p>
            <div className="w-full h-2 bg-zinc-200 dark:bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">{progress}%</p>
          </div>
        ) : (
          <>
            <div className="w-10 h-10 rounded-xl bg-teal-500/10 border border-teal-500/25 flex items-center justify-center mb-2.5">
              <UploadCloud className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            </div>
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200 text-center">
              Arrastra archivos aquí o{' '}
              <span className="text-teal-600 dark:text-teal-400 underline underline-offset-2">
                explora tu equipo
              </span>
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Soporta carga múltiple de imágenes y notas de voz
            </p>
          </>
        )}
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-500 dark:text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{success}</span>
        </div>
      )}
    </section>
  );
}
