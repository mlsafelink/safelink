// SafeLink — Edge Function: track-document-access
// Registra cada visualización de un enlace público de documento en el servidor:
// - Captura IP pública real contemplando headers de proxy.
// - Determina tipo de dispositivo y sistema operativo desde User-Agent.
// - Obtiene ubicación aproximada por geolocalización IP (sin GPS ni permisos).
// - Incrementa access_count y guarda el registro de forma atómica con service_role.
// - Nunca expone el historial de accesos a visitantes externos.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ALLOWED_TABLES = new Set([
  'reportes',
  'presupuestos',
  'reportes_trabajo',
  'instructivos',
]);

// ── Utilidades de IP ──────────────────────────────────────────────────────────

function isPrivateOrInvalidIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  if (!clean || clean === 'unknown' || clean === 'localhost' || clean === '::1') return true;
  if (clean.startsWith('127.') || clean.startsWith('10.') || clean.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  if (clean.startsWith('169.254.') || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
  // Validación básica IPv4 / IPv6
  const isIpv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean);
  const isIpv6 = clean.includes(':') && /^[0-9a-f:]+$/.test(clean);
  return !isIpv4 && !isIpv6;
}

function cleanIpCandidate(raw: string): string {
  let ip = raw.trim();
  // Quitar puerto en IPv4 con formato "1.2.3.4:12345"
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  // Quitar corchetes en IPv6 "[2001:db8::1]"
  ip = ip.replace(/^\[|\]$/g, '');
  // Quitar prefijo IPv4 mapeado en IPv6 "::ffff:1.2.3.4"
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip;
}

function extractClientIp(req: Request): string | null {
  const candidates: string[] = [];

  const singleHeaders = [
    'cf-connecting-ip',
    'true-client-ip',
    'x-real-ip',
    'fly-client-ip',
    'x-client-ip',
  ];

  for (const h of singleHeaders) {
    const val = req.headers.get(h);
    if (val) candidates.push(val);
  }

  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    for (const part of xff.split(',')) {
      if (part.trim()) candidates.push(part.trim());
    }
  }

  const cleaned = candidates.map(cleanIpCandidate).filter(Boolean);

  // Preferir la primera IP pública válida
  for (const ip of cleaned) {
    if (!isPrivateOrInvalidIp(ip)) return ip;
  }

  // Fallback a la primera IP sintácticamente válida (ej. entornos locales)
  return cleaned[0] ?? null;
}

// ── Detección de Dispositivo y Sistema Operativo desde User-Agent ─────────────

function parseDeviceType(ua: string): string {
  if (!ua || !ua.trim()) return 'Dispositivo desconocido';
  const lower = ua.toLowerCase();

  if (
    /ipad|tablet|playbook|silk|kindle|sm-t|gt-p|nexus 7|nexus 9|nexus 10/.test(lower) ||
    (lower.includes('android') && !lower.includes('mobile'))
  ) {
    return 'Tablet';
  }

  if (
    /iphone|ipod|android.*mobile|windows phone|blackberry|bb10|opera mini|opera mobi|iemobile|mobile/.test(lower)
  ) {
    return 'Celular';
  }

  if (
    /windows nt|macintosh|mac os x|cros|x11|linux|ubuntu|fedora|debian|mozilla\/5\.0/.test(lower)
  ) {
    return 'Computadora';
  }

  return 'Dispositivo desconocido';
}

function parseOperatingSystem(ua: string): string {
  if (!ua || !ua.trim()) return 'No identificado';
  const lower = ua.toLowerCase();

  if (/iphone|ipad|ipod/.test(lower)) return 'iOS';
  if (/android/.test(lower)) return 'Android';
  if (/windows phone/.test(lower)) return 'Windows Phone';
  if (/windows nt 10\.0/.test(lower)) return 'Windows';
  if (/windows nt 6\.3/.test(lower)) return 'Windows 8.1';
  if (/windows nt 6\.2/.test(lower)) return 'Windows 8';
  if (/windows nt 6\.1/.test(lower)) return 'Windows 7';
  if (/windows/.test(lower)) return 'Windows';
  if (/cros/.test(lower)) return 'ChromeOS';
  if (/macintosh|mac os x/.test(lower)) return 'macOS';
  if (/ubuntu/.test(lower)) return 'Linux (Ubuntu)';
  if (/fedora/.test(lower)) return 'Linux (Fedora)';
  if (/linux/.test(lower)) return 'Linux';

  return 'No identificado';
}

// ── Geolocalización aproximada por IP (servidor, sin GPS) ─────────────────────

interface GeoInfo {
  country: string | null;
  region: string | null;
  city: string | null;
}

function cleanGeoVal(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed;
}

async function lookupIpGeolocation(ip: string | null): Promise<GeoInfo> {
  const empty: GeoInfo = { country: null, region: null, city: null };
  if (!ip || isPrivateOrInvalidIp(ip)) return empty;

  const encodedIp = encodeURIComponent(ip);

  // Intento 1: ipwho.is
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`https://ipwho.is/${encodedIp}?lang=es`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = await res.json();
      if (json && json.success !== false) {
        const country = cleanGeoVal(json.country);
        const region = cleanGeoVal(json.region);
        const city = cleanGeoVal(json.city);
        if (country || region || city) {
          return { country, region, city };
        }
      }
    }
  } catch (err) {
    console.warn('[track-document-access] Fallback ipwho.is:', err instanceof Error ? err.message : err);
  }

  // Intento 2: ipapi.co
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`https://ipapi.co/${encodedIp}/json/`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = await res.json();
      if (json && !json.error) {
        return {
          country: cleanGeoVal(json.country_name),
          region: cleanGeoVal(json.region),
          city: cleanGeoVal(json.city),
        };
      }
    }
  } catch (err) {
    console.warn('[track-document-access] Fallback ipapi.co:', err instanceof Error ? err.message : err);
  }

  return empty;
}

// ── Handler principal ─────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Método no permitido' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const tableName = typeof body.table_name === 'string' ? body.table_name.trim() : '';
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';

    if (!ALLOWED_TABLES.has(tableName) || !identifier) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Parámetros inválidos' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      console.error('[track-document-access] Variables de Supabase no configuradas');
      return new Response(
        JSON.stringify({ ok: false, error: 'Configuración incompleta del servidor' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const ipAddress = extractClientIp(req);
    const userAgent = (req.headers.get('user-agent') ?? '').slice(0, 512);
    const deviceType = parseDeviceType(userAgent);
    const os = parseOperatingSystem(userAgent);
    const geo = await lookupIpGeolocation(ipAddress);

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await supabaseAdmin.rpc('record_document_access_log', {
      p_table_name: tableName,
      p_identifier: identifier,
      p_ip_address: ipAddress,
      p_country: geo.country,
      p_region: geo.region,
      p_city: geo.city,
      p_device_type: deviceType,
      p_os: os,
      p_user_agent: userAgent || null,
    });

    if (error) {
      console.error('[track-document-access] Error en RPC record_document_access_log:', error.message);
      return new Response(
        JSON.stringify({ ok: false, error: 'No se pudo registrar el acceso' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    const accessCount = typeof row?.access_count === 'number' ? row.access_count : null;

    // Solo devolver el contador numérico — nunca exponer logs ni IPs a usuarios externos
    return new Response(
      JSON.stringify({ ok: true, access_count: accessCount }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (err) {
    console.error('[track-document-access] Error interno:', err);
    return new Response(
      JSON.stringify({ ok: false, error: 'Error interno al registrar el acceso' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
