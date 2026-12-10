import { Bell } from 'lucide-react';
import type {
  ActionReason,
  CurrentDeviceState,
  DeviceActionResult,
  DevicePendingAction,
} from '../../../hooks/useCurrentDeviceNotifications';

export interface DeviceStatusCardProps {
  state: CurrentDeviceState;
  pendingAction: DevicePendingAction;
  result: DeviceActionResult | null;
  storedTimeZone?: string;
  onActivate: () => void;
  onDisable: () => void;
  onSendTest: () => void;
  onUpdateTimeZone: () => void;
  onReconcile: () => void;
  onRequestSignIn?: () => void;
}

interface BadgeSpec {
  label: string;
  className: string;
}

function badgeForState(state: CurrentDeviceState): BadgeSpec {
  switch (state.kind) {
    case 'active':
      return { label: 'Activo', className: 'bg-success-muted text-success' };
    case 'action-required':
      return { label: 'Requiere acción', className: 'bg-warning-muted text-warning' };
    case 'unavailable':
      return {
        label: state.reason === 'not-configured' ? 'Desactivadas' : 'No disponible',
        className: 'bg-muted text-muted-foreground',
      };
    case 'checking':
      return { label: 'Comprobando...', className: 'bg-info-muted text-info' };
    case 'check-failed':
      return { label: 'Sin confirmar', className: 'bg-warning-muted text-warning' };
    case 'guest':
    default:
      return { label: 'Invitado', className: 'bg-muted text-muted-foreground' };
  }
}

const ACTIVATE_REASONS: ReadonlySet<ActionReason> = new Set<ActionReason>([
  'permission-required',
  'subscription-missing',
  'registration-missing',
  'endpoint-expired',
  'account-mismatch',
]);

function resolveBrowserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

function ActiveDeviceBody({
  busy,
  storedTimeZone,
  currentZone,
  onSendTest,
  onDisable,
  onUpdateTimeZone,
}: {
  busy: boolean;
  storedTimeZone?: string;
  currentZone: string;
  onSendTest: () => void;
  onDisable: () => void;
  onUpdateTimeZone: () => void;
}) {
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Este dispositivo recibe notificaciones push aunque MoneyTrack esté cerrado.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSendTest}
          disabled={busy}
          className="btn-primary control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Enviar notificación de prueba
        </button>
        <button
          type="button"
          onClick={onDisable}
          disabled={busy}
          className="btn-cancel control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Desactivar
        </button>
      </div>
      <div className="text-sm text-muted-foreground">
        <p>
          Zona horaria guardada:{' '}
          <span className="font-medium text-foreground">
            {storedTimeZone || 'sin definir'}
          </span>
        </p>
        <p className="mt-1 text-xs">
          Otro dispositivo no puede sobrescribirla en silencio; actualízala tú
          mismo cuando cambie tu zona.
        </p>
        <button
          type="button"
          onClick={onUpdateTimeZone}
          disabled={busy}
          className="btn-cancel control-target-44 mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {`Actualizar a ${currentZone || 'la zona actual'}`}
        </button>
      </div>
    </>
  );
}

function ActionRequiredBody({
  reason,
  busy,
  onActivate,
}: {
  reason: ActionReason;
  busy: boolean;
  onActivate: () => void;
}) {
  if (reason === 'permission-blocked') {
    return (
      <p className="text-sm text-muted-foreground">
        El permiso de notificaciones está bloqueado. Debes habilitarlo desde la
        configuración del navegador o del sistema y volver a comprobar.
      </p>
    );
  }

  if (reason === 'ios-install-required') {
    return (
      <p className="text-sm text-muted-foreground">
        En iPhone/iPad primero agrega MoneyTrack a la pantalla de inicio
        (Compartir → Agregar a la pantalla de inicio) y ábrelo desde ahí para
        activar las notificaciones.
      </p>
    );
  }

  const isReactivate = reason === 'vapid-key-mismatch';
  const isActivate = ACTIVATE_REASONS.has(reason);

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {isReactivate
          ? 'La configuración de notificaciones cambió. Vuelve a activarlas en este dispositivo.'
          : 'Este dispositivo necesita que actives las notificaciones para recibir avisos push.'}
      </p>
      {(isActivate || isReactivate) && (
        <button
          type="button"
          onClick={onActivate}
          disabled={busy}
          className="btn-primary control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isReactivate ? 'Reactivar' : 'Activar'}
        </button>
      )}
    </>
  );
}

function CheckFailedBody({
  hasPrevious,
  busy,
  onReconcile,
}: {
  hasPrevious: boolean;
  busy: boolean;
  onReconcile: () => void;
}) {
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {hasPrevious
          ? 'No se pudo comprobar el estado de las notificaciones. Vuelve a intentarlo.'
          : 'Aún no confirmamos las notificaciones push en este dispositivo. Los avisos locales pueden aparecer solo mientras MoneyTrack esté abierto.'}
      </p>
      <button
        type="button"
        onClick={onReconcile}
        disabled={busy}
        className="btn-cancel control-target-44 disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Reintentar
      </button>
    </>
  );
}

function DeviceResultMessage({ result }: { result: DeviceActionResult }) {
  if (result.kind === 'success') {
    const text = result.action && result.action !== 'test'
      ? result.message
      : 'Aceptada por el servicio push. La entrega final depende del sistema operativo.';
    return (
      <p className="text-sm text-success">
        {text}
      </p>
    );
  }
  if (result.kind === 'rate-limited') {
    return (
      <p className="text-sm text-warning">
        {`Demasiados intentos. Vuelve a intentarlo a partir de ${result.retryAt}.`}
      </p>
    );
  }
  return <p className="text-sm text-destructive">{result.message}</p>;
}

function unavailableMessage(reason: 'unsupported' | 'insecure-context' | 'not-configured'): string {
  if (reason === 'not-configured') return 'Las notificaciones push están desactivadas por ahora.';
  if (reason === 'unsupported') {
    return 'Este navegador no admite notificaciones push. No es posible activarlas en este dispositivo.';
  }
  return 'Las notificaciones push requieren una conexión segura (HTTPS). No es posible activarlas aquí.';
}

export function DeviceStatusCard({
  state,
  pendingAction,
  result,
  storedTimeZone,
  onActivate,
  onDisable,
  onSendTest,
  onUpdateTimeZone,
  onReconcile,
  onRequestSignIn,
}: DeviceStatusCardProps) {
  const badge = badgeForState(state);
  const busy = pendingAction !== null;
  const currentZone = resolveBrowserZone();

  return (
    <div className="card">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-4">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">
            Notificaciones en este dispositivo
          </h3>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-busy={state.kind === 'checking' || busy}
        className="space-y-3"
      >
        <span className={`inline-block self-start px-2.5 py-1 rounded-full text-xs font-semibold ${badge.className}`}>
          {badge.label}
        </span>

        {state.kind === 'guest' && (
          <>
            <p className="text-sm text-muted-foreground">
              Solo con MoneyTrack abierto: sin iniciar sesión, los avisos aparecen
              únicamente mientras la app está abierta en este dispositivo.
            </p>
            <button
              type="button"
              onClick={() => onRequestSignIn?.()}
              className="btn-primary control-target-44"
            >
              Iniciar sesión para activar
            </button>
          </>
        )}

        {state.kind === 'checking' && (
          <p className="text-sm text-muted-foreground">
            Comprobando el estado de las notificaciones en este dispositivo...
          </p>
        )}

        {state.kind === 'active' && (
          <ActiveDeviceBody
            busy={busy}
            storedTimeZone={storedTimeZone}
            currentZone={currentZone}
            onSendTest={onSendTest}
            onDisable={onDisable}
            onUpdateTimeZone={onUpdateTimeZone}
          />
        )}

        {state.kind === 'action-required' && (
          <ActionRequiredBody reason={state.reason} busy={busy} onActivate={onActivate} />
        )}

        {state.kind === 'unavailable' && (
          <p className="text-sm text-muted-foreground">{unavailableMessage(state.reason)}</p>
        )}

        {state.kind === 'check-failed' && (
          <CheckFailedBody
            hasPrevious={Boolean(state.previous)}
            busy={busy}
            onReconcile={onReconcile}
          />
        )}

        {result && <DeviceResultMessage result={result} />}
      </div>
    </div>
  );
}
