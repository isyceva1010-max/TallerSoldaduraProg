/**
 * ============================================================================
 * SISTEMA DE RESERVACIÓN Y CONTROL DE ALMACÉN - TALLER DE SOLDADURA (UNE)
 * Automatización con Google Apps Script (Web App)
 * ============================================================================
 * Funciones principales:
 *   1. doPost(e): Recibe webhooks desde el frontend (js/api.js) con
 *      Content-Type: text/plain;charset=utf-8:
 *      - action === "nueva_solicitud": Envía correo #1 de recepción al alumno y
 *        correo #2 al administrador con botones de 1 clic [APROBAR] / [RECHAZAR].
 *      - action === "notificar_resolucion": Crea evento en Google Calendar (si fue
 *        autorizada) y envía correo #3 con la resolución al alumno.
 *   2. doGet(e): Procesa la aprobación o rechazo en 1 clic desde el correo del
 *      administrador con bloqueo de concurrencia (LockService), validación de
 *      empalmes y stock en Supabase, actualización de almacén, bitácora,
 *      creación de evento en Google Calendar y envío de correo #3 al alumno.
 *
 * IMPORTANTE:
 *   - NO utiliza Google OAuth para autenticar cuentas @une.edu.mx.
 *   - NO colocar credenciales reales en repositorios públicos.
 * ============================================================================
 */

// ============================================================================
// 1. CONFIGURACIÓN PRINCIPAL (Reemplazar placeholders antes de desplegar)
// ============================================================================
var ADMIN_EMAIL = 'admin.taller@une.edu.mx';
var SUPABASE_URL = 'https://TU-PROYECTO.supabase.co';
var SUPABASE_SERVICE_KEY = 'TU_SUPABASE_SERVICE_ROLE_KEY';
var APP_WEB_URL = 'https://tu-taller-une.netlify.app';
var TIMEZONE = 'America/Monterrey';

// Identidad visual institucional UNE
var TEMA_UNE = {
  guinda: '#8B1538',
  guindaOscuro: '#6E0F2B',
  azulMarino: '#1B2A59',
  fondo: '#F5F7FA',
  tarjeta: '#FFFFFF',
  texto: '#1F2937',
  textoSecundario: '#4B5563',
  borde: '#E5E7EB',
  verde: '#15803D',
  verdeFondo: '#DCFCE7',
  rojo: '#B91C1C',
  rojoFondo: '#FEE2E2',
  ambar: '#B45309',
  ambarFondo: '#FEF3C7'
};

// ============================================================================
// 2. ENDPOINT POST: WEBHOOKS DESDE EL FRONTEND (js/api.js)
// ============================================================================

/**
 * Maneja las peticiones POST enviadas desde js/api.js.
 * Compatible con Content-Type: text/plain;charset=utf-8 (sin preflight CORS).
 *
 * @param {GoogleAppsScript.Events.DoPost} e
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return respuestaJson({
        ok: false,
        mensaje: 'Solicitud vacía: no se recibió cuerpo JSON.'
      });
    }

    var payload = JSON.parse(e.postData.contents);
    var action = payload && payload.action ? String(payload.action).trim() : '';

    if (action === 'nueva_solicitud') {
      return manejarNuevaSolicitud(payload);
    }

    if (action === 'notificar_resolucion') {
      return manejarNotificarResolucion(payload);
    }

    return respuestaJson({
      ok: false,
      mensaje: 'Acción no reconocida: ' + action
    });
  } catch (error) {
    return respuestaJson({
      ok: false,
      mensaje: 'Error interno al procesar doPost: ' + error.message
    });
  }
}

/**
 * Procesa action === "nueva_solicitud":
 *   1) Envía correo HTML #1 al alumno confirmando recepción en espera de aprobación.
 *   2) Envía correo HTML #2 a ADMIN_EMAIL con resumen y botones [APROBAR] y [RECHAZAR].
 *
 * Payload esperado:
 * {
 *   action: "nueva_solicitud",
 *   folio: "TS-2026-0001",
 *   token_aprobacion: "...",
 *   alumno: { nombre, matricula, correo },
 *   fecha_uso: "YYYY-MM-DD",
 *   hora_entrada: "HH:MM",
 *   hora_salida: "HH:MM",
 *   materiales: [{ nombre, tipo, cantidad, unidad }]
 * }
 */
function manejarNuevaSolicitud(payload) {
  var folio = String(payload.folio || '').trim();
  var token = String(payload.token_aprobacion || '').trim();
  var alumno = payload.alumno || {};
  var correoAlumno = String(alumno.correo || '').trim();
  var nombreAlumno = String(alumno.nombre || 'Alumno UNE').trim();
  var matricula = alumno.matricula ? String(alumno.matricula).trim() : 'N/A';
  var fechaUso = String(payload.fecha_uso || '').trim();
  var horaEntrada = formatearHoraCorta(payload.hora_entrada);
  var horaSalida = formatearHoraCorta(payload.hora_salida);
  var materiales = Array.isArray(payload.materiales) ? payload.materiales : [];

  if (!folio || !token || !correoAlumno || !fechaUso || !horaEntrada || !horaSalida) {
    return respuestaJson({
      ok: false,
      mensaje: 'Faltan campos obligatorios en nueva_solicitud (folio, token_aprobacion, alumno.correo, fecha_uso, hora_entrada, hora_salida).'
    });
  }

  var webAppUrl = ScriptApp.getService().getUrl();
  var urlAprobar = construirUrlAccion(webAppUrl, 'aprobar', folio, token);
  var urlRechazar = construirUrlAccion(webAppUrl, 'rechazar', folio, token);

  // 1) Correo HTML #1 al alumno
  var asuntoAlumno = '[Taller de Soldadura UNE] Solicitud recibida — Folio ' + folio;
  var htmlAlumno = construirCorreoRecepcionAlumno({
    folio: folio,
    nombreAlumno: nombreAlumno,
    matricula: matricula,
    fechaUso: fechaUso,
    horaEntrada: horaEntrada,
    horaSalida: horaSalida,
    materiales: materiales
  });

  enviarCorreoHtml(
    correoAlumno,
    asuntoAlumno,
    htmlAlumno,
    'Hemos recibido tu solicitud de uso del Taller de Soldadura UNE con folio ' + folio + '. Estado actual: Pendiente de aprobación.'
  );

  // 2) Correo HTML #2 al administrador con botones de 1 clic
  var asuntoAdmin = '[Aprobación Requerida] Solicitud ' + folio + ' — ' + nombreAlumno;
  var htmlAdmin = construirCorreoSolicitudAdmin({
    folio: folio,
    nombreAlumno: nombreAlumno,
    matricula: matricula,
    correoAlumno: correoAlumno,
    fechaUso: fechaUso,
    horaEntrada: horaEntrada,
    horaSalida: horaSalida,
    materiales: materiales,
    urlAprobar: urlAprobar,
    urlRechazar: urlRechazar
  });

  enviarCorreoHtml(
    ADMIN_EMAIL,
    asuntoAdmin,
    htmlAdmin,
    'Nueva solicitud pendiente de revisión. Folio: ' + folio + ' | Alumno: ' + nombreAlumno + ' | Fecha: ' + fechaUso + ' (' + horaEntrada + ' - ' + horaSalida + ').'
  );

  // Registro opcional de notificaciones en Supabase si está configurado
  registrarNotificacionSegura(null, correoAlumno, 'recepcion_solicitud', 'enviado', 'Correo #1 enviado al alumno para folio ' + folio);
  registrarNotificacionSegura(null, ADMIN_EMAIL, 'solicitud_admin', 'enviado', 'Correo #2 enviado al administrador para folio ' + folio);

  return respuestaJson({
    ok: true,
    action: 'nueva_solicitud',
    folio: folio,
    mensaje: 'Correos de confirmación y solicitud de aprobación enviados correctamente.'
  });
}

/**
 * Procesa action === "notificar_resolucion" (cuando el admin aprueba/rechaza desde admin.html):
 *   1) Si nuevo_estado === "autorizada", crea evento en Google Calendar invitando al alumno.
 *   2) Envía correo HTML #3 al alumno con la resolución (aprobación o rechazo con comentario).
 *
 * Payload esperado:
 * {
 *   action: "notificar_resolucion",
 *   folio: "TS-2026-0001",
 *   nuevo_estado: "autorizada" | "rechazada",
 *   comentario: "...",
 *   alumno: { nombre, correo },
 *   fecha_uso: "YYYY-MM-DD",
 *   hora_entrada: "HH:MM",
 *   hora_salida: "HH:MM",
 *   materiales: [{ nombre, tipo, cantidad, unidad }]
 * }
 */
function manejarNotificarResolucion(payload) {
  var folio = String(payload.folio || '').trim();
  var nuevoEstado = String(payload.nuevo_estado || '').trim().toLowerCase();
  var comentario = payload.comentario ? String(payload.comentario).trim() : '';
  var alumno = payload.alumno || {};
  var correoAlumno = String(alumno.correo || '').trim();
  var nombreAlumno = String(alumno.nombre || 'Alumno UNE').trim();
  var fechaUso = String(payload.fecha_uso || '').trim();
  var horaEntrada = formatearHoraCorta(payload.hora_entrada);
  var horaSalida = formatearHoraCorta(payload.hora_salida);
  var materiales = Array.isArray(payload.materiales) ? payload.materiales : [];

  if (!folio || !correoAlumno || (nuevoEstado !== 'autorizada' && nuevoEstado !== 'rechazada')) {
    return respuestaJson({
      ok: false,
      mensaje: 'Datos inválidos en notificar_resolucion. Se requiere folio, alumno.correo y nuevo_estado ("autorizada" o "rechazada").'
    });
  }

  var eventoCreado = false;
  var detalleCalendario = '';

  if (nuevoEstado === 'autorizada') {
    var resultadoCal = crearEventoCalendario({
      folio: folio,
      nombreAlumno: nombreAlumno,
      correoAlumno: correoAlumno,
      fechaUso: fechaUso,
      horaEntrada: horaEntrada,
      horaSalida: horaSalida,
      materiales: materiales,
      comentario: comentario
    });
    eventoCreado = resultadoCal.ok;
    detalleCalendario = resultadoCal.detalle;
  }

  var esAutorizada = nuevoEstado === 'autorizada';
  var asunto = esAutorizada
    ? '[Taller de Soldadura UNE] Reservación AUTORIZADA — Folio ' + folio
    : '[Taller de Soldadura UNE] Solicitud RECHAZADA — Folio ' + folio;

  var htmlResolucion = construirCorreoResolucionAlumno({
    folio: folio,
    nombreAlumno: nombreAlumno,
    nuevoEstado: nuevoEstado,
    comentario: comentario,
    fechaUso: fechaUso,
    horaEntrada: horaEntrada,
    horaSalida: horaSalida,
    materiales: materiales,
    eventoCreado: eventoCreado
  });

  enviarCorreoHtml(
    correoAlumno,
    asunto,
    htmlResolucion,
    'Tu solicitud con folio ' + folio + ' ha sido ' + (esAutorizada ? 'AUTORIZADA' : 'RECHAZADA') + '.'
  );

  registrarNotificacionSegura(
    null,
    correoAlumno,
    esAutorizada ? 'resolucion_autorizada' : 'resolucion_rechazada',
    'enviado',
    'Correo #3 enviado al alumno para folio ' + folio + (detalleCalendario ? ' | ' + detalleCalendario : '')
  );

  return respuestaJson({
    ok: true,
    action: 'notificar_resolucion',
    folio: folio,
    nuevo_estado: nuevoEstado,
    evento_calendario_creado: eventoCreado,
    mensaje: 'Resolución notificada correctamente al alumno.'
  });
}

// ============================================================================
// 3. ENDPOINT GET: APROBACIÓN / RECHAZO EN 1 CLIC DESDE CORREO DEL ADMIN
// ============================================================================

/**
 * Procesa el enlace de 1 clic enviado al correo del administrador:
 *   ?action=aprobar&folio=TS-2026-0001&token=...
 *   ?action=rechazar&folio=TS-2026-0001&token=...
 *
 * Protegido con LockService para evitar aprobaciones simultáneas o doble descuento.
 *
 * @param {GoogleAppsScript.Events.DoGet} e
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function doGet(e) {
  var lock = LockService.getScriptLock();
  var lockAdquirido = false;

  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || '').trim().toLowerCase();
    var folio = String(params.folio || '').trim();
    var token = String(params.token || '').trim();

    if ((action !== 'aprobar' && action !== 'rechazar') || !folio || !token) {
      return renderizarPaginaHtml({
        titulo: 'Enlace inválido o incompleto',
        estadoVisual: 'error',
        subtitulo: 'No se recibieron los parámetros necesarios para procesar la solicitud.',
        mensaje: 'Verifica que el enlace desde el correo institucional esté completo e inténtalo de nuevo desde el panel administrativo.'
      });
    }

    if (!supabaseEstaConfigurado()) {
      return renderizarPaginaHtml({
        titulo: 'Configuración pendiente en Apps Script',
        estadoVisual: 'error',
        subtitulo: 'Faltan las constantes SUPABASE_URL o SUPABASE_SERVICE_KEY.',
        mensaje: 'Actualiza las constantes de conexión a Supabase en apps-script/Code.gs y vuelve a implementar la aplicación web.'
      });
    }

    lockAdquirido = lock.tryLock(15000);
    if (!lockAdquirido) {
      return renderizarPaginaHtml({
        titulo: 'Servidor ocupado',
        estadoVisual: 'aviso',
        subtitulo: 'Otra operación administrativa se está procesando en este momento.',
        mensaje: 'Por favor espera unos segundos y recarga esta página para completar la acción sobre el folio ' + folio + '.'
      });
    }

    // 1. Consultar la reservación en Supabase incluyendo alumno y materiales
    var reservacion = obtenerReservacionPorFolioYToken(folio, token);
    if (!reservacion) {
      return renderizarPaginaHtml({
        titulo: 'Token inválido o solicitud no encontrada',
        estadoVisual: 'error',
        subtitulo: 'Folio: ' + folio,
        mensaje: 'No existe una reservación que coincida con el folio y el token de aprobación proporcionados.'
      });
    }

    var alumno = reservacion.alumno || {};
    var materialesLista = normalizarMaterialesDesdeSupabase(reservacion.materiales);
    var horaEntrada = formatearHoraCorta(reservacion.hora_entrada);
    var horaSalida = formatearHoraCorta(reservacion.hora_salida);

    // 2. Verificar que la reservación siga en estado 'pendiente'
    if (reservacion.estado !== 'pendiente') {
      return renderizarPaginaHtml({
        titulo: 'Solicitud ya procesada anteriormente',
        estadoVisual: 'aviso',
        subtitulo: 'Folio: ' + reservacion.folio + ' — Estado actual: ' + String(reservacion.estado).toUpperCase(),
        mensaje: 'Esta solicitud ya había sido resuelta previamente y no se realizaron cambios adicionales.',
        detalles: {
          folio: reservacion.folio,
          alumno: alumno.nombre || 'Alumno UNE',
          fechaUso: reservacion.fecha_uso,
          horario: horaEntrada + ' - ' + horaSalida,
          comentario: reservacion.comentario_resolucion || ''
        }
      });
    }

    // 3. Flujo de APROBACIÓN
    if (action === 'aprobar') {
      return procesarAprobacionUnClic(reservacion, alumno, materialesLista, horaEntrada, horaSalida);
    }

    // 4. Flujo de RECHAZO
    return procesarRechazoUnClic(reservacion, alumno, materialesLista, horaEntrada, horaSalida);
  } catch (error) {
    return renderizarPaginaHtml({
      titulo: 'Error al procesar la solicitud',
      estadoVisual: 'error',
      subtitulo: 'Ocurrió una incidencia al comunicarse con el sistema.',
      mensaje: 'Detalle técnico: ' + error.message
    });
  } finally {
    if (lockAdquirido) {
      lock.releaseLock();
    }
  }
}

/**
 * Ejecuta las validaciones y acciones completas para aprobar una solicitud en 1 clic.
 */
function procesarAprobacionUnClic(reservacion, alumno, materialesLista, horaEntrada, horaSalida) {
  // 3.1 Verificar empalmes con otras reservaciones 'autorizada' en la misma fecha
  var conflicto = verificarConflictoHorario(
    reservacion.fecha_uso,
    reservacion.hora_entrada,
    reservacion.hora_salida,
    reservacion.id_reservacion
  );

  if (conflicto) {
    return renderizarPaginaHtml({
      titulo: 'Conflicto de horario detectado',
      estadoVisual: 'error',
      subtitulo: 'No es posible autorizar el folio ' + reservacion.folio,
      mensaje: 'Ya existe otra reservación AUTORIZADA (' + conflicto.folio + ') que se empalma el ' +
        reservacion.fecha_uso + ' de ' + formatearHoraCorta(conflicto.hora_entrada) + ' a ' +
        formatearHoraCorta(conflicto.hora_salida) + '. La solicitud permanece en estado pendiente.',
      detalles: {
        folio: reservacion.folio,
        alumno: alumno.nombre || 'Alumno UNE',
        fechaUso: reservacion.fecha_uso,
        horario: horaEntrada + ' - ' + horaSalida
      }
    });
  }

  // 3.2 Verificar existencias suficientes en almacén
  // 3.2 Verificar existencias suficientes en almacén (compatible con NUMERIC decimal)
  var faltantes = [];
  for (var i = 0; i < materialesLista.length; i++) {
    var mat = materialesLista[i];
    var existenciaActual = redondearDosDecimales(mat.existencia);
    var cantidadSolicitada = redondearDosDecimales(mat.cantidad);
    if (!mat.activo || isNaN(existenciaActual) || isNaN(cantidadSolicitada) || cantidadSolicitada <= 0 || existenciaActual < cantidadSolicitada) {
      faltantes.push(
        mat.nombre + ' (solicitado: ' + formatearCantidad(cantidadSolicitada) + ' ' + mat.unidad +
        ', disponible: ' + formatearCantidad(existenciaActual) + ' ' + mat.unidad +
        (mat.activo ? '' : ', inactivo') + ')'
      );
    }
  }

  if (faltantes.length > 0) {
    return renderizarPaginaHtml({
      titulo: 'Stock insuficiente en almacén',
      estadoVisual: 'error',
      subtitulo: 'No es posible autorizar el folio ' + reservacion.folio,
      mensaje: 'Los siguientes materiales no cuentan con existencia suficiente: ' + faltantes.join('; ') +
        '. Ajusta el inventario en el panel de almacén o rechaza la solicitud.',
      detalles: {
        folio: reservacion.folio,
        alumno: alumno.nombre || 'Alumno UNE',
        fechaUso: reservacion.fecha_uso,
        horario: horaEntrada + ' - ' + horaSalida
      }
    });
  }

  // 3.3 Actualizar estado a 'autorizada' en Supabase (con filtro estado=eq.pendiente)
  var comentarioResolucion = 'Autorizada por el administrador mediante aprobación en 1 clic desde correo electrónico.';
  var ahoraIso = new Date().toISOString();
  var actualizadas = supabaseRequest(
    'PATCH',
    '/rest/v1/reservaciones?id_reservacion=eq.' + encodeURIComponent(reservacion.id_reservacion) + '&estado=eq.pendiente',
    {
      estado: 'autorizada',
      comentario_resolucion: comentarioResolucion,
      actualizado_en: ahoraIso
    },
    { Prefer: 'return=representation' }
  );

  if (!Array.isArray(actualizadas) || actualizadas.length === 0) {
    return renderizarPaginaHtml({
      titulo: 'Solicitud modificada concurrentemente',
      estadoVisual: 'aviso',
      subtitulo: 'Folio: ' + reservacion.folio,
      mensaje: 'La solicitud cambió de estado justo antes de completar la autorización. Revisa el panel administrativo.'
    });
  }

  // 3.4 Descontar existencias en almacén (con redondeo a 2 decimales) y registrar en bitácora
  for (var j = 0; j < materialesLista.length; j++) {
    var item = materialesLista[j];
    var existenciaPrevia = redondearDosDecimales(item.existencia);
    var cantidadDescontar = redondearDosDecimales(item.cantidad);
    var nuevaExistencia = Math.max(0, redondearDosDecimales(existenciaPrevia - cantidadDescontar));
    supabaseRequest(
      'PATCH',
      '/rest/v1/almacen?id_item=eq.' + encodeURIComponent(item.id_item),
      {
        existencia: nuevaExistencia,
        actualizado_en: ahoraIso
      }
    );

    registrarBitacora({
      id_usuario: null,
      id_reservacion: reservacion.id_reservacion,
      id_item: item.id_item,
      accion: 'DESCUENTO_ALMACEN',
      detalle: 'Descuento automático por autorización del folio ' + reservacion.folio +
        ': -' + formatearCantidad(cantidadDescontar) + ' ' + item.unidad + ' de ' + item.nombre +
        ' (existencia restante: ' + formatearCantidad(nuevaExistencia) + ').'
    });
  }

  // 3.5 Registrar aprobación en bitacora_movimientos
  registrarBitacora({
    id_usuario: null,
    id_reservacion: reservacion.id_reservacion,
    id_item: null,
    accion: 'APROBAR_SOLICITUD',
    detalle: 'Reservación ' + reservacion.folio + ' autorizada en 1 clic desde correo electrónico para ' +
      (alumno.nombre || 'Alumno UNE') + ' (' + reservacion.fecha_uso + ' ' + horaEntrada + '-' + horaSalida + ').'
  });

  // 3.6 Crear evento en Google Calendar e invitar al alumno
  var resultadoCal = crearEventoCalendario({
    folio: reservacion.folio,
    nombreAlumno: alumno.nombre || 'Alumno UNE',
    correoAlumno: alumno.correo || '',
    fechaUso: reservacion.fecha_uso,
    horaEntrada: horaEntrada,
    horaSalida: horaSalida,
    materiales: materialesLista,
    comentario: comentarioResolucion
  });

  // 3.7 Enviar correo HTML #3 de confirmación al alumno y registrar notificación
  var correoEnviado = false;
  var detalleEnvio = '';
  if (alumno.correo) {
    try {
      var htmlConfirmacion = construirCorreoResolucionAlumno({
        folio: reservacion.folio,
        nombreAlumno: alumno.nombre || 'Alumno UNE',
        nuevoEstado: 'autorizada',
        comentario: comentarioResolucion,
        fechaUso: reservacion.fecha_uso,
        horaEntrada: horaEntrada,
        horaSalida: horaSalida,
        materiales: materialesLista,
        eventoCreado: resultadoCal.ok
      });

      enviarCorreoHtml(
        alumno.correo,
        '[Taller de Soldadura UNE] Reservación AUTORIZADA — Folio ' + reservacion.folio,
        htmlConfirmacion,
        'Tu reservación con folio ' + reservacion.folio + ' ha sido AUTORIZADA para el ' +
          reservacion.fecha_uso + ' de ' + horaEntrada + ' a ' + horaSalida + '.'
      );
      correoEnviado = true;
      detalleEnvio = 'Correo #3 enviado correctamente. ' + resultadoCal.detalle;
    } catch (errCorreo) {
      detalleEnvio = 'Error al enviar correo #3: ' + errCorreo.message;
    }

    registrarNotificacionSegura(
      reservacion.id_reservacion,
      alumno.correo,
      'resolucion_autorizada',
      correoEnviado ? 'enviado' : 'error',
      detalleEnvio
    );
  }

  return renderizarPaginaHtml({
    titulo: 'Reservación autorizada correctamente',
    estadoVisual: 'exito',
    subtitulo: 'Folio: ' + reservacion.folio,
    mensaje: 'Se actualizó el estado en Supabase, se descontaron las existencias del almacén, ' +
      (resultadoCal.ok ? 'se creó la invitación en Google Calendar ' : 'se registró la autorización ') +
      'y se notificó por correo institucional al alumno.',
    detalles: {
      folio: reservacion.folio,
      alumno: (alumno.nombre || 'Alumno UNE') + (alumno.matricula ? ' (Matrícula: ' + alumno.matricula + ')' : ''),
      fechaUso: reservacion.fecha_uso,
      horario: horaEntrada + ' - ' + horaSalida,
      materiales: materialesLista
    }
  });
}

/**
 * Ejecuta el rechazo de una solicitud en 1 clic desde el correo del administrador.
 */
function procesarRechazoUnClic(reservacion, alumno, materialesLista, horaEntrada, horaSalida) {
  var comentarioResolucion = 'Rechazada por el administrador mediante acción rápida desde correo electrónico.';
  var ahoraIso = new Date().toISOString();

  var actualizadas = supabaseRequest(
    'PATCH',
    '/rest/v1/reservaciones?id_reservacion=eq.' + encodeURIComponent(reservacion.id_reservacion) + '&estado=eq.pendiente',
    {
      estado: 'rechazada',
      comentario_resolucion: comentarioResolucion,
      actualizado_en: ahoraIso
    },
    { Prefer: 'return=representation' }
  );

  if (!Array.isArray(actualizadas) || actualizadas.length === 0) {
    return renderizarPaginaHtml({
      titulo: 'Solicitud modificada concurrentemente',
      estadoVisual: 'aviso',
      subtitulo: 'Folio: ' + reservacion.folio,
      mensaje: 'La solicitud cambió de estado antes de registrar el rechazo. Revisa el panel administrativo.'
    });
  }

  registrarBitacora({
    id_usuario: null,
    id_reservacion: reservacion.id_reservacion,
    id_item: null,
    accion: 'RECHAZAR_SOLICITUD',
    detalle: 'Reservación ' + reservacion.folio + ' rechazada en 1 clic desde correo electrónico.'
  });

  var correoEnviado = false;
  var detalleEnvio = '';
  if (alumno.correo) {
    try {
      var htmlRechazo = construirCorreoResolucionAlumno({
        folio: reservacion.folio,
        nombreAlumno: alumno.nombre || 'Alumno UNE',
        nuevoEstado: 'rechazada',
        comentario: comentarioResolucion,
        fechaUso: reservacion.fecha_uso,
        horaEntrada: horaEntrada,
        horaSalida: horaSalida,
        materiales: materialesLista,
        eventoCreado: false
      });

      enviarCorreoHtml(
        alumno.correo,
        '[Taller de Soldadura UNE] Solicitud RECHAZADA — Folio ' + reservacion.folio,
        htmlRechazo,
        'Tu solicitud con folio ' + reservacion.folio + ' fue rechazada. Motivo: ' + comentarioResolucion
      );
      correoEnviado = true;
      detalleEnvio = 'Correo #3 de rechazo enviado correctamente al alumno.';
    } catch (errCorreo) {
      detalleEnvio = 'Error al enviar correo #3 de rechazo: ' + errCorreo.message;
    }

    registrarNotificacionSegura(
      reservacion.id_reservacion,
      alumno.correo,
      'resolucion_rechazada',
      correoEnviado ? 'enviado' : 'error',
      detalleEnvio
    );
  }

  return renderizarPaginaHtml({
    titulo: 'Reservación rechazada',
    estadoVisual: 'rechazo',
    subtitulo: 'Folio: ' + reservacion.folio,
    mensaje: 'La solicitud se marcó como RECHAZADA en Supabase, el horario quedó libre sin descontar inventario y se notificó al alumno por correo institucional.',
    detalles: {
      folio: reservacion.folio,
      alumno: (alumno.nombre || 'Alumno UNE') + (alumno.matricula ? ' (Matrícula: ' + alumno.matricula + ')' : ''),
      fechaUso: reservacion.fecha_uso,
      horario: horaEntrada + ' - ' + horaSalida
    }
  });
}

// ============================================================================
// 4. INTEGRACIÓN CON SUPABASE REST API
// ============================================================================

/**
 * Verifica que las credenciales de Supabase hayan sido reemplazadas.
 */
function supabaseEstaConfigurado() {
  return Boolean(
    SUPABASE_URL &&
    SUPABASE_SERVICE_KEY &&
    SUPABASE_URL.indexOf('TU-PROYECTO') === -1 &&
    SUPABASE_SERVICE_KEY.indexOf('TU_SUPABASE') === -1
  );
}

/**
 * Cliente HTTP genérico para Supabase PostgREST.
 */
function supabaseRequest(method, path, body, extraHeaders) {
  var url = SUPABASE_URL.replace(/\/+$/, '') + path;
  var headers = {
    apikey: SUPABASE_SERVICE_KEY,
    Authorization: 'Bearer ' + SUPABASE_SERVICE_KEY,
    'Content-Type': 'application/json'
  };

  if (extraHeaders) {
    for (var key in extraHeaders) {
      if (Object.prototype.hasOwnProperty.call(extraHeaders, key)) {
        headers[key] = extraHeaders[key];
      }
    }
  }

  var options = {
    method: method,
    headers: headers,
    muteHttpExceptions: true
  };

  if (body !== undefined && body !== null) {
    options.payload = JSON.stringify(body);
  }

  var response = UrlFetchApp.fetch(url, options);
  var statusCode = response.getResponseCode();
  var text = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error('Supabase REST HTTP ' + statusCode + ': ' + text);
  }

  if (!text) {
    return null;
  }

  return JSON.parse(text);
}

/**
 * Consulta una reservación por folio y token_aprobacion junto con alumno y materiales.
 */
function obtenerReservacionPorFolioYToken(folio, token) {
  var select = [
    'id_reservacion',
    'folio',
    'id_alumno',
    'fecha_uso',
    'hora_entrada',
    'hora_salida',
    'estado',
    'token_aprobacion',
    'comentario_resolucion',
    'alumno:usuarios!reservaciones_id_alumno_fkey(id_usuario,nombre,correo,matricula)',
    'materiales:reservacion_materiales(id_detalle,id_item,cantidad,almacen(id_item,nombre,tipo,subcategoria,unidad,existencia,stock_maximo,observaciones,activo))'
  ].join(',');

  var path = '/rest/v1/reservaciones?folio=eq.' + encodeURIComponent(folio) +
    '&token_aprobacion=eq.' + encodeURIComponent(token) +
    '&select=' + encodeURIComponent(select);

  var rows = supabaseRequest('GET', path);
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }

  return rows[0];
}

/**
 * Verifica si existe otra reservación 'autorizada' en la misma fecha con horario empalmado.
 */
function verificarConflictoHorario(fechaUso, horaEntrada, horaSalida, excluirIdReservacion) {
  var path = '/rest/v1/reservaciones?fecha_uso=eq.' + encodeURIComponent(fechaUso) +
    '&estado=eq.autorizada' +
    '&id_reservacion=neq.' + encodeURIComponent(excluirIdReservacion) +
    '&select=id_reservacion,folio,hora_entrada,hora_salida';

  var autorizadas = supabaseRequest('GET', path) || [];
  var inicioNueva = horaAMinutos(horaEntrada);
  var finNueva = horaAMinutos(horaSalida);

  for (var i = 0; i < autorizadas.length; i++) {
    var existente = autorizadas[i];
    var inicioExistente = horaAMinutos(existente.hora_entrada);
    var finExistente = horaAMinutos(existente.hora_salida);
    if (inicioNueva < finExistente && finNueva > inicioExistente) {
      return existente;
    }
  }

  return null;
}

/**
 * Normaliza los registros anidados de reservacion_materiales + almacen.
 */
function normalizarMaterialesDesdeSupabase(materialesCrudos) {
  if (!Array.isArray(materialesCrudos)) {
    return [];
  }

  var lista = [];
  for (var i = 0; i < materialesCrudos.length; i++) {
    var m = materialesCrudos[i];
    var item = m.almacen || {};
    lista.push({
      id_item: m.id_item,
      nombre: item.nombre || ('Ítem #' + m.id_item),
      tipo: item.tipo || 'herramienta',
      subcategoria: item.subcategoria || null,
      unidad: item.unidad || 'pza',
      cantidad: redondearDosDecimales(m.cantidad),
      existencia: redondearDosDecimales(item.existencia),
      stock_maximo: item.stock_maximo !== null && item.stock_maximo !== undefined ? redondearDosDecimales(item.stock_maximo) : null,
      observaciones: item.observaciones || null,
      activo: item.activo !== false
    });
  }
  return lista;
}

/**
 * Inserta un registro en bitacora_movimientos.
 */
function registrarBitacora(entrada) {
  if (!supabaseEstaConfigurado()) {
    return;
  }
  supabaseRequest('POST', '/rest/v1/bitacora_movimientos', {
    id_usuario: entrada.id_usuario || null,
    id_reservacion: entrada.id_reservacion || null,
    id_item: entrada.id_item || null,
    accion: entrada.accion,
    detalle: entrada.detalle || null
  });
}

/**
 * Registra una notificación en Supabase sin interrumpir el flujo principal si falla.
 */
function registrarNotificacionSegura(idReservacion, destinatario, tipo, estadoEnvio, detalle) {
  if (!supabaseEstaConfigurado()) {
    return;
  }
  try {
    supabaseRequest('POST', '/rest/v1/notificaciones', {
      id_reservacion: idReservacion || null,
      destinatario: destinatario,
      tipo: tipo,
      estado_envio: estadoEnvio,
      detalle: detalle || null
    });
  } catch (error) {
    Logger.log('No se pudo registrar notificación en Supabase: ' + error.message);
  }
}

// ============================================================================
// 5. INTEGRACIÓN CON GOOGLE CALENDAR Y GMAIL / MAILAPP
// ============================================================================

/**
 * Crea un evento en el calendario predeterminado del administrador e invita al alumno.
 */
function crearEventoCalendario(datos) {
  try {
    var fechaInicio = construirFechaHora(datos.fechaUso, datos.horaEntrada);
    var fechaFin = construirFechaHora(datos.fechaUso, datos.horaSalida);

    var lineasMateriales = [];
    var materiales = Array.isArray(datos.materiales) ? datos.materiales : [];
    for (var i = 0; i < materiales.length; i++) {
      var m = materiales[i];
      lineasMateriales.push('- ' + m.nombre + ': ' + formatearCantidad(m.cantidad) + ' ' + (m.unidad || 'pza'));
    }

    var descripcion = [
      'Reservación autorizada del Taller de Soldadura — Universidad del Noreste (UNE)',
      'Folio: ' + datos.folio,
      'Alumno: ' + datos.nombreAlumno + ' (' + datos.correoAlumno + ')',
      'Horario: ' + datos.fechaUso + ' de ' + datos.horaEntrada + ' a ' + datos.horaSalida,
      '',
      'Herramientas, consumibles y EPP autorizados:',
      lineasMateriales.length > 0 ? lineasMateriales.join('\n') : '- Sin materiales adicionales solicitados.'
    ];

    if (datos.comentario) {
      descripcion.push('');
      descripcion.push('Observaciones del administrador: ' + datos.comentario);
    }

    var opciones = {
      description: descripcion.join('\n'),
      location: 'Taller de Soldadura — Universidad del Noreste (UNE)'
    };

    if (datos.correoAlumno) {
      opciones.guests = datos.correoAlumno;
      opciones.sendInvites = true;
    }

    var titulo = 'Taller de Soldadura UNE — ' + datos.folio + ' (' + datos.nombreAlumno + ')';
    var evento = CalendarApp.getDefaultCalendar().createEvent(titulo, fechaInicio, fechaFin, opciones);

    return {
      ok: true,
      eventId: evento.getId(),
      detalle: 'Evento creado en Google Calendar (' + evento.getId() + ').'
    };
  } catch (error) {
    Logger.log('Error al crear evento en Google Calendar: ' + error.message);
    return {
      ok: false,
      eventId: null,
      detalle: 'No se pudo crear el evento en Google Calendar: ' + error.message
    };
  }
}

/**
 * Envía un correo HTML utilizando MailApp.
 */
function enviarCorreoHtml(destinatario, asunto, htmlBody, textoPlano) {
  MailApp.sendEmail({
    to: destinatario,
    subject: asunto,
    body: textoPlano || 'Notificación del Sistema de Reservación del Taller de Soldadura (UNE).',
    htmlBody: htmlBody,
    name: 'Taller de Soldadura UNE'
  });
}

// ============================================================================
// 6. PLANTILLAS HTML DE CORREOS (IDENTIDAD VISUAL UNE)
// ============================================================================

/**
 * Envoltorio institucional UNE para correos HTML.
 */
function envolverCorreoUne(tituloBanner, subtituloBanner, cuerpoHtml) {
  return '<!DOCTYPE html>' +
    '<html lang="es">' +
    '<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>' +
    '<body style="margin:0;padding:0;background-color:' + TEMA_UNE.fondo + ';font-family:Arial,Helvetica,sans-serif;color:' + TEMA_UNE.texto + ';">' +
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:' + TEMA_UNE.fondo + ';padding:24px 12px;">' +
    '    <tr><td align="center">' +
    '      <table role="presentation" width="620" cellspacing="0" cellpadding="0" style="max-width:620px;width:100%;background-color:' + TEMA_UNE.tarjeta + ';border-radius:10px;overflow:hidden;border:1px solid ' + TEMA_UNE.borde + ';">' +
    '        <tr>' +
    '          <td style="background-color:' + TEMA_UNE.guinda + ';padding:22px 26px;color:#FFFFFF;">' +
    '            <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:0.9;">Universidad del Noreste (UNE) · Taller de Soldadura</div>' +
    '            <h1 style="margin:6px 0 4px 0;font-size:21px;line-height:1.3;color:#FFFFFF;">' + escaparHtml(tituloBanner) + '</h1>' +
    '            <div style="font-size:13px;color:#FDE7EE;">' + escaparHtml(subtituloBanner) + '</div>' +
    '          </td>' +
    '        </tr>' +
    '        <tr>' +
    '          <td style="padding:24px 26px;font-size:14px;line-height:1.6;color:' + TEMA_UNE.texto + ';">' +
    cuerpoHtml +
    '          </td>' +
    '        </tr>' +
    '        <tr>' +
    '          <td style="background-color:' + TEMA_UNE.azulMarino + ';padding:14px 26px;color:#E5E7EB;font-size:12px;text-align:center;">' +
    '            Sistema de Reservación y Control de Almacén · Taller de Soldadura UNE<br>' +
    '            Este mensaje fue generado automáticamente. Por favor no respondas a este correo.' +
    '          </td>' +
    '        </tr>' +
    '      </table>' +
    '    </td></tr>' +
    '  </table>' +
    '</body>' +
    '</html>';
}

/**
 * Construye tabla HTML de materiales para correos.
 */
function construirTablaMaterialesHtml(materiales) {
  if (!Array.isArray(materiales) || materiales.length === 0) {
    return '<p style="margin:8px 0;color:' + TEMA_UNE.textoSecundario + ';font-style:italic;">No se solicitaron herramientas ni consumibles adicionales.</p>';
  }

  var filas = '';
  for (var i = 0; i < materiales.length; i++) {
    var m = materiales[i];
    var tipoNormalizado = String(m.tipo || '').toLowerCase();
    var tipoEtiqueta = tipoNormalizado === 'consumible'
      ? 'Consumible'
      : (tipoNormalizado === 'epp' ? 'EPP' : 'Herramienta');
    filas += '<tr>' +
      '<td style="padding:8px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';">' + escaparHtml(m.nombre) + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';color:' + TEMA_UNE.textoSecundario + ';">' + escaparHtml(tipoEtiqueta) + '</td>' +
      '<td style="padding:8px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';text-align:right;font-weight:bold;">' + escaparHtml(formatearCantidad(m.cantidad)) + ' ' + escaparHtml(m.unidad || 'pza') + '</td>' +
      '</tr>';
  }

  return '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:8px;border:1px solid ' + TEMA_UNE.borde + ';border-radius:6px;">' +
    '<thead>' +
    '  <tr style="background-color:' + TEMA_UNE.fondo + ';color:' + TEMA_UNE.azulMarino + ';text-align:left;font-size:12px;text-transform:uppercase;">' +
    '    <th style="padding:9px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';">Material / Equipo</th>' +
    '    <th style="padding:9px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';">Tipo</th>' +
    '    <th style="padding:9px 10px;border-bottom:1px solid ' + TEMA_UNE.borde + ';text-align:right;">Cantidad</th>' +
    '  </tr>' +
    '</thead>' +
    '<tbody>' + filas + '</tbody>' +
    '</table>';
}

/**
 * Correo HTML #1: Confirmación de recepción al alumno (en espera de aprobación).
 */
function construirCorreoRecepcionAlumno(datos) {
  var cuerpo = '<p style="margin-top:0;">Hola <strong>' + escaparHtml(datos.nombreAlumno) + '</strong>,</p>' +
    '<p>Hemos recibido correctamente tu solicitud de reservación para el <strong>Taller de Soldadura UNE</strong>. Actualmente se encuentra <strong style="color:' + TEMA_UNE.ambar + ';">en espera de aprobación</strong> por parte del responsable del taller.</p>' +
    '<div style="background-color:' + TEMA_UNE.fondo + ';border-left:4px solid ' + TEMA_UNE.guinda + ';padding:14px 16px;border-radius:6px;margin:16px 0;">' +
    '  <div style="font-size:13px;color:' + TEMA_UNE.textoSecundario + ';">Folio de seguimiento</div>' +
    '  <div style="font-size:20px;font-weight:bold;color:' + TEMA_UNE.azulMarino + ';margin-bottom:8px;">' + escaparHtml(datos.folio) + '</div>' +
    '  <div><strong>Matrícula:</strong> ' + escaparHtml(datos.matricula) + '</div>' +
    '  <div><strong>Fecha solicitada:</strong> ' + escaparHtml(datos.fechaUso) + '</div>' +
    '  <div><strong>Horario:</strong> ' + escaparHtml(datos.horaEntrada) + ' a ' + escaparHtml(datos.horaSalida) + '</div>' +
    '</div>' +
    '<h3 style="margin:18px 0 6px 0;font-size:15px;color:' + TEMA_UNE.azulMarino + ';">Herramientas y consumibles solicitados</h3>' +
    construirTablaMaterialesHtml(datos.materiales) +
    '<p style="margin-top:18px;font-size:13px;color:' + TEMA_UNE.textoSecundario + ';">Recibirás un segundo correo institucional tan pronto como tu solicitud sea autorizada o rechazada. También puedes consultar su estado en el portal del taller.</p>';

  return envolverCorreoUne(
    'Solicitud recibida — En espera de aprobación',
    'Folio ' + datos.folio,
    cuerpo
  );
}

/**
 * Correo HTML #2: Solicitud enviada al administrador con botones de 1 clic.
 */
function construirCorreoSolicitudAdmin(datos) {
  var cuerpo = '<p style="margin-top:0;">Se ha registrado una nueva solicitud de acceso al <strong>Taller de Soldadura UNE</strong> que requiere tu revisión:</p>' +
    '<div style="background-color:' + TEMA_UNE.fondo + ';border-left:4px solid ' + TEMA_UNE.azulMarino + ';padding:14px 16px;border-radius:6px;margin:16px 0;">' +
    '  <div><strong>Folio:</strong> <span style="color:' + TEMA_UNE.guinda + ';font-weight:bold;">' + escaparHtml(datos.folio) + '</span></div>' +
    '  <div><strong>Alumno:</strong> ' + escaparHtml(datos.nombreAlumno) + '</div>' +
    '  <div><strong>Matrícula:</strong> ' + escaparHtml(datos.matricula) + '</div>' +
    '  <div><strong>Correo institucional:</strong> ' + escaparHtml(datos.correoAlumno) + '</div>' +
    '  <div><strong>Fecha solicitada:</strong> ' + escaparHtml(datos.fechaUso) + '</div>' +
    '  <div><strong>Horario:</strong> ' + escaparHtml(datos.horaEntrada) + ' a ' + escaparHtml(datos.horaSalida) + '</div>' +
    '</div>' +
    '<h3 style="margin:18px 0 6px 0;font-size:15px;color:' + TEMA_UNE.azulMarino + ';">Materiales solicitados</h3>' +
    construirTablaMaterialesHtml(datos.materiales) +
    '<div style="margin:24px 0 12px 0;text-align:center;">' +
    '  <p style="margin:0 0 14px 0;font-size:13px;color:' + TEMA_UNE.textoSecundario + ';">Resuelve esta solicitud con un solo clic:</p>' +
    '  <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto;">' +
    '    <tr>' +
    '      <td style="padding:0 8px;">' +
    '        <a href="' + escaparHtml(datos.urlAprobar) + '" style="display:inline-block;background-color:' + TEMA_UNE.verde + ';color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 22px;border-radius:6px;">✅ APROBAR</a>' +
    '      </td>' +
    '      <td style="padding:0 8px;">' +
    '        <a href="' + escaparHtml(datos.urlRechazar) + '" style="display:inline-block;background-color:' + TEMA_UNE.rojo + ';color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:14px;padding:12px 22px;border-radius:6px;">❌ RECHAZAR</a>' +
    '      </td>' +
    '    </tr>' +
    '  </table>' +
    '</div>' +
    '<p style="margin-top:16px;font-size:12px;color:' + TEMA_UNE.textoSecundario + ';text-align:center;">Al hacer clic en APROBAR se validará automáticamente que no existan empalmes ni falta de stock, se descontará el almacén y se enviará la invitación de Google Calendar al alumno.</p>';

  return envolverCorreoUne(
    'Nueva solicitud de reservación pendiente',
    'Folio ' + datos.folio + ' · Acción requerida',
    cuerpo
  );
}

/**
 * Correo HTML #3: Notificación de resolución (autorizada o rechazada) al alumno.
 */
function construirCorreoResolucionAlumno(datos) {
  var esAutorizada = datos.nuevoEstado === 'autorizada';
  var badgeBg = esAutorizada ? TEMA_UNE.verdeFondo : TEMA_UNE.rojoFondo;
  var badgeColor = esAutorizada ? TEMA_UNE.verde : TEMA_UNE.rojo;
  var estadoTexto = esAutorizada ? 'AUTORIZADA' : 'RECHAZADA';

  var bloqueEstado = '<div style="background-color:' + badgeBg + ';color:' + badgeColor + ';padding:12px 16px;border-radius:6px;font-weight:bold;margin:14px 0;text-align:center;font-size:15px;">' +
    (esAutorizada ? '✅ Tu reservación ha sido AUTORIZADA' : '❌ Tu solicitud ha sido RECHAZADA') +
    '</div>';

  var bloqueComentario = datos.comentario
    ? '<div style="background-color:' + TEMA_UNE.fondo + ';border-left:4px solid ' + TEMA_UNE.azulMarino + ';padding:12px 14px;border-radius:6px;margin:14px 0;">' +
      '<strong>Observaciones del responsable del taller:</strong><br>' + escaparHtml(datos.comentario) +
      '</div>'
    : '';

  var bloqueCalendario = esAutorizada
    ? '<p style="background-color:#EFF6FF;border:1px solid #BFDBFE;color:' + TEMA_UNE.azulMarino + ';padding:12px 14px;border-radius:6px;font-size:13px;">' +
      (datos.eventoCreado
        ? '📅 <strong>Invitación de Google Calendar enviada:</strong> Se ha agendado tu sesión y enviado una invitación a tu correo institucional. Recuerda presentarte puntualmente con tu equipo de protección personal (EPP).'
        : '📅 <strong>Recordatorio:</strong> Tu horario quedó confirmado en el sistema. Recuerda presentarte puntualmente con tu equipo de protección personal (EPP) e imprimir tu comprobante en el portal.') +
      '</p>'
    : '<p style="font-size:13px;color:' + TEMA_UNE.textoSecundario + ';">Puedes ingresar nuevamente al portal del Taller de Soldadura para seleccionar otro horario o ajustar los materiales solicitados.</p>';

  var cuerpo = '<p style="margin-top:0;">Hola <strong>' + escaparHtml(datos.nombreAlumno) + '</strong>,</p>' +
    '<p>Te informamos la resolución de tu solicitud de uso del Taller de Soldadura UNE:</p>' +
    bloqueEstado +
    '<div style="background-color:' + TEMA_UNE.fondo + ';padding:14px 16px;border-radius:6px;margin:14px 0;border:1px solid ' + TEMA_UNE.borde + ';">' +
    '  <div><strong>Folio:</strong> ' + escaparHtml(datos.folio) + '</div>' +
    '  <div><strong>Estado:</strong> ' + estadoTexto + '</div>' +
    '  <div><strong>Fecha:</strong> ' + escaparHtml(datos.fechaUso) + '</div>' +
    '  <div><strong>Horario:</strong> ' + escaparHtml(datos.horaEntrada) + ' a ' + escaparHtml(datos.horaSalida) + '</div>' +
    '</div>' +
    bloqueComentario +
    '<h3 style="margin:18px 0 6px 0;font-size:15px;color:' + TEMA_UNE.azulMarino + ';">Resumen de materiales</h3>' +
    construirTablaMaterialesHtml(datos.materiales) +
    bloqueCalendario;

  return envolverCorreoUne(
    esAutorizada ? 'Reservación autorizada' : 'Solicitud rechazada',
    'Folio ' + datos.folio,
    cuerpo
  );
}

// ============================================================================
// 7. PÁGINA HTML DE RESPUESTA PARA doGet (ESTILIZADA UNE)
// ============================================================================

/**
 * Genera una página HtmlOutput estilizada con la identidad UNE.
 */
function renderizarPaginaHtml(config) {
  var icono = 'ℹ️';
  var colorAcento = TEMA_UNE.azulMarino;
  var fondoBadge = TEMA_UNE.fondo;

  if (config.estadoVisual === 'exito') {
    icono = '✅';
    colorAcento = TEMA_UNE.verde;
    fondoBadge = TEMA_UNE.verdeFondo;
  } else if (config.estadoVisual === 'error' || config.estadoVisual === 'rechazo') {
    icono = '❌';
    colorAcento = TEMA_UNE.rojo;
    fondoBadge = TEMA_UNE.rojoFondo;
  } else if (config.estadoVisual === 'aviso') {
    icono = '⚠️';
    colorAcento = TEMA_UNE.ambar;
    fondoBadge = TEMA_UNE.ambarFondo;
  }

  var bloqueDetalles = '';
  if (config.detalles) {
    var d = config.detalles;
    bloqueDetalles += '<div class="detalles">' +
      (d.folio ? '<div><span>Folio:</span> <strong>' + escaparHtml(d.folio) + '</strong></div>' : '') +
      (d.alumno ? '<div><span>Alumno:</span> ' + escaparHtml(d.alumno) + '</div>' : '') +
      (d.fechaUso ? '<div><span>Fecha:</span> ' + escaparHtml(d.fechaUso) + '</div>' : '') +
      (d.horario ? '<div><span>Horario:</span> ' + escaparHtml(d.horario) + '</div>' : '') +
      (d.comentario ? '<div><span>Observaciones:</span> ' + escaparHtml(d.comentario) + '</div>' : '') +
      '</div>';

    if (Array.isArray(d.materiales) && d.materiales.length > 0) {
      bloqueDetalles += '<div class="materiales"><h3>Materiales descontados</h3>' +
        construirTablaMaterialesHtml(d.materiales) + '</div>';
    }
  }

  var botonPortal = (APP_WEB_URL && APP_WEB_URL.indexOf('tu-taller-une') === -1)
    ? '<a class="btn" href="' + escaparHtml(APP_WEB_URL) + '/admin.html" target="_top">Ir al Panel de Administración</a>'
    : '';

  var html = '<!DOCTYPE html>' +
    '<html lang="es">' +
    '<head>' +
    '  <meta charset="UTF-8">' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '  <title>' + escaparHtml(config.titulo) + ' — Taller de Soldadura UNE</title>' +
    '  <style>' +
    '    * { box-sizing: border-box; }' +
    '    body { margin: 0; padding: 24px 16px; background: ' + TEMA_UNE.fondo + '; font-family: "Segoe UI", Arial, sans-serif; color: ' + TEMA_UNE.texto + '; display: flex; justify-content: center; align-items: center; min-height: 100vh; }' +
    '    .card { width: 100%; max-width: 600px; background: ' + TEMA_UNE.tarjeta + '; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 30px rgba(27, 42, 89, 0.12); border: 1px solid ' + TEMA_UNE.borde + '; }' +
    '    .header { background: ' + TEMA_UNE.guinda + '; color: #FFFFFF; padding: 22px 26px; }' +
    '    .header small { text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.9; display: block; margin-bottom: 6px; font-size: 11px; }' +
    '    .header h1 { margin: 0; font-size: 20px; }' +
    '    .body { padding: 26px; }' +
    '    .status-pill { display: inline-flex; align-items: center; gap: 8px; background: ' + fondoBadge + '; color: ' + colorAcento + '; font-weight: 700; padding: 8px 14px; border-radius: 999px; font-size: 14px; margin-bottom: 14px; }' +
    '    h2 { margin: 0 0 8px 0; color: ' + TEMA_UNE.azulMarino + '; font-size: 22px; }' +
    '    .subtitle { margin: 0 0 14px 0; color: ' + TEMA_UNE.textoSecundario + '; font-weight: 600; font-size: 14px; }' +
    '    .message { margin: 0 0 18px 0; line-height: 1.6; font-size: 15px; }' +
    '    .detalles { background: ' + TEMA_UNE.fondo + '; border-left: 4px solid ' + TEMA_UNE.azulMarino + '; padding: 14px 16px; border-radius: 8px; margin-bottom: 18px; font-size: 14px; line-height: 1.7; }' +
    '    .detalles span { color: ' + TEMA_UNE.textoSecundario + '; font-weight: 600; }' +
    '    .materiales h3 { margin: 0 0 8px 0; font-size: 15px; color: ' + TEMA_UNE.azulMarino + '; }' +
    '    .actions { margin-top: 22px; display: flex; gap: 12px; flex-wrap: wrap; }' +
    '    .btn { display: inline-block; background: ' + TEMA_UNE.guinda + '; color: #FFFFFF; text-decoration: none; padding: 11px 18px; border-radius: 8px; font-weight: 600; font-size: 14px; }' +
    '    .btn:hover { background: ' + TEMA_UNE.guindaOscuro + '; }' +
    '    .footer { background: ' + TEMA_UNE.azulMarino + '; color: #E5E7EB; text-align: center; padding: 12px 20px; font-size: 12px; }' +
    '  </style>' +
    '</head>' +
    '<body>' +
    '  <main class="card">' +
    '    <header class="header">' +
    '      <small>Universidad del Noreste (UNE)</small>' +
    '      <h1>Taller de Soldadura · Control de Reservaciones</h1>' +
    '    </header>' +
    '    <section class="body">' +
    '      <div class="status-pill">' + icono + ' ' + escaparHtml(config.titulo) + '</div>' +
    '      <h2>' + escaparHtml(config.titulo) + '</h2>' +
    (config.subtitulo ? '<p class="subtitle">' + escaparHtml(config.subtitulo) + '</p>' : '') +
    '      <p class="message">' + escaparHtml(config.mensaje) + '</p>' +
    bloqueDetalles +
    '      <div class="actions">' + botonPortal + '</div>' +
    '    </section>' +
    '    <footer class="footer">Sistema de Reservación y Control de Almacén — UNE</footer>' +
    '  </main>' +
    '</body>' +
    '</html>';

  return HtmlService.createHtmlOutput(html)
    .setTitle(config.titulo + ' — Taller de Soldadura UNE')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ============================================================================
// 8. FUNCIONES AUXILIARES
// ============================================================================

/**
 * Devuelve una respuesta JSON estándar para doPost.
 */
function respuestaJson(objeto) {
  return ContentService
    .createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Construye URL de acción de 1 clic para aprobación/rechazo.
 */
function construirUrlAccion(baseUrl, action, folio, token) {
  var separador = baseUrl.indexOf('?') === -1 ? '?' : '&';
  return baseUrl + separador +
    'action=' + encodeURIComponent(action) +
    '&folio=' + encodeURIComponent(folio) +
    '&token=' + encodeURIComponent(token);
}

/**
 * Convierte 'HH:MM:SS' o 'HH:MM' a formato corto 'HH:MM'.
 */
function formatearHoraCorta(horaStr) {
  var texto = String(horaStr || '').trim();
  if (texto.length >= 5) {
    return texto.substring(0, 5);
  }
  return texto;
}

/**
 * Convierte una hora 'HH:MM' o 'HH:MM:SS' a minutos totales desde las 00:00.
 */
function horaAMinutos(horaStr) {
  var partes = formatearHoraCorta(horaStr).split(':');
  var horas = parseInt(partes[0], 10) || 0;
  var minutos = parseInt(partes[1], 10) || 0;
  return (horas * 60) + minutos;
}

/**
 * Construye un objeto Date respetando la zona horaria configurada (TIMEZONE).
 */
function construirFechaHora(fechaISO, horaStr) {
  var horaLimpia = formatearHoraCorta(horaStr);
  return Utilities.parseDate(fechaISO + ' ' + horaLimpia, TIMEZONE, 'yyyy-MM-dd HH:mm');
}

/**
 * Redondea un número o cadena NUMERIC de Supabase a máximo 2 decimales.
 */
function redondearDosDecimales(valor) {
  var num = Number(valor);
  if (!isFinite(num)) {
    return 0;
  }
  return Math.round(num * 100) / 100;
}

/**
 * Formatea una cantidad entera o decimal sin ruido de punto flotante (ej. 0.5, 2, 6).
 */
function formatearCantidad(valor) {
  var num = redondearDosDecimales(valor);
  return String(num);
}

/**
 * Escapa caracteres HTML especiales para prevenir inyección en correos y vistas.
 */
function escaparHtml(valor) {
  return String(valor === null || valor === undefined ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
