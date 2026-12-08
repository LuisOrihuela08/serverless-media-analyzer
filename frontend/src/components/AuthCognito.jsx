import { useState } from 'react';
import {
  signIn,
  signUp,
  confirmSignUp,
  resendSignUpCode,
} from 'aws-amplify/auth';
import {
  ScanSearch,
  Mail,
  Lock,
  KeyRound,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Sun,
  Moon,
  ShieldCheck,
  AudioWaveform,
  Image as ImageIcon,
} from 'lucide-react';

function mapAuthError(err) {
  const name = err?.name || '';
  switch (name) {
    case 'NotAuthorizedException':
      return 'Correo o contraseña incorrectos.';
    case 'UserNotFoundException':
      return 'No existe una cuenta con ese correo.';
    case 'UserNotConfirmedException':
      return 'Tu cuenta aún no está verificada. Ingresa el código enviado a tu correo.';
    case 'UsernameExistsException':
      return 'Ya existe una cuenta registrada con ese correo.';
    case 'InvalidPasswordException':
      return 'La contraseña debe tener al menos 8 caracteres, mayúscula, minúscula y número.';
    case 'CodeMismatchException':
      return 'El código de verificación es incorrecto.';
    case 'ExpiredCodeException':
      return 'El código expiró. Solicita uno nuevo.';
    case 'LimitExceededException':
      return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
    default:
      return err?.message || 'Error de autenticación.';
  }
}

export default function AuthCognito({ onAuthenticated, theme, onToggleTheme }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'confirm'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const resetMessages = () => {
    setError('');
    setInfo('');
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const result = await signIn({ username: email.trim(), password });
      if (result.isSignedIn) {
        onAuthenticated();
      } else if (result.nextStep?.signInStep === 'CONFIRM_SIGN_UP') {
        setMode('confirm');
        setInfo('Ingresa el código de verificación enviado a tu correo.');
      } else {
        setError(`Paso adicional requerido: ${result.nextStep?.signInStep}`);
      }
    } catch (err) {
      if (err?.name === 'UserNotConfirmedException') {
        setMode('confirm');
      }
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const result = await signUp({
        username: email.trim(),
        password,
        options: { userAttributes: { email: email.trim() } },
      });
      if (result.isSignUpComplete) {
        setMode('signin');
        setInfo('Cuenta creada. Ya puedes iniciar sesión.');
      } else {
        setMode('confirm');
        setInfo('Te enviamos un código de 6 dígitos a tu correo.');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      await confirmSignUp({ username: email.trim(), confirmationCode: code.trim() });
      setMode('signin');
      setCode('');
      setInfo('Correo verificado correctamente. Ahora inicia sesión.');
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setError('Ingresa tu correo primero.');
      return;
    }
    resetMessages();
    setLoading(true);
    try {
      await resendSignUpCode({ username: email.trim() });
      setInfo('Nuevo código enviado a tu correo.');
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Left showcase panel */}
      <aside className="hidden lg:flex flex-col justify-between p-12 bg-zinc-900 dark:bg-zinc-900/70 text-zinc-100 border-r border-zinc-800 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgb(45 212 191 / 0.35) 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-400/30 flex items-center justify-center">
            <ScanSearch className="w-5 h-5 text-teal-400" />
          </div>
          <div>
            <p className="font-semibold tracking-tight text-white">Media Analyzer</p>
            <p className="text-xs text-zinc-400">AWS Serverless Trust &amp; Safety Console</p>
          </div>
        </div>

        <div className="relative z-10 space-y-6 max-w-md">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-teal-500/10 text-teal-300 border border-teal-500/30">
            100% Serverless · Event-Driven
          </span>
          <h2 className="text-3xl font-semibold tracking-tight text-white leading-tight">
            Moderación visual y triaje de urgencia en segundos.
          </h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Sube imágenes y notas de voz directamente a Amazon S3 para detectar contenido sensible,
            extraer texto y priorizar reclamos críticos automáticamente.
          </p>

          <div className="grid gap-3 pt-2">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800">
              <ImageIcon className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-zinc-100">Amazon Rekognition</p>
                <p className="text-xs text-zinc-400">Etiquetado, moderación automática y OCR de líneas.</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800">
              <AudioWaveform className="w-4 h-4 text-orange-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-zinc-100">Transcribe + Comprehend</p>
                <p className="text-xs text-zinc-400">Transcripción en español, sentimiento y clasificación de urgencia.</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800">
              <ShieldCheck className="w-4 h-4 text-teal-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-zinc-100">Aislamiento por usuario</p>
                <p className="text-xs text-zinc-400">Cognito JWT + Pre-signed URLs privadas por cuenta.</p>
              </div>
            </div>
          </div>
        </div>

        <p className="relative z-10 text-xs text-zinc-500">
          Lambda · S3 · DynamoDB · EventBridge · API Gateway · Cognito
        </p>
      </aside>

      {/* Right auth form */}
      <div className="relative flex flex-col items-center justify-center px-4 py-12">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className="absolute top-5 right-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-zinc-600" />}
          <span>{theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}</span>
        </button>

        <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-sm dark:shadow-none p-8">
          <div className="flex items-center gap-3 mb-6 lg:hidden">
            <div className="w-10 h-10 rounded-xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-center">
              <ScanSearch className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-900 dark:text-white">Media Analyzer</h1>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Moderación y urgencia en AWS</p>
            </div>
          </div>

          <div className="mb-6">
            <h1 className="text-xl font-semibold text-zinc-900 dark:text-white">
              {mode === 'signin'
                ? 'Bienvenido de nuevo'
                : mode === 'signup'
                ? 'Crea tu cuenta'
                : 'Verifica tu correo'}
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              {mode === 'signin'
                ? 'Accede a tu consola privada de análisis multimedia.'
                : mode === 'signup'
                ? 'Regístrate para subir y analizar tus archivos.'
                : 'Introduce el código que enviamos a tu bandeja.'}
            </p>
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-zinc-100 dark:bg-zinc-950 p-1 mb-6 border border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => { resetMessages(); setMode('signin'); }}
              className={`py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'signin'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => { resetMessages(); setMode('signup'); }}
              className={`py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
                mode === 'signup' || mode === 'confirm'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              Crear cuenta
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-500 dark:text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{info}</span>
            </div>
          )}

          {mode === 'confirm' ? (
            <form onSubmit={handleConfirm} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Correo
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu@correo.com"
                    className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 pl-9 pr-3 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Código de verificación
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 pl-9 pr-3 py-2.5 text-sm text-zinc-900 dark:text-white tracking-widest placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-zinc-950 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Verificar cuenta
              </button>

              <button
                type="button"
                onClick={handleResend}
                disabled={loading}
                className="w-full text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline py-1 cursor-pointer"
              >
                ¿No recibiste el código? Reenviar
              </button>
            </form>
          ) : (
            <form onSubmit={mode === 'signin' ? handleSignIn : handleSignUp} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Correo
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu@correo.com"
                    className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 pl-9 pr-3 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  Contraseña
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 pl-9 pr-3 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
                {mode === 'signup' && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5">
                    Mínimo 8 caracteres, incluyendo mayúscula, minúscula y número.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-zinc-950 disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'signin' ? 'Entrar' : 'Registrarme'}
              </button>

              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() => { resetMessages(); setMode('confirm'); }}
                  className="w-full text-xs text-zinc-500 dark:text-zinc-400 hover:text-teal-600 dark:hover:text-teal-400 py-1 cursor-pointer"
                >
                  ¿Ya tienes un código de verificación? Confirmar cuenta
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
