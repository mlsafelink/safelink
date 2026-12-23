import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Eye,
  X,
  Monitor,
  Smartphone,
  Tablet,
  HelpCircle,
  MapPin,
  Globe,
  Clock,
  RefreshCw,
  AlertCircle,
  Cpu,
} from 'lucide-react';
import {
  getDocumentAccessLogs,
  type DocumentTableName,
  type DocumentAccessLog,
} from '@/services/documentService';
import styles from './DocumentAccessModal.module.css';

interface DocumentAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  tableName: DocumentTableName;
  documentId: string;
  documentTitle: string;
  documentCode?: string | null;
  totalViews?: number;
}

const DOC_TYPE_LABELS: Record<DocumentTableName, string> = {
  reportes: 'Propuesta técnica',
  presupuestos: 'Presupuesto',
  instructivos: 'Instructivo',
  reportes_trabajo: 'Informe de trabajo',
};

function getDeviceMeta(deviceType?: string | null) {
  const norm = (deviceType || '').toLowerCase().trim();
  if (norm === 'celular' || norm === 'móvil' || norm === 'movil' || norm === 'mobile') {
    return { label: 'Celular', icon: Smartphone, className: styles.deviceMobile };
  }
  if (norm === 'tablet') {
    return { label: 'Tablet', icon: Tablet, className: styles.deviceTablet };
  }
  if (norm === 'computadora' || norm === 'pc' || norm === 'notebook' || norm === 'desktop') {
    return { label: 'Computadora', icon: Monitor, className: styles.deviceDesktop };
  }
  return { label: 'Dispositivo desconocido', icon: HelpCircle, className: styles.deviceUnknown };
}

function formatLocation(log: DocumentAccessLog): string {
  const parts = [log.city, log.region, log.country]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  if (parts.length === 0) return 'Ubicación no disponible';
  // Evitar duplicar ciudad y región cuando coinciden (ej. "Buenos Aires, Buenos Aires, Argentina")
  const uniqueParts = parts.filter((val, idx) => idx === 0 || val.toLowerCase() !== parts[idx - 1].toLowerCase());
  return uniqueParts.join(', ');
}

function formatDateTime(iso: string): string {
  try {
    return (
      new Date(iso).toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }) + ' hs.'
    );
  } catch {
    return iso;
  }
}

export function DocumentAccessModal({
  isOpen,
  onClose,
  tableName,
  documentId,
  documentTitle,
  documentCode,
  totalViews = 0,
}: DocumentAccessModalProps) {
  const {
    data: logs = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['document-access-logs', tableName, documentId],
    queryFn: () => getDocumentAccessLogs(tableName, documentId),
    enabled: isOpen && !!documentId,
    retry: 1,
    staleTime: 10_000,
  });

  // Cierre con tecla ESC y bloqueo de scroll del fondo
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const displayedTotal = Math.max(totalViews, logs.length);
  const olderUntrackedCount = Math.max(0, totalViews - logs.length);

  return (
    <div
      className={styles.overlay}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="document-access-modal-title"
    >
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* ── HEADER ── */}
        <div className={styles.header}>
          <div className={styles.headerLeft}>
            <div className={styles.headerIcon}>
              <Eye size={19} />
            </div>
            <div className={styles.headerText}>
              <h2 id="document-access-modal-title" className={styles.title}>
                Historial de visualizaciones
              </h2>
              <p className={styles.subtitle} title={documentTitle}>
                {documentTitle}
                {documentCode ? ` · ${documentCode}` : ''}
              </p>
              <div className={styles.docMetaRow}>
                <span className={styles.typeBadge}>{DOC_TYPE_LABELS[tableName]}</span>
                <span className={styles.totalBadge}>
                  <Eye size={12} />
                  {displayedTotal} {displayedTotal === 1 ? 'visualización' : 'visualizaciones'}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Cerrar historial de visualizaciones"
            title="Cerrar (ESC)"
          >
            <X size={20} />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className={styles.body}>
          {isLoading ? (
            <div className={styles.stateBox}>
              <div className={styles.spinner} />
              <span>Cargando visualizaciones...</span>
            </div>
          ) : isError ? (
            <div className={styles.stateBox}>
              <AlertCircle size={32} color="#ef4444" />
              <p className={styles.stateTitle}>No se pudo cargar el historial</p>
              <p className={styles.stateText}>
                {error instanceof Error ? error.message : 'Ocurrió un error al consultar los registros.'}
              </p>
              <button
                type="button"
                className={styles.retryBtn}
                onClick={() => refetch()}
                disabled={isFetching}
              >
                <RefreshCw size={14} />
                Reintentar
              </button>
            </div>
          ) : logs.length === 0 ? (
            <div className={styles.stateBox}>
              <Eye size={34} style={{ opacity: 0.35 }} />
              <p className={styles.stateTitle}>Todavía no hay visualizaciones</p>
              <p className={styles.stateText}>
                {olderUntrackedCount > 0
                  ? `Este documento registra ${olderUntrackedCount} ${olderUntrackedCount === 1 ? 'acceso anterior' : 'accesos anteriores'} a la activación del historial detallado. Las nuevas visitas aparecerán aquí.`
                  : 'Cuando alguien abra el enlace compartido de este documento, el acceso quedará registrado aquí.'}
              </p>
            </div>
          ) : (
            <>
              {olderUntrackedCount > 0 && (
                <div className={styles.historyNote}>
                  Mostrando los <strong>{logs.length}</strong> accesos detallados registrados. Además existen{' '}
                  <strong>{olderUntrackedCount}</strong>{' '}
                  {olderUntrackedCount === 1 ? 'visualización previa' : 'visualizaciones previas'} sin detalle histórico.
                </div>
              )}

              <div className={styles.list}>
                {logs.map((log) => {
                  const device = getDeviceMeta(log.device_type);
                  const DeviceIcon = device.icon;
                  const osLabel = log.os?.trim() || 'No disponible';
                  const ipLabel = log.ip_address?.trim() || 'No disponible';
                  const locationLabel = formatLocation(log);

                  return (
                    <article key={log.id} className={styles.accessCard}>
                      <div className={`${styles.deviceIconBox} ${device.className}`} title={device.label}>
                        <DeviceIcon size={18} />
                      </div>

                      <div className={styles.accessContent}>
                        <div className={styles.accessTopRow}>
                          <span className={styles.timestamp}>
                            <Clock size={13} className={styles.detailIcon} />
                            {formatDateTime(log.accessed_at)}
                          </span>
                          <span className={styles.deviceChip}>
                            {device.label}
                          </span>
                        </div>

                        <div className={styles.detailsGrid}>
                          <span className={styles.detailItem} title="Ubicación aproximada">
                            <MapPin size={13} className={styles.detailIcon} />
                            <span>{locationLabel}</span>
                          </span>

                          <span className={styles.detailItem} title="Sistema operativo">
                            <Cpu size={13} className={styles.detailIcon} />
                            <span>{osLabel}</span>
                          </span>

                          <span className={styles.detailItem} title="Dirección IP">
                            <Globe size={13} className={styles.detailIcon} />
                            <span className={styles.ipValue}>{ipLabel}</span>
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
