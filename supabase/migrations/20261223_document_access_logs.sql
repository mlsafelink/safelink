-- ==============================================================================
-- Migración: Historial detallado de accesos y visualizaciones de documentos
-- Tablas cubiertas: reportes, presupuestos, instructivos, reportes_trabajo
-- Fecha: 23/12/2026
-- Actualización: Captura de IP, User-Agent, dispositivo y SO directamente
--                desde request.headers dentro de increment_document_access
--                (funciona de inmediato sin requerir una nueva Edge Function).
-- ==============================================================================

-- 1. Tabla compartida de registros de acceso para los 4 tipos de documentos
CREATE TABLE IF NOT EXISTS public.document_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT NOT NULL CHECK (table_name IN ('reportes', 'presupuestos', 'reportes_trabajo', 'instructivos')),
  document_id UUID NOT NULL,
  identifier TEXT,
  ip_address TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  device_type TEXT,
  os TEXT,
  user_agent TEXT,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Índices para consulta rápida ordenada por fecha descendente
CREATE INDEX IF NOT EXISTS idx_document_access_logs_lookup
  ON public.document_access_logs (table_name, document_id, accessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_access_logs_accessed_at
  ON public.document_access_logs (accessed_at DESC);

-- 3. Comentarios de tabla y columnas
COMMENT ON TABLE public.document_access_logs IS 'Registro detallado de visualizaciones de enlaces públicos de documentos SafeLink';
COMMENT ON COLUMN public.document_access_logs.table_name IS 'Tabla origen: reportes, presupuestos, reportes_trabajo o instructivos';
COMMENT ON COLUMN public.document_access_logs.document_id IS 'UUID interno del documento visualizado';
COMMENT ON COLUMN public.document_access_logs.identifier IS 'Slug o public_id utilizado en el enlace compartido';
COMMENT ON COLUMN public.document_access_logs.ip_address IS 'Dirección IP pública capturada del lado del servidor';
COMMENT ON COLUMN public.document_access_logs.country IS 'País estimado por geolocalización IP';
COMMENT ON COLUMN public.document_access_logs.region IS 'Región/provincia estimada por geolocalización IP';
COMMENT ON COLUMN public.document_access_logs.city IS 'Ciudad estimada por geolocalización IP';
COMMENT ON COLUMN public.document_access_logs.device_type IS 'Tipo de dispositivo detectado: Computadora, Celular, Tablet o Dispositivo desconocido';
COMMENT ON COLUMN public.document_access_logs.os IS 'Sistema operativo detectado desde User-Agent';
COMMENT ON COLUMN public.document_access_logs.accessed_at IS 'Fecha y hora exacta del acceso registrada por el servidor';

-- 4. Seguridad RLS estricta:
--    - Visitantes externos (anon) NO pueden leer, insertar, editar ni eliminar registros directamente.
--    - Solo usuarios internos autenticados pueden consultar el historial (SELECT).
--    - La escritura ocurre exclusivamente dentro de funciones SECURITY DEFINER.
ALTER TABLE public.document_access_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated select document_access_logs" ON public.document_access_logs;
DROP POLICY IF EXISTS "Service role manage document_access_logs" ON public.document_access_logs;

CREATE POLICY "Authenticated select document_access_logs"
  ON public.document_access_logs
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.document_access_logs FROM anon;
GRANT SELECT ON TABLE public.document_access_logs TO authenticated;
GRANT ALL ON TABLE public.document_access_logs TO service_role;

-- 5. Helpers internos para limpiar y clasificar IP y User-Agent en servidor
CREATE OR REPLACE FUNCTION public._clean_ip_candidate(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_ip TEXT;
BEGIN
  v_ip := btrim(COALESCE(p_raw, ''));
  IF v_ip = '' THEN RETURN NULL; END IF;
  -- Quitar puerto en IPv4 "1.2.3.4:12345"
  IF v_ip ~ '^\d{1,3}(\.\d{1,3}){3}:\d+$' THEN
    v_ip := split_part(v_ip, ':', 1);
  END IF;
  -- Quitar corchetes IPv6 "[2001:db8::1]"
  v_ip := regexp_replace(v_ip, '^\[|\]$', '', 'g');
  -- Quitar prefijo IPv4 mapeado en IPv6 "::ffff:"
  IF lower(v_ip) LIKE '::ffff:%' THEN
    v_ip := substr(v_ip, 8);
  END IF;
  RETURN NULLIF(v_ip, '');
END;
$$;

CREATE OR REPLACE FUNCTION public._is_private_or_invalid_ip(p_ip TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  v_clean := lower(btrim(COALESCE(p_ip, '')));
  IF v_clean = '' OR v_clean IN ('unknown', 'localhost', '::1') THEN RETURN TRUE; END IF;
  IF v_clean LIKE '127.%' OR v_clean LIKE '10.%' OR v_clean LIKE '192.168.%' OR v_clean LIKE '169.254.%' THEN RETURN TRUE; END IF;
  IF v_clean ~ '^172\.(1[6-9]|2[0-9]|3[0-1])\.' THEN RETURN TRUE; END IF;
  IF v_clean LIKE 'fc%' OR v_clean LIKE 'fd%' OR v_clean LIKE 'fe80:%' THEN RETURN TRUE; END IF;
  IF v_clean ~ '^(\d{1,3}\.){3}\d{1,3}$' THEN RETURN FALSE; END IF;
  IF position(':' IN v_clean) > 0 AND v_clean ~ '^[0-9a-f:]+$' THEN RETURN FALSE; END IF;
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public._extract_request_ip(p_headers JSONB)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_candidates TEXT[] := ARRAY[
    p_headers->>'cf-connecting-ip',
    p_headers->>'true-client-ip',
    p_headers->>'x-real-ip',
    p_headers->>'fly-client-ip',
    p_headers->>'x-client-ip'
  ];
  v_xff TEXT;
  v_part TEXT;
  v_clean TEXT;
  v_first_valid TEXT := NULL;
BEGIN
  v_xff := p_headers->>'x-forwarded-for';
  IF v_xff IS NOT NULL AND v_xff <> '' THEN
    v_candidates := v_candidates || string_to_array(v_xff, ',');
  END IF;

  FOREACH v_part IN ARRAY v_candidates LOOP
    v_clean := public._clean_ip_candidate(v_part);
    IF v_clean IS NOT NULL THEN
      IF v_first_valid IS NULL THEN
        v_first_valid := v_clean;
      END IF;
      IF NOT public._is_private_or_invalid_ip(v_clean) THEN
        RETURN v_clean;
      END IF;
    END IF;
  END LOOP;

  RETURN v_first_valid;
END;
$$;

CREATE OR REPLACE FUNCTION public._parse_device_type(p_ua TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_ua TEXT;
BEGIN
  v_ua := lower(btrim(COALESCE(p_ua, '')));
  IF v_ua = '' THEN RETURN 'Dispositivo desconocido'; END IF;

  IF v_ua ~ '(ipad|tablet|playbook|silk|kindle|sm-t|gt-p|nexus 7|nexus 9|nexus 10)'
     OR (v_ua LIKE '%android%' AND v_ua NOT LIKE '%mobile%') THEN
    RETURN 'Tablet';
  END IF;

  IF v_ua ~ '(iphone|ipod|android.*mobile|windows phone|blackberry|bb10|opera mini|opera mobi|iemobile|mobile)' THEN
    RETURN 'Celular';
  END IF;

  IF v_ua ~ '(windows nt|macintosh|mac os x|cros|x11|linux|ubuntu|fedora|debian|mozilla/5\.0)' THEN
    RETURN 'Computadora';
  END IF;

  RETURN 'Dispositivo desconocido';
END;
$$;

CREATE OR REPLACE FUNCTION public._parse_os(p_ua TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_ua TEXT;
BEGIN
  v_ua := lower(btrim(COALESCE(p_ua, '')));
  IF v_ua = '' THEN RETURN 'No identificado'; END IF;

  IF v_ua ~ '(iphone|ipad|ipod)' THEN RETURN 'iOS'; END IF;
  IF v_ua LIKE '%android%' THEN RETURN 'Android'; END IF;
  IF v_ua LIKE '%windows phone%' THEN RETURN 'Windows Phone'; END IF;
  IF v_ua LIKE '%windows nt 10.0%' THEN RETURN 'Windows'; END IF;
  IF v_ua LIKE '%windows nt 6.3%' THEN RETURN 'Windows 8.1'; END IF;
  IF v_ua LIKE '%windows nt 6.2%' THEN RETURN 'Windows 8'; END IF;
  IF v_ua LIKE '%windows nt 6.1%' THEN RETURN 'Windows 7'; END IF;
  IF v_ua LIKE '%windows%' THEN RETURN 'Windows'; END IF;
  IF v_ua LIKE '%cros%' THEN RETURN 'ChromeOS'; END IF;
  IF v_ua ~ '(macintosh|mac os x)' THEN RETURN 'macOS'; END IF;
  IF v_ua LIKE '%ubuntu%' THEN RETURN 'Linux (Ubuntu)'; END IF;
  IF v_ua LIKE '%fedora%' THEN RETURN 'Linux (Fedora)'; END IF;
  IF v_ua LIKE '%linux%' THEN RETURN 'Linux'; END IF;

  RETURN 'No identificado';
END;
$$;

-- 6. Reemplazar increment_document_access para que:
--    - Incremente access_count de forma atómica
--    - Registre IP real, User-Agent, dispositivo, SO y hora exacta del servidor
--    - Guarde la ubicación aproximada opcional (si fue obtenida por geolocalización IP)
--    - Sea 100% compatible con llamadas (p_table_name, p_identifier) sin parámetros extra
DROP FUNCTION IF EXISTS public.increment_document_access(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.increment_document_access(TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.increment_document_access(
  p_table_name TEXT,
  p_identifier TEXT,
  p_country TEXT DEFAULT NULL,
  p_region TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc_id UUID;
  v_new_count INTEGER;
  v_is_uuid BOOLEAN;
  v_headers JSONB := '{}'::jsonb;
  v_ip TEXT;
  v_ua TEXT;
  v_device TEXT;
  v_os TEXT;
BEGIN
  -- Lista blanca estricta para evitar accesos a tablas no autorizadas
  IF p_table_name NOT IN ('reportes', 'presupuestos', 'reportes_trabajo', 'instructivos') THEN
    RAISE EXCEPTION 'Tabla no autorizada para conteo de accesos';
  END IF;

  IF p_identifier IS NULL OR btrim(p_identifier) = '' THEN
    RETURN 0;
  END IF;

  -- Leer headers HTTP reales desde PostgREST (IP pública y User-Agent del servidor)
  BEGIN
    v_headers := COALESCE(NULLIF(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  EXCEPTION WHEN OTHERS THEN
    v_headers := '{}'::jsonb;
  END;

  v_ip := public._extract_request_ip(v_headers);
  v_ua := left(COALESCE(v_headers->>'user-agent', ''), 512);
  v_device := public._parse_device_type(v_ua);
  v_os := public._parse_os(v_ua);

  v_is_uuid := p_identifier ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  -- Incrementar contador de forma atómica (soporta public_slug, public_id e id)
  IF v_is_uuid THEN
    EXECUTE format('
      UPDATE %I
      SET access_count = COALESCE(access_count, 0) + 1
      WHERE (public_slug = $1 OR public_id = $1::uuid OR id = $1::uuid)
        AND deleted_at IS NULL
      RETURNING id, access_count
    ', p_table_name)
    INTO v_doc_id, v_new_count
    USING p_identifier;
  ELSE
    EXECUTE format('
      UPDATE %I
      SET access_count = COALESCE(access_count, 0) + 1
      WHERE public_slug = $1
        AND deleted_at IS NULL
      RETURNING id, access_count
    ', p_table_name)
    INTO v_doc_id, v_new_count
    USING p_identifier;
  END IF;

  -- Registrar visualización detallada en la misma transacción
  IF v_doc_id IS NOT NULL THEN
    INSERT INTO public.document_access_logs (
      table_name,
      document_id,
      identifier,
      ip_address,
      country,
      region,
      city,
      device_type,
      os,
      user_agent,
      accessed_at
    ) VALUES (
      p_table_name,
      v_doc_id,
      p_identifier,
      v_ip,
      NULLIF(btrim(COALESCE(p_country, '')), ''),
      NULLIF(btrim(COALESCE(p_region, '')), ''),
      NULLIF(btrim(COALESCE(p_city, '')), ''),
      v_device,
      v_os,
      NULLIF(v_ua, ''),
      NOW()
    );
  END IF;

  RETURN COALESCE(v_new_count, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_document_access(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

-- 7. Mantener también RPC exclusiva para service_role (por si en el futuro se despliega la Edge Function)
CREATE OR REPLACE FUNCTION public.record_document_access_log(
  p_table_name TEXT,
  p_identifier TEXT,
  p_ip_address TEXT DEFAULT NULL,
  p_country TEXT DEFAULT NULL,
  p_region TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_device_type TEXT DEFAULT NULL,
  p_os TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS TABLE (
  document_id UUID,
  access_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc_id UUID;
  v_new_count INTEGER;
  v_is_uuid BOOLEAN;
BEGIN
  IF p_table_name NOT IN ('reportes', 'presupuestos', 'reportes_trabajo', 'instructivos') THEN
    RAISE EXCEPTION 'Tabla no autorizada para registro de accesos: %', p_table_name;
  END IF;

  IF p_identifier IS NULL OR btrim(p_identifier) = '' THEN
    RETURN;
  END IF;

  v_is_uuid := p_identifier ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  IF v_is_uuid THEN
    EXECUTE format('
      UPDATE %I
      SET access_count = COALESCE(access_count, 0) + 1
      WHERE (public_slug = $1 OR public_id = $1::uuid OR id = $1::uuid)
        AND deleted_at IS NULL
      RETURNING id, access_count
    ', p_table_name)
    INTO v_doc_id, v_new_count
    USING p_identifier;
  ELSE
    EXECUTE format('
      UPDATE %I
      SET access_count = COALESCE(access_count, 0) + 1
      WHERE public_slug = $1
        AND deleted_at IS NULL
      RETURNING id, access_count
    ', p_table_name)
    INTO v_doc_id, v_new_count
    USING p_identifier;
  END IF;

  IF v_doc_id IS NOT NULL THEN
    INSERT INTO public.document_access_logs (
      table_name,
      document_id,
      identifier,
      ip_address,
      country,
      region,
      city,
      device_type,
      os,
      user_agent,
      accessed_at
    ) VALUES (
      p_table_name,
      v_doc_id,
      p_identifier,
      NULLIF(btrim(COALESCE(p_ip_address, '')), ''),
      NULLIF(btrim(COALESCE(p_country, '')), ''),
      NULLIF(btrim(COALESCE(p_region, '')), ''),
      NULLIF(btrim(COALESCE(p_city, '')), ''),
      NULLIF(btrim(COALESCE(p_device_type, '')), ''),
      NULLIF(btrim(COALESCE(p_os, '')), ''),
      NULLIF(left(COALESCE(p_user_agent, ''), 512), ''),
      NOW()
    );

    document_id := v_doc_id;
    access_count := v_new_count;
    RETURN NEXT;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.record_document_access_log(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_document_access_log(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
