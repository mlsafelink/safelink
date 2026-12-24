import { supabase } from '@/lib/supabase';
import type { CamaraItem } from '@/features/documents/constants/instructivoApps';
import { normalizeNombreEnlace, generatePublicCode } from '@/features/documents/constants/instructivoApps';

// ---- Tipos base ----
export type DocumentStatus = 'draft' | 'published';

export type FotoItem = {
  url: string;
  descripcion?: string;
};

export type DocumentFoto = string | FotoItem;

export function normalizeFoto(foto: DocumentFoto): FotoItem {
  if (typeof foto === 'string') {
    return { url: foto, descripcion: '' };
  }
  return {
    url: foto?.url || '',
    descripcion: foto?.descripcion || '',
  };
}

export function normalizeFotos(fotos?: DocumentFoto[] | null): FotoItem[] {
  if (!fotos || !Array.isArray(fotos)) return [];
  return fotos.map(normalizeFoto);
}

export type Reporte = {
  id: string;
  consorcio_id: string;
  public_id: string;
  codigo?: string | null;
  fecha: string;
  titulo: string;
  motivo: string | null;
  descripcion: string | null;
  diagnostico: string | null;
  trabajo_realizado: string | null;
  recomendaciones: string | null;
  conclusiones: string | null;
  fotografias: DocumentFoto[];
  incluir_fotografias?: boolean | null;
  observaciones: string | null;
  nombre_enlace?: string | null;
  codigo_publico?: string | null;
  public_slug?: string | null;

  // Campos de plantilla y soporte
  equipo_relevado: string | null;
  inspeccion_realizada: string | null;
  cliente_nombre: string | null;
  cliente_direccion: string | null;
  fecha_instalacion: string | null;
  tecnico_nombre: string | null;
  url_sitio_web: string | null;
  telefono_soporte: string | null;
  email_soporte: string | null;
  horario_soporte: string | null;

  access_count?: number;
  version: number;
  created_at: string;
  // JOIN
  consorcios?: { nombre: string; direccion?: string; administraciones?: { nombre: string } };
};

export type PresupuestoEstado = 'enviado' | 'visto' | 'compartido' | 'aceptado';

export type Presupuesto = {
  id: string;
  consorcio_id: string;
  public_id: string;
  reporte_id?: string | null;
  codigo?: string | null;
  titulo: string;
  fecha: string;
  materiales: MaterialItem[];
  mano_obra: number;
  descuentos: number;
  total: number;
  validez: string | null;
  garantia: string | null;
  condiciones: string | null;
  observaciones: string | null;
  descripcion: string | null;
  telefono_soporte: string | null;
  email_soporte: string | null;
  horario_soporte: string | null;
  url_sitio_web: string | null;
  nombre_enlace?: string | null;
  codigo_publico?: string | null;
  public_slug?: string | null;
  estado?: PresupuestoEstado;
  aceptado_at?: string | null;
  access_count?: number;
  version: number;
  created_at: string;
  consorcios?: { nombre: string; direccion?: string; administraciones?: { nombre: string } };
  reportes?: Reporte | null;
};

export type MaterialItem = {
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
};

export type ReporteTrabajo = {
  id: string;
  consorcio_id: string;
  public_id: string;
  codigo?: string | null;
  fecha: string;
  titulo: string;
  tecnico_nombre: string | null;
  cliente_nombre: string | null;
  cliente_direccion: string | null;
  descripcion_trabajos: string | null;
  equipamiento_instalado: string | null;
  materiales_utilizados: string | null;
  configuraciones_realizadas: string | null;
  observaciones: string | null;
  fotografias: DocumentFoto[];
  garantia: string | null;
  firmas: any[];
  presupuesto_id?: string | null;
  reporte_id?: string | null;
  url_sitio_web: string | null;
  telefono_soporte: string | null;
  email_soporte: string | null;
  horario_soporte: string | null;
  nombre_enlace?: string | null;
  codigo_publico?: string | null;
  public_slug?: string | null;
  access_count?: number;
  version: number;
  created_at: string;
  consorcios?: { nombre: string; direccion?: string; administraciones?: { nombre: string } };
  presupuestos?: Presupuesto | null;
  reportes?: Reporte | null;
};

export type Instructivo = {
  id: string;
  consorcio_id: string;
  public_id: string;
  titulo: string;
  app_camaras?: 'imou' | 'dmss' | 'easy_viewer_pro' | string | null;
  tipo_dispositivo?: 'XVR' | 'NVR' | 'Cámara inalámbrica' | string | null;
  camaras?: CamaraItem[] | null;
  contenido?: InstructivoBloque[] | null;

  nombre_app: string | null;
  texto_descarga: string | null;
  url_google_play: string | null;
  url_app_store: string | null;
  texto_post_instalacion: string | null;
  qr_image_url: string | null;
  nombre_dispositivo: string | null;
  usuario_dispositivo: string | null;
  password_dispositivo: string | null;
  cliente_nombre: string | null;
  cliente_direccion: string | null;
  fecha_instalacion: string | null;
  tecnico_nombre: string | null;
  url_sitio_web: string | null;
  telefono_soporte: string | null;
  email_soporte: string | null;
  horario_soporte: string | null;
  numero_serie: string | null;

  nombre_enlace?: string | null;
  codigo_publico?: string | null;
  public_slug?: string | null;

  access_count?: number;
  version: number;
  created_at: string;
  consorcios?: { nombre: string; administraciones?: { nombre: string } };
};

export type InstructivoBloque = {
  tipo: 'texto' | 'imagen' | 'titulo';
  contenido: string;
};

export type DocumentTableName = 'reportes' | 'presupuestos' | 'reportes_trabajo' | 'instructivos';

export type DocumentAccessLog = {
  id: string;
  table_name: DocumentTableName;
  document_id: string;
  identifier: string | null;
  ip_address: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  device_type: string | null;
  os: string | null;
  user_agent: string | null;
  accessed_at: string;
};

// Evita doble registro accidental por doble montaje de StrictMode en la misma sesión de pestaña
const recentAccessCalls = new Map<string, number>();
const DEDUPE_WINDOW_MS = 1500;

// Obtiene ubicación aproximada por IP (sin GPS ni permisos al visitante),
// reutilizando los mismos proveedores que landingService y securityService.
async function fetchApproxGeo(): Promise<{ country: string | null; region: string | null; city: string | null }> {
  const empty = { country: null, region: null, city: null };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://ipwho.is/', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && json.success !== false) {
        const country = typeof json.country === 'string' && json.country.trim() ? json.country.trim() : null;
        const region = typeof json.region === 'string' && json.region.trim() ? json.region.trim() : null;
        const city = typeof json.city === 'string' && json.city.trim() ? json.city.trim() : null;
        if (country || region || city) return { country, region, city };
      }
    }
  } catch {
    // fallback silencioso
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://ipapi.co/json/', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (json && !json.error) {
        return {
          country: typeof json.country_name === 'string' && json.country_name.trim() ? json.country_name.trim() : null,
          region: typeof json.region === 'string' && json.region.trim() ? json.region.trim() : null,
          city: typeof json.city === 'string' && json.city.trim() ? json.city.trim() : null,
        };
      }
    }
  } catch {
    // fallback silencioso
  }

  return empty;
}

// ---- Función para registrar acceso público a documentos ----
export async function trackDocumentAccess(
  tableName: DocumentTableName,
  identifier: string
): Promise<number | null> {
  if (!identifier) return null;

  const dedupeKey = `${tableName}:${identifier}`;
  const now = Date.now();
  const lastCall = recentAccessCalls.get(dedupeKey);
  if (lastCall && now - lastCall < DEDUPE_WINDOW_MS) {
    return null;
  }
  recentAccessCalls.set(dedupeKey, now);

  // Obtiene ubicación aproximada sin bloquear con errores;
  // IP pública real, User-Agent, dispositivo, SO y fecha/hora se capturan en el servidor (PostgreSQL request.headers)
  const geo = await fetchApproxGeo();

  try {
    const { data, error } = await supabase.rpc('increment_document_access', {
      p_table_name: tableName,
      p_identifier: identifier,
      p_country: geo.country,
      p_region: geo.region,
      p_city: geo.city,
    });

    if (!error) {
      return typeof data === 'number' ? data : null;
    }

    // Compatibilidad si la migración SQL actualizada aún no se ejecutó en Supabase
    const fallback = await supabase.rpc('increment_document_access', {
      p_table_name: tableName,
      p_identifier: identifier,
    });
    if (fallback.error) {
      console.warn(`[trackDocumentAccess] No se pudo registrar acceso en ${tableName}:`, fallback.error.message);
      return null;
    }
    return typeof fallback.data === 'number' ? fallback.data : null;
  } catch (err) {
    console.warn(`[trackDocumentAccess] Excepción al registrar acceso en ${tableName}:`, err);
    return null;
  }
}

// ---- Consulta de historial detallado de visualizaciones (solo usuarios autenticados vía RLS) ----
export async function getDocumentAccessLogs(
  tableName: DocumentTableName,
  documentId: string
): Promise<DocumentAccessLog[]> {
  const { data, error } = await supabase
    .from('document_access_logs')
    .select('id, table_name, document_id, identifier, ip_address, country, region, city, device_type, os, user_agent, accessed_at')
    .eq('table_name', tableName)
    .eq('document_id', documentId)
    .order('accessed_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'No se pudo cargar el historial de visualizaciones.');
  }

  return (data || []) as DocumentAccessLog[];
}

// ---- Función de generación de Códigos Únicos ----
export async function generateUniqueDocCode(
  prefix: 'RT' | 'PRES' | 'RTE',
  tableName: 'reportes' | 'presupuestos' | 'reportes_trabajo'
): Promise<string> {
  const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const searchPattern = `${prefix}-${todayStr}-%`;

  let maxSeq = 0;
  try {
    const { data } = await supabase
      .from(tableName)
      .select('codigo')
      .like('codigo', searchPattern)
      .order('created_at', { ascending: false });

    if (data && data.length > 0) {
      for (const item of data) {
        if (item.codigo) {
          const parts = item.codigo.split('-');
          if (parts.length === 3) {
            const seq = parseInt(parts[2], 10);
            if (!isNaN(seq) && seq > maxSeq) {
              maxSeq = seq;
            }
          }
        }
      }
    }
  } catch (e) {
    console.warn('Error al verificar código secuencial:', e);
  }

  if (maxSeq === 0) {
    try {
      const { count } = await supabase
        .from(tableName)
        .select('id', { count: 'exact', head: true });
      maxSeq = count || 0;
    } catch {
      maxSeq = 0;
    }
  }

  const nextSeq = (maxSeq + 1).toString().padStart(4, '0');
  return `${prefix}-${todayStr}-${nextSeq}`;
}

// ---- Servicios ----

export async function ensureUniqueDocumentSlug(
  tableName: 'reportes' | 'presupuestos' | 'reportes_trabajo' | 'instructivos',
  nombreEnlace: string,
  currentCode: string,
  excludeId?: string
): Promise<{ public_slug: string; codigo_publico: string }> {
  let code = currentCode || generatePublicCode(4);
  const normalized = normalizeNombreEnlace(nombreEnlace);
  if (!normalized) return { public_slug: '', codigo_publico: code };

  for (let attempt = 0; attempt < 10; attempt++) {
    const slug = `${normalized}-${code}`;
    let query = supabase
      .from(tableName)
      .select('id')
      .eq('public_slug', slug);

    if (excludeId) {
      query = query.neq('id', excludeId);
    }

    const { data } = await query.maybeSingle();
    if (!data) {
      return { public_slug: slug, codigo_publico: code };
    }
    code = generatePublicCode(4);
  }

  return { public_slug: `${normalized}-${code}-${Date.now().toString().slice(-4)}`, codigo_publico: code };
}

export const reporteService = {
  async getAll() {
    const { data, error } = await supabase
      .from('reportes')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data as Reporte[];
  },

  async getByPublicId(identifier: string) {
    // 1. Buscar primero por public_slug
    let { data } = await supabase
      .from('reportes')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
      .eq('public_slug', identifier)
      .is('deleted_at', null)
      .maybeSingle();

    // 2. Si no se encontró por slug y es formato UUID válido, buscar por public_id o id
    if (!data) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
      if (isUuid) {
        const res = await supabase
          .from('reportes')
          .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
          .or(`public_id.eq.${identifier},id.eq.${identifier}`)
          .is('deleted_at', null)
          .maybeSingle();
        data = res.data;
      }
    }

    if (!data) {
      throw new Error('Reporte no encontrado');
    }
    return data as Reporte & { consorcios: { nombre: string; direccion?: string; administraciones: { nombre: string } } };
  },

  async ensureUniqueSlug(nombreEnlace: string, currentCode: string, excludeId?: string) {
    return ensureUniqueDocumentSlug('reportes', nombreEnlace, currentCode, excludeId);
  },

  async create(reporte: Partial<Reporte>) {
    if (!reporte.codigo) {
      reporte.codigo = await generateUniqueDocCode('RT', 'reportes');
    }
    let res = await supabase
      .from('reportes')
      .insert(reporte)
      .select()
      .single();

    // Fallback si la tabla 'reportes' en Supabase aún no tiene la columna 'codigo'
    if (res.error && (res.error.message?.includes("'codigo'") || res.error.message?.includes('codigo'))) {
      console.warn('[reporteService] Columna codigo no existe en reportes, guardando sin código:', res.error.message);
      const { codigo: _ignored, ...reporteSinCodigo } = reporte;
      res = await supabase
        .from('reportes')
        .insert(reporteSinCodigo)
        .select()
        .single();
    }

    if (res.error) throw res.error;
    return res.data as Reporte;
  },

  async update(id: string, reporte: Partial<Reporte>) {
    let res = await supabase
      .from('reportes')
      .update(reporte)
      .eq('id', id)
      .select()
      .single();

    // Fallback si la tabla 'reportes' en Supabase aún no tiene la columna 'codigo'
    if (res.error && (res.error.message?.includes("'codigo'") || res.error.message?.includes('codigo'))) {
      console.warn('[reporteService] Columna codigo no existe en reportes, actualizando sin código:', res.error.message);
      const { codigo: _ignored, ...reporteSinCodigo } = reporte;
      res = await supabase
        .from('reportes')
        .update(reporteSinCodigo)
        .eq('id', id)
        .select()
        .single();
    }

    if (res.error) throw res.error;
    return res.data as Reporte;
  },

  async delete(id: string) {
    const { error } = await supabase
      .from('reportes')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },
};

export const presupuestoService = {
  async getAll() {
    let { data, error } = await supabase
      .from('presupuestos')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre)), reportes (id, codigo, titulo, public_id, public_slug)`)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) {
      // Fallback if 'reportes' FK relationship does not exist in PostgREST schema cache
      const res = await supabase
        .from('presupuestos')
        .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
        .is('deleted_at', null)
        .order('created_at', { ascending: false });
      if (res.error) throw res.error;
      data = res.data;
    }
    return data as Presupuesto[];
  },

  async getByPublicId(identifier: string) {
    // 1. Buscar primero por public_slug
    let { data, error } = await supabase
      .from('presupuestos')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre)), reportes (id, codigo, titulo, public_id, public_slug)`)
      .eq('public_slug', identifier)
      .is('deleted_at', null)
      .maybeSingle();

    if (error) {
      const res = await supabase
        .from('presupuestos')
        .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
        .eq('public_slug', identifier)
        .is('deleted_at', null)
        .maybeSingle();
      data = res.data;
    }

    // 2. Si no se encontró por slug y es formato UUID válido, buscar por public_id o id
    if (!data) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
      if (isUuid) {
        let res = await supabase
          .from('presupuestos')
          .select(`*, consorcios (nombre, direccion, administraciones (nombre)), reportes (id, codigo, titulo, public_id, public_slug)`)
          .or(`public_id.eq.${identifier},id.eq.${identifier}`)
          .is('deleted_at', null)
          .maybeSingle();
        if (res.error) {
          res = await supabase
            .from('presupuestos')
            .select(`*, consorcios (nombre, direccion, administraciones (nombre))`)
            .or(`public_id.eq.${identifier},id.eq.${identifier}`)
            .is('deleted_at', null)
            .maybeSingle();
        }
        data = res.data;
      }
    }

    if (!data) {
      throw new Error('Presupuesto no encontrado');
    }
    return data as Presupuesto & {
      consorcios: { nombre: string; direccion?: string; administraciones: { nombre: string } };
      reportes?: { id: string; codigo?: string; titulo: string; public_id: string; public_slug?: string } | null;
    };
  },

  async ensureUniqueSlug(nombreEnlace: string, currentCode: string, excludeId?: string) {
    return ensureUniqueDocumentSlug('presupuestos', nombreEnlace, currentCode, excludeId);
  },

  async create(presupuesto: Partial<Presupuesto>) {
    const codigo = presupuesto.codigo || (await generateUniqueDocCode('PRES', 'presupuestos'));
    const payload = {
      estado: 'enviado' as PresupuestoEstado,
      codigo,
      ...presupuesto,
    };
    const { data, error } = await supabase
      .from('presupuestos')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data as Presupuesto;
  },

  async update(id: string, presupuesto: Partial<Presupuesto>) {
    const { data, error } = await supabase
      .from('presupuestos')
      .update(presupuesto)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as Presupuesto;
  },

  async delete(id: string) {
    const { error } = await supabase
      .from('presupuestos')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },
};

export const reporteTrabajoService = {
  async getAll() {
    const { data, error } = await supabase
      .from('reportes_trabajo')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre)), presupuestos (id, codigo, titulo, public_id, public_slug)`)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data || []) as ReporteTrabajo[];
  },

  async getByPublicId(identifier: string) {
    // 1. Buscar primero por public_slug
    let { data } = await supabase
      .from('reportes_trabajo')
      .select(`*, consorcios (nombre, direccion, administraciones (nombre)), presupuestos (id, codigo, titulo, public_id, public_slug), reportes (id, codigo, titulo, public_id, public_slug)`)
      .eq('public_slug', identifier)
      .is('deleted_at', null)
      .maybeSingle();

    // 2. Si no se encontró por slug y es formato UUID válido, buscar por public_id o id
    if (!data) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
      if (isUuid) {
        const res = await supabase
          .from('reportes_trabajo')
          .select(`*, consorcios (nombre, direccion, administraciones (nombre)), presupuestos (id, codigo, titulo, public_id, public_slug), reportes (id, codigo, titulo, public_id, public_slug)`)
          .or(`public_id.eq.${identifier},id.eq.${identifier}`)
          .is('deleted_at', null)
          .maybeSingle();
        data = res.data;
      }
    }

    if (!data) {
      throw new Error('Reporte de trabajo no encontrado');
    }
    return data as ReporteTrabajo & {
      consorcios: { nombre: string; direccion?: string; administraciones: { nombre: string } };
      presupuestos?: { id: string; codigo?: string; titulo: string; public_id: string; public_slug?: string } | null;
      reportes?: { id: string; codigo?: string; titulo: string; public_id: string; public_slug?: string } | null;
    };
  },

  async ensureUniqueSlug(nombreEnlace: string, currentCode: string, excludeId?: string) {
    return ensureUniqueDocumentSlug('reportes_trabajo', nombreEnlace, currentCode, excludeId);
  },

  async create(reporteTrabajo: Partial<ReporteTrabajo>) {
    if (!reporteTrabajo.codigo) {
      reporteTrabajo.codigo = await generateUniqueDocCode('RTE', 'reportes_trabajo');
    }
    const payload: any = { ...reporteTrabajo };
    if (!payload.presupuesto_id || payload.presupuesto_id === '') delete payload.presupuesto_id;
    if (!payload.reporte_id || payload.reporte_id === '') delete payload.reporte_id;

    const { data, error } = await supabase
      .from('reportes_trabajo')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data as ReporteTrabajo;
  },

  async update(id: string, reporteTrabajo: Partial<ReporteTrabajo>) {
    const payload: any = { ...reporteTrabajo };
    if (!payload.presupuesto_id || payload.presupuesto_id === '') payload.presupuesto_id = null;
    if (!payload.reporte_id || payload.reporte_id === '') payload.reporte_id = null;

    const { data, error } = await supabase
      .from('reportes_trabajo')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as ReporteTrabajo;
  },

  async delete(id: string) {
    const { error } = await supabase
      .from('reportes_trabajo')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },
};

export const instructivoService = {
  async getAll() {
    const { data, error } = await supabase
      .from('instructivos')
      .select(`*, consorcios (nombre, administraciones (nombre))`)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data as Instructivo[];
  },

  async getByPublicId(identifier: string) {
    // 1. Buscar primero por public_slug (formato nuevo: JuanBJusto-EVP-21-9-26-X7K2)
    let { data } = await supabase
      .from('instructivos')
      .select(`*, consorcios (nombre, administraciones (nombre))`)
      .eq('public_slug', identifier)
      .is('deleted_at', null)
      .maybeSingle();

    // 2. Si no se encontró por slug y es formato UUID válido, buscar por public_id o id (formato antiguo)
    if (!data) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
      if (isUuid) {
        const res = await supabase
          .from('instructivos')
          .select(`*, consorcios (nombre, administraciones (nombre))`)
          .or(`public_id.eq.${identifier},id.eq.${identifier}`)
          .is('deleted_at', null)
          .maybeSingle();
        data = res.data;
      }
    }

    if (!data) {
      throw new Error('Instructivo no encontrado');
    }
    return data as Instructivo & { consorcios: { nombre: string; administraciones: { nombre: string } } };
  },

  async ensureUniqueSlug(nombreEnlace: string, currentCode: string, excludeId?: string) {
    return ensureUniqueDocumentSlug('instructivos', nombreEnlace, currentCode, excludeId);
  },

  async create(instructivo: Partial<Instructivo>) {
    const { data, error } = await supabase
      .from('instructivos')
      .insert(instructivo)
      .select()
      .single();
    if (error) throw error;
    return data as Instructivo;
  },

  async update(id: string, instructivo: Partial<Instructivo>) {
    const { data, error } = await supabase
      .from('instructivos')
      .update(instructivo)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data as Instructivo;
  },

  async delete(id: string) {
    const { error } = await supabase
      .from('instructivos')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },
};
