-- ==============================================================================
-- Migración: Historial detallado de accesos y visualizaciones de documentos
-- Tablas cubiertas: reportes, presupuestos, instructivos, reportes_trabajo
-- Fecha: 23/12/2026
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
--    - Visitantes externos (anon) NO pueden leer, insertar, editar ni eliminar registros.
--    - Solo usuarios internos autenticados pueden consultar el historial (SELECT).
--    - La escritura ocurre exclusivamente desde el servidor (service_role / Edge Function).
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

-- 5. Función RPC atómica para incrementar access_count Y registrar el acceso detallado
--    en una única transacción. Exclusiva para service_role (Edge Function).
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
  -- Lista blanca estricta de tablas permitidas
  IF p_table_name NOT IN ('reportes', 'presupuestos', 'reportes_trabajo', 'instructivos') THEN
    RAISE EXCEPTION 'Tabla no autorizada para registro de accesos: %', p_table_name;
  END IF;

  IF p_identifier IS NULL OR btrim(p_identifier) = '' THEN
    RETURN;
  END IF;

  v_is_uuid := p_identifier ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  -- Resolver documento y aumentar access_count de forma atómica (sin duplicar)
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

  -- Si el documento existe, insertar el registro individual del acceso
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
