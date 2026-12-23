// SafeLink — Edge Function: send-email
// Envía correos a través de Resend.
// Maneja:
// 1. Consultas desde el formulario de la landing page (consultas_web)
// 2. Alertas de seguridad SLS (si están debidamente formateadas)
// 3. Solicitudes URGENTES de modificación de reportes técnicos (reporte_modificacion_solicitada)
// NUNCA envía correos vacíos o ante eventos de login ordinarios.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { Resend } from 'npm:resend';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return null;
}

serve(async (req: Request) => {
  // Manejo de preflight CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    if (!resendApiKey) {
      console.warn('[send-email] RESEND_API_KEY no está configurada en los secrets');
      return new Response(JSON.stringify({ error: 'Servicio de email no configurado' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const resend = new Resend(resendApiKey);
    const body = await req.json().catch(() => ({}));

    // ── Caso 1: Alerta legítima de seguridad SafeLink Security (SLS) ──
    if (body._sls_alert === true && body.html) {
      const to = body.to || 'ml.safelink@gmail.com';
      const subject = body.subject || '🔐 SafeLink Security — Alerta de seguridad';

      const result = await resend.emails.send({
        from: 'SafeLink Security <onboarding@resend.dev>',
        to: [to],
        subject,
        html: body.html,
      });

      return new Response(JSON.stringify({ ok: true, result }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ── Caso 2: Solicitud URGENTE de modificación de reporte ──────────
    if (body.tipo === 'reporte_modificacion_solicitada') {
      const descripcion = typeof body.descripcion === 'string' ? body.descripcion.trim() : '';
      if (!descripcion) {
        console.warn('[send-email] Solicitud de modificación ignorada: descripción vacía.', body);
        return new Response(
          JSON.stringify({ ok: false, error: 'Datos insuficientes: falta la descripción de la solicitud' }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }

      const recipient = 'ml.safelink@gmail.com';
      const clienteNombre = escapeHtml(body.cliente_nombre || 'Cliente');
      const consorcioNombre = body.consorcio_nombre ? escapeHtml(body.consorcio_nombre) : '';
      const reporteTitulo = escapeHtml(body.reporte_titulo || 'Reporte técnico');
      const reporteCodigo = body.reporte_codigo ? escapeHtml(body.reporte_codigo) : '';
      const reporteVersion = body.version ? escapeHtml(`v${body.version}`) : '';
      const reporteUrl = sanitizeHttpUrl(body.reporte_url);
      const editorUrl = sanitizeHttpUrl(body.editor_url);
      const notificacionesUrl = sanitizeHttpUrl(body.notificaciones_url);
      const descripcionSafe = escapeHtml(descripcion);
      const fechaHora = new Date().toLocaleString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        dateStyle: 'short',
        timeStyle: 'short',
      });

      const subjectLabel = typeof body.reporte_titulo === 'string' && body.reporte_titulo.trim()
        ? body.reporte_titulo.trim()
        : (typeof body.reporte_codigo === 'string' && body.reporte_codigo.trim()
          ? body.reporte_codigo.trim()
          : 'Reporte técnico');
      const subject = `🚨 [URGENTE] Solicitud de modificación de reporte — ${subjectLabel}`;

      const htmlBody = `
        <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 2px solid #dc2626; border-radius: 10px; overflow: hidden; background-color: #ffffff; color: #1e293b;">
          <div style="background-color: #dc2626; color: #ffffff; padding: 18px 22px;">
            <div style="font-size: 12px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; opacity: 0.95;">
              ALERTA URGENTE · COMUNICACIÓN DE CLIENTE
            </div>
            <h2 style="margin: 6px 0 0 0; font-size: 20px; color: #ffffff;">
              🚨 Solicitud de modificación de reporte
            </h2>
          </div>

          <div style="padding: 22px;">
            <p style="font-size: 15px; color: #334155; margin-top: 0;">
              Un cliente envió una <strong>solicitud de modificación</strong> sobre un documento técnico en SafeLink. Requiere atención prioritaria.
            </p>

            <table style="width: 100%; border-collapse: collapse; margin: 18px 0; font-size: 14px;">
              <tr style="background-color: #f8fafc;">
                <td style="padding: 10px; font-weight: bold; color: #64748b; width: 35%; border-bottom: 1px solid #e2e8f0;">Solicitante / Cliente:</td>
                <td style="padding: 10px; font-weight: bold; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${clienteNombre}</td>
              </tr>
              ${consorcioNombre ? `
              <tr>
                <td style="padding: 10px; font-weight: bold; color: #64748b; border-bottom: 1px solid #e2e8f0;">Consorcio:</td>
                <td style="padding: 10px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${consorcioNombre}</td>
              </tr>
              ` : ''}
              <tr style="background-color: #f8fafc;">
                <td style="padding: 10px; font-weight: bold; color: #64748b; border-bottom: 1px solid #e2e8f0;">Documento:</td>
                <td style="padding: 10px; font-weight: bold; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${reporteTitulo}</td>
              </tr>
              ${reporteCodigo ? `
              <tr>
                <td style="padding: 10px; font-weight: bold; color: #64748b; border-bottom: 1px solid #e2e8f0;">Código:</td>
                <td style="padding: 10px; color: #2563eb; font-weight: bold; border-bottom: 1px solid #e2e8f0;">${reporteCodigo}</td>
              </tr>
              ` : ''}
              ${reporteVersion ? `
              <tr style="background-color: #f8fafc;">
                <td style="padding: 10px; font-weight: bold; color: #64748b; border-bottom: 1px solid #e2e8f0;">Versión:</td>
                <td style="padding: 10px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${reporteVersion}</td>
              </tr>
              ` : ''}
              <tr>
                <td style="padding: 10px; font-weight: bold; color: #64748b;">Fecha y hora:</td>
                <td style="padding: 10px; color: #0f172a;">${escapeHtml(fechaHora)} hs.</td>
              </tr>
            </table>

            <div style="margin: 20px 0; padding: 14px 16px; background-color: #fef2f2; border-left: 4px solid #dc2626; border-radius: 6px;">
              <div style="font-size: 12px; font-weight: bold; color: #991b1b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px;">
                Mensaje del cliente
              </div>
              <div style="font-size: 14px; color: #0f172a; white-space: pre-wrap; line-height: 1.5;">${descripcionSafe}</div>
            </div>

            ${(reporteUrl || editorUrl || notificacionesUrl) ? `
            <div style="margin-top: 22px; padding-top: 16px; border-top: 1px solid #e2e8f0;">
              ${editorUrl ? `<a href="${escapeHtml(editorUrl)}" style="display: inline-block; padding: 10px 18px; background-color: #dc2626; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; margin: 0 8px 8px 0;">Editar reporte</a>` : ''}
              ${reporteUrl ? `<a href="${escapeHtml(reporteUrl)}" style="display: inline-block; padding: 10px 18px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; margin: 0 8px 8px 0;">Ver reporte público</a>` : ''}
              ${notificacionesUrl ? `<a href="${escapeHtml(notificacionesUrl)}" style="display: inline-block; padding: 10px 18px; background-color: #334155; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 14px; margin: 0 0 8px 0;">Abrir notificaciones</a>` : ''}
            </div>
            ` : ''}

            <p style="font-size: 12px; color: #94a3b8; margin-top: 24px; margin-bottom: 0; text-align: center;">
              Mensaje enviado con carácter URGENTE desde la plataforma SafeLink.
            </p>
          </div>
        </div>
      `;

      const result = await resend.emails.send({
        from: 'SafeLink Documentos <onboarding@resend.dev>',
        to: [recipient],
        subject,
        html: htmlBody,
        headers: {
          'X-Priority': '1',
          'Importance': 'high',
        },
      });

      if ((result as any)?.error) {
        console.error('[send-email] Resend devolvió error al enviar solicitud urgente:', (result as any).error);
        return new Response(JSON.stringify({ ok: false, error: (result as any).error }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ ok: true, result }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ── Caso 3: Consulta web del formulario de la landing page ────────
    const { nombre, whatsapp, servicio, descripcion, monto_cotizado } = body;

    // VALIDACIÓN ESTRICTA:
    // Si no contiene nombre, whatsapp ni descripción, NO es una consulta válida.
    // Evita falsos envíos producidos por logins, webhooks accidentales o payloads vacíos.
    if (!nombre && !whatsapp && !descripcion) {
      console.warn('[send-email] Solicitud ignorada: no contiene datos de consulta válidos.', body);
      return new Response(JSON.stringify({ ok: false, error: 'Petición ignorada: datos insuficientes para consulta web' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const servicioLabels: Record<string, string> = {
      camaras: 'Cámaras de seguridad',
      iluminacion: 'Iluminación LED',
      redes: 'Redes e infraestructura',
      otro: 'Otro servicio',
    };

    const servicioNombre = servicioLabels[servicio] || servicio || 'Consulta general';
    const recipient = 'ml.safelink@gmail.com';

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff; color: #1e293b;">
        <h2 style="color: #2563eb; margin-top: 0;">📩 Nueva consulta desde el sitio web</h2>
        <p style="font-size: 15px; color: #475569;">Un usuario completó el formulario de contacto en SafeLink.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
          <tr style="background-color: #f8fafc;">
            <td style="padding: 10px; font-weight: bold; color: #64748b; width: 35%;">Nombre:</td>
            <td style="padding: 10px; font-weight: bold; color: #0f172a;">${nombre || 'No especificado'}</td>
          </tr>
          <tr>
            <td style="padding: 10px; font-weight: bold; color: #64748b;">WhatsApp:</td>
            <td style="padding: 10px; color: #0f172a;">${whatsapp || 'No especificado'}</td>
          </tr>
          <tr style="background-color: #f8fafc;">
            <td style="padding: 10px; font-weight: bold; color: #64748b;">Servicio:</td>
            <td style="padding: 10px; color: #2563eb; font-weight: bold;">${servicioNombre}</td>
          </tr>
          ${monto_cotizado ? `
          <tr>
            <td style="padding: 10px; font-weight: bold; color: #64748b;">Monto aprox:</td>
            <td style="padding: 10px; color: #0f172a;">$${monto_cotizado}</td>
          </tr>
          ` : ''}
          <tr style="background-color: #f8fafc;">
            <td style="padding: 10px; font-weight: bold; color: #64748b;">Descripción:</td>
            <td style="padding: 10px; color: #0f172a; white-space: pre-wrap;">${descripcion || 'Sin descripción'}</td>
          </tr>
        </table>
        <p style="font-size: 12px; color: #94a3b8; margin-top: 30px; text-align: center;">
          Este mensaje fue generado automáticamente por la plataforma SafeLink.
        </p>
      </div>
    `;

    const result = await resend.emails.send({
      from: 'SafeLink Web <onboarding@resend.dev>',
      to: [recipient],
      subject: `📩 Nueva consulta web: ${nombre || 'Interesado'} (${servicioNombre})`,
      html: htmlBody,
    });

    return new Response(JSON.stringify({ ok: true, result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[send-email] Error enviando email:', err);
    return new Response(JSON.stringify({ error: 'Error interno al enviar el email' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

