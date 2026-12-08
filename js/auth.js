/**
 * Módulo de autenticación local institucional y control de sesión por inactividad
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * - Valida exclusivamente el dominio institucional (@une.edu.mx).
 * - Comparte sesión entre index.html y admin.html mediante localStorage.
 * - Expira automáticamente tras SESSION_TIMEOUT_MIN (por defecto 30 minutos) de inactividad.
 */
(function () {
  'use strict';

  var SESSION_STORAGE_KEY = 'une_taller_sesion_v1';
  var ACTIVITY_THROTTLE_MS = 15000;
  var CHECK_INTERVAL_MS = 15000;
  var activeMonitorCleanup = null;

  function getConfig() {
    var cfg = window.APP_CONFIG || {};
    return {
      timeoutMin: Number(cfg.SESSION_TIMEOUT_MIN) > 0 ? Number(cfg.SESSION_TIMEOUT_MIN) : 30,
      domain: typeof cfg.INSTITUTION_DOMAIN === 'string' && cfg.INSTITUTION_DOMAIN.trim()
        ? cfg.INSTITUTION_DOMAIN.trim().toLowerCase()
        : '@une.edu.mx'
    };
  }

  function getTimeoutMs() {
    return getConfig().timeoutMin * 60 * 1000;
  }

  function leerSesionCruda() {
    try {
      var raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.usuario || !parsed.lastActivity) {
        return null;
      }
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function sanitizarUsuario(usuario) {
    if (!usuario || typeof usuario !== 'object') {
      return null;
    }
    var copia = {};
    Object.keys(usuario).forEach(function (key) {
      if (key !== 'contrasena_hash' && key !== 'contrasena') {
        copia[key] = usuario[key];
      }
    });
    return copia;
  }

  /**
   * Valida que el correo tenga formato válido y pertenezca al dominio institucional (@une.edu.mx).
   * @param {string} correo
   * @returns {boolean}
   */
  function validarCorreoInstitucional(correo) {
    if (typeof correo !== 'string') {
      return false;
    }
    var limpio = correo.trim().toLowerCase();
    var dominio = getConfig().domain;
    if (!limpio || limpio.indexOf('@') <= 0) {
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio)) {
      return false;
    }
    return limpio.endsWith(dominio) && limpio.length > dominio.length;
  }

  /**
   * Limpia un valor de matrícula conservando solo dígitos (máximo 6).
   * @param {string|number} valor
   * @returns {string}
   */
  function normalizarMatricula(valor) {
    return String(valor === undefined || valor === null ? '' : valor)
      .replace(/\D/g, '')
      .slice(0, 6);
  }

  /**
   * Valida estrictamente que una matrícula tenga exactamente 6 dígitos numéricos.
   * @param {string} matricula
   * @returns {boolean}
   */
  function validarMatricula(matricula) {
    if (typeof matricula !== 'string') {
      return false;
    }
    return /^\d{6}$/.test(matricula.trim());
  }

  /**
   * Limpia espacios sobrantes al inicio/fin y colapsa múltiples espacios internos.
   * @param {string|number} valor
   * @returns {string}
   */
  function normalizarNombre(valor) {
    return String(valor === undefined || valor === null ? '' : valor)
      .trim()
      .replace(/\s+/g, ' ');
  }

  /**
   * Valida que el nombre completo tenga entre 5 y 100 caracteres, al menos 2 palabras
   * y solo permita letras (con acentos y ñ/Ñ), espacios, guiones y puntos.
   * @param {string} nombre
   * @returns {boolean}
   */
  function validarNombre(nombre) {
    if (typeof nombre !== 'string') {
      return false;
    }
    var limpio = normalizarNombre(nombre);
    if (limpio.length < 5 || limpio.length > 100) {
      return false;
    }
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ.\- ]+$/.test(limpio)) {
      return false;
    }
    var palabras = limpio.split(' ').filter(function (p) {
      return /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(p);
    });
    return palabras.length >= 2;
  }

  /**
   * Guarda la sesión en localStorage con marca de tiempo de última actividad.
   * @param {{ usuario: Object, roles: string[] }} datos
   * @returns {{ usuario: Object, roles: string[], lastActivity: number }}
   */
  function guardarSesion(datos) {
    var usuario = sanitizarUsuario(datos && datos.usuario);
    var roles = Array.isArray(datos && datos.roles)
      ? datos.roles.map(function (r) { return String(r).trim().toLowerCase(); }).filter(Boolean)
      : [];

    var sesion = {
      usuario: usuario,
      roles: roles,
      lastActivity: Date.now()
    };

    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sesion));
    } catch (error) {
      // Si localStorage falla por modo privado estricto, devolvemos el objeto igualmente.
    }

    return sesion;
  }

  /**
   * Elimina la sesión activa.
   */
  function cerrarSesion() {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (error) {
      // Ignorar si el navegador bloquea storage.
    }
  }

  /**
   * Obtiene la sesión vigente o null si no existe o expiró por inactividad.
   * @returns {{ usuario: Object, roles: string[], lastActivity: number } | null}
   */
  function getSesion() {
    var sesion = leerSesionCruda();
    if (!sesion) {
      return null;
    }
    var transcurrido = Date.now() - Number(sesion.lastActivity);
    if (isNaN(transcurrido) || transcurrido > getTimeoutMs()) {
      cerrarSesion();
      return null;
    }
    return {
      usuario: sesion.usuario,
      roles: Array.isArray(sesion.roles) ? sesion.roles : [],
      lastActivity: Number(sesion.lastActivity)
    };
  }

  /**
   * Actualiza lastActivity si hay una sesión activa y vigente.
   * @returns {boolean} true si se actualizó, false si no había sesión o expiró.
   */
  function actualizarActividad() {
    var sesion = getSesion();
    if (!sesion) {
      return false;
    }
    sesion.lastActivity = Date.now();
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sesion));
    } catch (error) {
      // Ignorar error de almacenamiento.
    }
    return true;
  }

  /**
   * Verifica si la sesión actual posee alguno de los roles permitidos.
   * @param {string | string[]} rolesPermitidos
   * @returns {boolean}
   */
  function tieneRol(rolesPermitidos) {
    var sesion = getSesion();
    if (!sesion || !Array.isArray(sesion.roles) || !sesion.roles.length) {
      return false;
    }
    var lista = Array.isArray(rolesPermitidos) ? rolesPermitidos : [rolesPermitidos];
    var normalizados = lista
      .filter(function (r) { return typeof r === 'string' && r.trim(); })
      .map(function (r) { return r.trim().toLowerCase(); });

    if (!normalizados.length) {
      return false;
    }

    return sesion.roles.some(function (rolUsuario) {
      return normalizados.indexOf(String(rolUsuario).toLowerCase()) !== -1;
    });
  }

  /**
   * Inicia el monitoreo de inactividad (actualización throttled de lastActivity
   * y comprobación periódica de expiración tras SESSION_TIMEOUT_MIN minutos).
   * @param {function} [onExpire] Callback invocado cuando una sesión activa expira.
   * @returns {function} Función para detener el monitor.
   */
  function iniciarMonitorInactividad(onExpire) {
    if (typeof activeMonitorCleanup === 'function') {
      activeMonitorCleanup();
      activeMonitorCleanup = null;
    }

    var ultimoRegistro = 0;
    var eventos = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];

    function verificarExpiracion() {
      var cruda = leerSesionCruda();
      if (!cruda) {
        return false;
      }
      var transcurrido = Date.now() - Number(cruda.lastActivity);
      if (isNaN(transcurrido) || transcurrido > getTimeoutMs()) {
        cerrarSesion();
        if (typeof onExpire === 'function') {
          onExpire({
            motivo: 'inactividad',
            minutos: getConfig().timeoutMin
          });
        }
        return true;
      }
      return false;
    }

    function manejarActividad() {
      var cruda = leerSesionCruda();
      if (!cruda) {
        return;
      }
      if (verificarExpiracion()) {
        return;
      }
      var ahora = Date.now();
      if (ahora - ultimoRegistro >= ACTIVITY_THROTTLE_MS) {
        ultimoRegistro = ahora;
        cruda.lastActivity = ahora;
        try {
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(cruda));
        } catch (error) {
          // Ignorar error de almacenamiento.
        }
      }
    }

    function manejarVisibilidad() {
      if (document.visibilityState === 'visible') {
        verificarExpiracion();
      }
    }

    eventos.forEach(function (ev) {
      window.addEventListener(ev, manejarActividad, { passive: true });
    });
    document.addEventListener('visibilitychange', manejarVisibilidad);

    var intervaloId = window.setInterval(verificarExpiracion, CHECK_INTERVAL_MS);

    function detener() {
      eventos.forEach(function (ev) {
        window.removeEventListener(ev, manejarActividad);
      });
      document.removeEventListener('visibilitychange', manejarVisibilidad);
      window.clearInterval(intervaloId);
      if (activeMonitorCleanup === detener) {
        activeMonitorCleanup = null;
      }
    }

    activeMonitorCleanup = detener;
    return detener;
  }

  /**
   * Protege una página verificando sesión vigente y roles permitidos.
   * @param {{ rolesPermitidos?: string | string[], onUnauthorized?: function }} [opciones]
   * @returns {boolean}
   */
  function protegerPagina(opciones) {
    var opts = opciones || {};
    var sesion = getSesion();

    if (!sesion) {
      if (typeof opts.onUnauthorized === 'function') {
        opts.onUnauthorized({ motivo: 'sin_sesion', sesion: null });
      }
      return false;
    }

    var rolesReq = opts.rolesPermitidos;
    var tieneRequisito = Array.isArray(rolesReq) ? rolesReq.length > 0 : Boolean(rolesReq);
    if (tieneRequisito && !tieneRol(rolesReq)) {
      if (typeof opts.onUnauthorized === 'function') {
        opts.onUnauthorized({ motivo: 'sin_permiso', sesion: sesion });
      }
      return false;
    }

    return true;
  }

  window.TallerAuth = {
    validarCorreoInstitucional: validarCorreoInstitucional,
    normalizarMatricula: normalizarMatricula,
    validarMatricula: validarMatricula,
    normalizarNombre: normalizarNombre,
    validarNombre: validarNombre,
    guardarSesion: guardarSesion,
    getSesion: getSesion,
    cerrarSesion: cerrarSesion,
    tieneRol: tieneRol,
    actualizarActividad: actualizarActividad,
    iniciarMonitorInactividad: iniciarMonitorInactividad,
    protegerPagina: protegerPagina
  };
}());
