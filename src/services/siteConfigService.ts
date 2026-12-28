import { supabase } from '@/lib/supabase';

export type SiteConfig = {
  whatsapp: string;
  whatsapp_mensaje: string;
  instagram: string;
  google_reviews: string;
};

export const SITE_CONFIG_KEY = 'sl_site_config';

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  whatsapp: '',
  whatsapp_mensaje: 'Hola! Quiero hacer una consulta.',
  instagram: 'instagram.com/ml.safelink',
  google_reviews: 'https://www.google.com/search?q=SafeLink+reseñas',
};

function readLocalFallback(): SiteConfig {
  try {
    const raw = localStorage.getItem(SITE_CONFIG_KEY);
    if (!raw) return DEFAULT_SITE_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      whatsapp: typeof parsed.whatsapp === 'string' ? parsed.whatsapp : '',
      whatsapp_mensaje:
        typeof parsed.whatsapp_mensaje === 'string' && parsed.whatsapp_mensaje.trim()
          ? parsed.whatsapp_mensaje
          : DEFAULT_SITE_CONFIG.whatsapp_mensaje,
      instagram: typeof parsed.instagram === 'string' && parsed.instagram.trim()
        ? parsed.instagram
        : DEFAULT_SITE_CONFIG.instagram,
      google_reviews:
        typeof (parsed.google_reviews || parsed.googleReviews) === 'string' &&
        (parsed.google_reviews || parsed.googleReviews).trim()
          ? (parsed.google_reviews || parsed.googleReviews)
          : DEFAULT_SITE_CONFIG.google_reviews,
    };
  } catch {
    return DEFAULT_SITE_CONFIG;
  }
}

function writeLocalCache(cfg: SiteConfig) {
  try {
    localStorage.setItem(SITE_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // noop
  }
}

/**
 * Normaliza un número de WhatsApp a dígitos internacionales válidos para wa.me.
 * Soporta formatos comunes de Argentina (ej. 5491112345678, +54 9 11 ..., 11 1234-5678, 011 1234-5678).
 */
export function normalizeWhatsappNumber(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';

  // Ya tiene prefijo Argentina celular (549...)
  if (digits.startsWith('549') && digits.length >= 12) {
    return digits;
  }
  // Prefijo 54 sin el 9 (ej. 541112345678)
  if (digits.startsWith('54') && digits.length === 12) {
    return `549${digits.slice(2)}`;
  }
  // Número local con 0 adelante (ej. 01112345678)
  if (digits.startsWith('0') && digits.length === 11) {
    return `549${digits.slice(1)}`;
  }
  // Número local de 10 dígitos sin 0 ni 54 (ej. 1112345678)
  if (digits.length === 10) {
    return `549${digits}`;
  }

  return digits;
}

/**
 * Construye el enlace universal de WhatsApp (abre la app en móvil y WhatsApp Web/Desktop en PC).
 * Devuelve null si no hay número configurado.
 */
export function buildWhatsappUrl(numero: string, mensaje?: string): string | null {
  const normalized = normalizeWhatsappNumber(numero);
  if (!normalized) return null;

  const text = (mensaje || '').trim() || DEFAULT_SITE_CONFIG.whatsapp_mensaje;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export const siteConfigService = {
  async get(): Promise<SiteConfig> {
    try {
      const { data, error } = await supabase
        .from('site_config')
        .select('whatsapp, whatsapp_mensaje, instagram, google_reviews')
        .eq('id', 1)
        .maybeSingle();

      if (!error && data) {
        const cfg: SiteConfig = {
          whatsapp: data.whatsapp || '',
          whatsapp_mensaje: data.whatsapp_mensaje || DEFAULT_SITE_CONFIG.whatsapp_mensaje,
          instagram: data.instagram || DEFAULT_SITE_CONFIG.instagram,
          google_reviews: data.google_reviews || DEFAULT_SITE_CONFIG.google_reviews,
        };
        writeLocalCache(cfg);
        return cfg;
      }

      if (error) {
        console.warn('[siteConfigService] Error leyendo site_config en Supabase, usando fallback:', error.message);
      }
    } catch (err) {
      console.warn('[siteConfigService] Excepción leyendo site_config:', err);
    }

    return readLocalFallback();
  },

  async save(cfg: SiteConfig): Promise<SiteConfig> {
    const clean: SiteConfig = {
      whatsapp: normalizeWhatsappNumber(cfg.whatsapp),
      whatsapp_mensaje: cfg.whatsapp_mensaje.trim() || DEFAULT_SITE_CONFIG.whatsapp_mensaje,
      instagram: cfg.instagram.trim() || DEFAULT_SITE_CONFIG.instagram,
      google_reviews: cfg.google_reviews.trim() || DEFAULT_SITE_CONFIG.google_reviews,
    };

    const { error } = await supabase
      .from('site_config')
      .upsert(
        {
          id: 1,
          whatsapp: clean.whatsapp,
          whatsapp_mensaje: clean.whatsapp_mensaje,
          instagram: clean.instagram,
          google_reviews: clean.google_reviews,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

    if (error) {
      throw new Error(error.message || 'No se pudo guardar la configuración en Supabase.');
    }

    writeLocalCache(clean);
    return clean;
  },
};
