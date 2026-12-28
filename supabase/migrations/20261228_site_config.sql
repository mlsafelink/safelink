-- ==============================================================================
-- Migración: Configuración pública del Sitio Web (WhatsApp, Instagram, Reseñas)
-- Permite que el número configurado en Configuración → Sitio Web aplique a
-- TODOS los visitantes (móvil y PC), no solo en localStorage del administrador.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.site_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  whatsapp TEXT NOT NULL DEFAULT '',
  whatsapp_mensaje TEXT NOT NULL DEFAULT 'Hola! Quiero hacer una consulta.',
  instagram TEXT NOT NULL DEFAULT 'instagram.com/ml.safelink',
  google_reviews TEXT NOT NULL DEFAULT 'https://www.google.com/search?q=SafeLink+reseñas',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Registro inicial único
INSERT INTO public.site_config (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- RLS
ALTER TABLE public.site_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public Select SiteConfig" ON public.site_config;
DROP POLICY IF EXISTS "Auth Manage SiteConfig" ON public.site_config;

-- Visitantes de la landing pública pueden leer la configuración de contacto
CREATE POLICY "Public Select SiteConfig"
  ON public.site_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Solo usuarios autenticados pueden modificar la configuración del sitio
CREATE POLICY "Auth Manage SiteConfig"
  ON public.site_config
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT ON TABLE public.site_config TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.site_config TO authenticated;
