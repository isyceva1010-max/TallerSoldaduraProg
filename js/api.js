/**
 * Capa de acceso a datos (API) del Sistema de Reservación y Control de Almacén
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * Opera en modo dual:
 * - DEMO_MODE === true  : persistencia local en localStorage compartida entre index.html y admin.html,
 *                         con migración automática al cambiar `SEED_VERSION`.
 * - DEMO_MODE === false : Supabase (@supabase/supabase-js v2) + webhook Google Apps Script.
 */
(function () {
  'use strict';

  var DB_STORAGE_KEY = 'une_taller_db_v1';
  var LOCKS_STORAGE_KEY = 'une_taller_bloqueos_v1';
  var LOCK_TOKEN_SESSION_KEY = 'une_taller_lock_token_v1';
  var LOCK_TTL_MS = 5 * 60 * 1000;
  var VALID_ITEM_TYPES = ['herramienta', 'consumible', 'epp'];
  var supabaseClientCache = null;
  var softLocksTableMissing = false;
  var softLocksWarningLogged = false;
  var fallbackSessionLockToken = '';

  /* ==========================================================================
   * Utilidades generales (config, fechas, horas, decimales, SHA-256, tokens)
   * ========================================================================== */

  function getConfig() {
    var cfg = window.APP_CONFIG || {};
    return {
      DEMO_MODE: cfg.DEMO_MODE !== false,
      SUPABASE_URL: String(cfg.SUPABASE_URL || '').trim(),
      SUPABASE_ANON_KEY: String(cfg.SUPABASE_ANON_KEY || '').trim(),
      APPS_SCRIPT_URL: String(cfg.APPS_SCRIPT_URL || '').trim(),
      SESSION_TIMEOUT_MIN: Number(cfg.SESSION_TIMEOUT_MIN) > 0 ? Number(cfg.SESSION_TIMEOUT_MIN) : 30,
      INSTITUTION_DOMAIN: String(cfg.INSTITUTION_DOMAIN || '@une.edu.mx').trim().toLowerCase()
    };
  }

  function isDemoMode() {
    if (window.TallerDataUtils && typeof window.TallerDataUtils.isDemoMode === 'function') {
      return window.TallerDataUtils.isDemoMode();
    }
    return getConfig().DEMO_MODE === true;
  }

  function getExpectedSeedVersion() {
    if (window.TallerDataUtils && window.TallerDataUtils.SEED_VERSION) {
      return String(window.TallerDataUtils.SEED_VERSION);
    }
    if (window.DEMO_SEED && window.DEMO_SEED.seed_version) {
      return String(window.DEMO_SEED.seed_version);
    }
    return 'piar-2026-12-r3';
  }

  /**
   * Normaliza un valor numérico (incluyendo datos legacy como 0.5) a entero no negativo.
   * Valores > 0 y < 1 (como 0.5 en aerosoles previos) se normalizan a 1.
   * @param {number|string} valor
   * @returns {number}
   */
  function toStorageInt(valor) {
    if (valor === undefined || valor === null || valor === '') {
      return NaN;
    }
    var n = Number(valor);
    if (!isFinite(n) || isNaN(n)) {
      return NaN;
    }
    if (n <= 0) {
      return 0;
    }
    if (n < 1) {
      return 1;
    }
    return Math.floor(n);
  }

  /**
   * Valida estrictamente que un valor numérico sea un entero >= 0.
   * @param {number|string} valor
   * @returns {number} Entero válido o NaN si es negativo o decimal.
   */
  function parseStrictNonNegInt(valor) {
    if (valor === undefined || valor === null || valor === '') {
      return NaN;
    }
    var n = Number(valor);
    if (!isFinite(n) || isNaN(n) || n < 0 || !Number.isInteger(n)) {
      return NaN;
    }
    return n;
  }

  function formatQty(valor) {
    var n = toStorageInt(valor);
    if (isNaN(n)) {
      return '0';
    }
    return String(n);
  }

  function normalizarTextoOpcional(valor, maxLen) {
    if (valor === undefined || valor === null) {
      return null;
    }
    var limpio = String(valor).trim();
    if (!limpio) {
      return null;
    }
    if (maxLen && limpio.length > maxLen) {
      return limpio.slice(0, maxLen);
    }
    return limpio;
  }

  function getDescripcionItem(idItem, descripcionActual) {
    var actual = normalizarTextoOpcional(descripcionActual, 300);
    if (window.TallerDataUtils && typeof window.TallerDataUtils.getDescripcionItem === 'function') {
      return window.TallerDataUtils.getDescripcionItem(idItem, actual || '');
    }
    return actual || '';
  }

  function normalizarStockMaximo(valor) {
    if (valor === undefined || valor === null || valor === '') {
      return null;
    }
    var n = toStorageInt(valor);
    return isNaN(n) ? NaN : n;
  }

  function normalizarItemAlmacen(item) {
    var stockMax = normalizarStockMaximo(item && item.stock_maximo);
    var existencia = toStorageInt(item && item.existencia);
    return {
      id_item: Number(item.id_item),
      nombre: item.nombre,
      tipo: item.tipo,
      subcategoria: normalizarTextoOpcional(item.subcategoria, 80),
      unidad: item.unidad,
      existencia: isNaN(existencia) ? 0 : existencia,
      stock_maximo: isNaN(stockMax) ? null : stockMax,
      descripcion: getDescripcionItem(item && item.id_item, item && item.descripcion),
      observaciones: normalizarTextoOpcional(item.observaciones, 300),
      activo: Boolean(item.activo),
      actualizado_en: item.actualizado_en || null
    };
  }

  function getLocalDate(fecha) {
    if (window.TallerDataUtils && typeof window.TallerDataUtils.getLocalDate === 'function') {
      return window.TallerDataUtils.getLocalDate(fecha);
    }
    var d = fecha instanceof Date ? fecha : new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function getDiaSemanaISO(fechaISO) {
    if (window.TallerDataUtils && typeof window.TallerDataUtils.getDiaSemanaISO === 'function') {
      return window.TallerDataUtils.getDiaSemanaISO(fechaISO);
    }
    if (typeof fechaISO !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) {
      return 0;
    }
    var p = fechaISO.split('-');
    var day = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay();
    return day === 0 ? 7 : day;
  }

  function normalizeTime(hora) {
    if (typeof hora !== 'string') {
      return '';
    }
    var match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hora.trim());
    if (!match) {
      return '';
    }
    var hh = Number(match[1]);
    var mm = Number(match[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      return '';
    }
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function horariosSeEmpalman(inicioA, finA, inicioB, finB) {
    var a1 = normalizeTime(inicioA);
    var a2 = normalizeTime(finA);
    var b1 = normalizeTime(inicioB);
    var b2 = normalizeTime(finB);
    if (!a1 || !a2 || !b1 || !b2) {
      return false;
    }
    return a1 < b2 && a2 > b1;
  }

  function getActorActualId(explicitActorId) {
    if (explicitActorId !== undefined && explicitActorId !== null && explicitActorId !== '') {
      return Number(explicitActorId);
    }
    if (window.TallerAuth && typeof window.TallerAuth.getSesion === 'function') {
      var sesion = window.TallerAuth.getSesion();
      if (sesion && sesion.usuario && sesion.usuario.id_usuario) {
        return Number(sesion.usuario.id_usuario);
      }
    }
    return null;
  }

  function sanitizarUsuario(usuario) {
    if (!usuario) {
      return null;
    }
    return {
      id_usuario: Number(usuario.id_usuario),
      nombre: usuario.nombre,
      correo: usuario.correo,
      matricula: usuario.matricula !== undefined ? usuario.matricula : null,
      activo: Boolean(usuario.activo),
      creado_en: usuario.creado_en || null
    };
  }

  function generarTokenAprobacion() {
    var bytes = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    var hex = '';
    for (var j = 0; j < bytes.length; j += 1) {
      hex += bytes[j].toString(16).padStart(2, '0');
    }
    return hex;
  }

  function generarFolio(fechaISO, reservacionesExistentes) {
    var anio = (typeof fechaISO === 'string' && fechaISO.length >= 4)
      ? fechaISO.slice(0, 4)
      : String(new Date().getFullYear());
    var prefijo = 'TS-' + anio + '-';
    var maxNum = 0;

    (reservacionesExistentes || []).forEach(function (r) {
      if (r && typeof r.folio === 'string' && r.folio.indexOf(prefijo) === 0) {
        var n = parseInt(r.folio.slice(prefijo.length), 10);
        if (!isNaN(n) && n > maxNum) {
          maxNum = n;
        }
      }
    });

    return prefijo + String(maxNum + 1).padStart(4, '0');
  }

  /**
   * Implementación pura de SHA-256 (FIPS 180-4) en UTF-8 para funcionar
   * incluso en contextos no seguros (file:// o http:// local).
   * @param {string} mensaje
   * @returns {string} Hash hexadecimal en minúsculas (64 caracteres)
   */
  function sha256Hex(mensaje) {
    var texto = String(mensaje || '');
    var bytes = [];
    if (typeof TextEncoder !== 'undefined') {
      var encoded = new TextEncoder().encode(texto);
      for (var idx = 0; idx < encoded.length; idx += 1) {
        bytes.push(encoded[idx]);
      }
    } else {
      var utf8 = unescape(encodeURIComponent(texto));
      for (var c = 0; c < utf8.length; c += 1) {
        bytes.push(utf8.charCodeAt(c));
      }
    }

    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    var H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];

    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) {
      bytes.push(0x00);
    }

    var highBits = Math.floor(bitLen / 0x100000000);
    var lowBits = bitLen >>> 0;
    bytes.push((highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff);
    bytes.push((lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff);

    function rotr(x, n) {
      return (x >>> n) | (x << (32 - n));
    }

    var W = new Array(64);
    for (var offset = 0; offset < bytes.length; offset += 64) {
      var i;
      for (i = 0; i < 16; i += 1) {
        var j = offset + i * 4;
        W[i] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
      }
      for (i = 16; i < 64; i += 1) {
        var s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        var s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }

      var a = H[0], b = H[1], c0 = H[2], d = H[3];
      var e = H[4], f = H[5], g = H[6], h = H[7];

      for (i = 0; i < 64; i += 1) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ ((~e) & g);
        var temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c0) ^ (b & c0);
        var temp2 = (S0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c0;
        c0 = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c0) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    return H.map(function (val) {
      return val.toString(16).padStart(8, '0');
    }).join('');
  }

  function verificarContrasena(contrasenaIngresada, hashAlmacenado) {
    if (!contrasenaIngresada || !hashAlmacenado) {
      return false;
    }
    var almacenado = String(hashAlmacenado).trim();
    var hash = sha256Hex(contrasenaIngresada);
    var almacenadoLower = almacenado.toLowerCase();
    return almacenado === contrasenaIngresada ||
      almacenadoLower === hash ||
      almacenadoLower === ('sha256:' + hash);
  }

  function validarCorreoInstitucional(correo) {
    if (window.TallerAuth && typeof window.TallerAuth.validarCorreoInstitucional === 'function') {
      return window.TallerAuth.validarCorreoInstitucional(correo);
    }
    var limpio = String(correo || '').trim().toLowerCase();
    var dominio = getConfig().INSTITUTION_DOMAIN;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio) && limpio.endsWith(dominio);
  }

  /* ==========================================================================
   * Persistencia local (DEMO_MODE) con migración automática por SEED_VERSION
   * ========================================================================== */

  function clonarDatos(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function crearSemillaFresca() {
    var seed;
    if (window.TallerDataUtils && typeof window.TallerDataUtils.buildDemoSeed === 'function') {
      seed = window.TallerDataUtils.buildDemoSeed();
    } else if (window.DEMO_SEED) {
      seed = clonarDatos(window.DEMO_SEED);
    } else {
      seed = {
        seed_version: getExpectedSeedVersion(),
        roles: [],
        usuarios: [],
        usuario_rol: [],
        horarios_apertura: [],
        almacen: [],
        reservaciones: [],
        reservacion_materiales: [],
        asistencias: [],
        notificaciones: [],
        bitacora_movimientos: []
      };
    }
    seed.seed_version = getExpectedSeedVersion();
    return seed;
  }

  function migrarDesdePiarR1(db, expectedVersion) {
    var utils = window.TallerDataUtils || {};
    var matriculasDemo = utils.MATRICULAS_DEMO || {
      'juan.perez@une.edu.mx': '188001',
      'maria.garcia@une.edu.mx': '188002'
    };
    var adminsReales = Array.isArray(utils.ADMINS_REALES) ? utils.ADMINS_REALES : [];
    var idRolAdmin = Number(utils.ID_ROL_ADMIN) || 3;
    var ahoraISO = new Date().toISOString();

    if (!Array.isArray(db.usuario_rol)) {
      db.usuario_rol = [];
    }

    // Actualizar matrículas de alumnos demo a 6 dígitos y limpiar contrasena_hash
    db.usuarios.forEach(function (u) {
      var correo = String(u && u.correo || '').trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(matriculasDemo, correo)) {
        u.matricula = matriculasDemo[correo];
        u.contrasena_hash = null;
      }
    });

    // Agregar los nuevos administradores reales sin borrar reservaciones ni inventario
    adminsReales.forEach(function (admin) {
      var correoAdmin = String(admin.correo || '').trim().toLowerCase();
      var existente = db.usuarios.find(function (u) {
        return String(u && u.correo || '').trim().toLowerCase() === correoAdmin;
      });
      var idUsuarioAdmin;

      if (!existente) {
        var idOcupado = db.usuarios.some(function (u) {
          return Number(u.id_usuario) === Number(admin.id_usuario);
        });
        idUsuarioAdmin = idOcupado ? nextId(db.usuarios, 'id_usuario') : Number(admin.id_usuario);
        db.usuarios.push({
          id_usuario: idUsuarioAdmin,
          nombre: admin.nombre,
          correo: correoAdmin,
          contrasena_hash: admin.contrasena_hash,
          matricula: null,
          activo: true,
          creado_en: ahoraISO
        });
      } else {
        idUsuarioAdmin = Number(existente.id_usuario);
        existente.contrasena_hash = admin.contrasena_hash;
        existente.activo = true;
      }

      var tieneRolAdmin = db.usuario_rol.some(function (ur) {
        return Number(ur.id_usuario) === idUsuarioAdmin && Number(ur.id_rol) === idRolAdmin;
      });
      if (!tieneRolAdmin) {
        db.usuario_rol.push({ id_usuario: idUsuarioAdmin, id_rol: idRolAdmin });
      }
    });

    db.seed_version = expectedVersion;
    saveDemoDB(db);
    return db;
  }

  function migrarHaciaPiarR3(db, expectedVersion) {
    if (db.seed_version === 'piar-2026-12') {
      db = migrarDesdePiarR1(db, 'piar-2026-12-r2');
    }

    (db.almacen || []).forEach(function (item) {
      var ex = toStorageInt(item.existencia);
      item.existencia = isNaN(ex) ? 0 : ex;

      if (item.stock_maximo !== undefined && item.stock_maximo !== null && item.stock_maximo !== '') {
        var maxEx = toStorageInt(item.stock_maximo);
        item.stock_maximo = isNaN(maxEx) ? null : maxEx;
      }

      item.descripcion = getDescripcionItem(item.id_item, item.descripcion);
    });

    (db.reservacion_materiales || []).forEach(function (det) {
      var cant = toStorageInt(det.cantidad);
      if (!isNaN(cant) && cant > 0) {
        det.cantidad = cant;
      }
    });

    db.seed_version = expectedVersion;
    saveDemoDB(db);
    return db;
  }

  /**
   * Carga la base local demo.
   * - Si coincide con la versión esperada, la devuelve intacta.
   * - Si tiene una versión migrable (`piar-2026-12` o `piar-2026-12-r2`), migra
   *   incrementalmente SIN borrar reservaciones ni inventario actual.
   * - Si es más antigua o inválida, reemplaza con semilla fresca.
   */
  function loadDemoDB() {
    var expectedVersion = getExpectedSeedVersion();
    var migrables = (window.TallerDataUtils && Array.isArray(window.TallerDataUtils.SEED_VERSIONES_MIGRABLES))
      ? window.TallerDataUtils.SEED_VERSIONES_MIGRABLES
      : ['piar-2026-12', 'piar-2026-12-r2'];
    try {
      var raw = localStorage.getItem(DB_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed &&
            Array.isArray(parsed.usuarios) &&
            Array.isArray(parsed.horarios_apertura) &&
            Array.isArray(parsed.almacen)) {
          if (parsed.seed_version === expectedVersion) {
            return parsed;
          }
          if (migrables.indexOf(parsed.seed_version) !== -1) {
            return migrarHaciaPiarR3(parsed, expectedVersion);
          }
        }
      }
    } catch (error) {
      // Continuar con datos semilla frescos si localStorage no está disponible.
    }

    var inicial = crearSemillaFresca();
    saveDemoDB(inicial);
    return inicial;
  }

  function saveDemoDB(db) {
    try {
      localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    } catch (error) {
      // Si localStorage falla por cuota o permisos, mantener ejecución sin romper UI.
    }
  }

  function nextId(lista, campo) {
    var max = 0;
    (lista || []).forEach(function (item) {
      var val = Number(item && item[campo]);
      if (!isNaN(val) && val > max) {
        max = val;
      }
    });
    return max + 1;
  }

  function getSupabaseClient() {
    if (supabaseClientCache) {
      return supabaseClientCache;
    }
    var cfg = getConfig();
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('La librería @supabase/supabase-js no está cargada en la página.');
    }
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY ||
        cfg.SUPABASE_URL.indexOf('TU-PROYECTO') !== -1 ||
        cfg.SUPABASE_ANON_KEY.indexOf('TU_ANON_KEY') !== -1) {
      throw new Error('Configura SUPABASE_URL y SUPABASE_ANON_KEY en js/config.js o activa DEMO_MODE: true.');
    }
    supabaseClientCache = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return supabaseClientCache;
  }

  /* ==========================================================================
   * Enriquecimiento y helpers de bitácora / notificaciones / webhooks
   * ========================================================================== */

  function enriquecerReservaciones(reservaciones, usuarios, detalles, almacen, asistencias) {
    var usuariosMap = {};
    (usuarios || []).forEach(function (u) {
      usuariosMap[Number(u.id_usuario)] = sanitizarUsuario(u);
    });

    var almacenMap = {};
    (almacen || []).forEach(function (item) {
      almacenMap[Number(item.id_item)] = normalizarItemAlmacen(item);
    });

    var detallesPorRes = {};
    (detalles || []).forEach(function (det) {
      var idRes = Number(det.id_reservacion);
      if (!detallesPorRes[idRes]) {
        detallesPorRes[idRes] = [];
      }
      var item = almacenMap[Number(det.id_item)] || {};
      var cantidadNum = toStorageInt(det.cantidad);
      detallesPorRes[idRes].push({
        id_detalle: Number(det.id_detalle),
        id_reservacion: idRes,
        id_item: Number(det.id_item),
        nombre: item.nombre || ('Ítem #' + det.id_item),
        tipo: item.tipo || 'herramienta',
        subcategoria: item.subcategoria || null,
        unidad: item.unidad || 'pza',
        cantidad: isNaN(cantidadNum) ? 0 : cantidadNum
      });
    });

    var asistenciaPorRes = {};
    (asistencias || []).forEach(function (asist) {
      asistenciaPorRes[Number(asist.id_reservacion)] = {
        id_asistencia: Number(asist.id_asistencia),
        id_reservacion: Number(asist.id_reservacion),
        hora_entrada_real: asist.hora_entrada_real || null,
        hora_salida_real: asist.hora_salida_real || null,
        registrado_por: asist.registrado_por ? Number(asist.registrado_por) : null
      };
    });

    return (reservaciones || []).map(function (r) {
      var idRes = Number(r.id_reservacion);
      var alumnoObj = usuariosMap[Number(r.id_alumno)] || {
        id_usuario: Number(r.id_alumno),
        nombre: 'Usuario #' + r.id_alumno,
        correo: '',
        matricula: null
      };
      var resolvedor = r.resuelto_por ? usuariosMap[Number(r.resuelto_por)] : null;

      return {
        id_reservacion: idRes,
        folio: r.folio,
        id_alumno: Number(r.id_alumno),
        fecha_uso: r.fecha_uso,
        hora_entrada: normalizeTime(r.hora_entrada),
        hora_salida: normalizeTime(r.hora_salida),
        estado: r.estado,
        token_aprobacion: r.token_aprobacion,
        comentario_resolucion: r.comentario_resolucion || null,
        resuelto_por: r.resuelto_por ? Number(r.resuelto_por) : null,
        resuelto_por_nombre: resolvedor ? resolvedor.nombre : null,
        creado_en: r.creado_en,
        actualizado_en: r.actualizado_en,
        alumno: {
          id_usuario: alumnoObj.id_usuario,
          nombre: alumnoObj.nombre,
          correo: alumnoObj.correo,
          matricula: alumnoObj.matricula
        },
        materiales: detallesPorRes[idRes] || [],
        asistencia: asistenciaPorRes[idRes] || null
      };
    });
  }

  function normalizarMaterialesSolicitud(materiales) {
    if (!Array.isArray(materiales)) {
      return [];
    }
    var acumulado = {};
    materiales.forEach(function (m) {
      if (!m) {
        return;
      }
      var idItem = Number(m.id_item !== undefined ? m.id_item : m.id);
      var cantidad = toStorageInt(m.cantidad);
      if (!isNaN(idItem) && idItem > 0 && !isNaN(cantidad) && cantidad > 0) {
        acumulado[idItem] = (acumulado[idItem] || 0) + cantidad;
      }
    });
    return Object.keys(acumulado).map(function (key) {
      return {
        id_item: Number(key),
        cantidad: acumulado[key]
      };
    });
  }

  function registrarBitacoraDemo(db, entrada) {
    db.bitacora_movimientos.push({
      id_movimiento: nextId(db.bitacora_movimientos, 'id_movimiento'),
      id_usuario: entrada.id_usuario !== undefined ? entrada.id_usuario : getActorActualId(),
      id_reservacion: entrada.id_reservacion !== undefined ? entrada.id_reservacion : null,
      id_item: entrada.id_item !== undefined ? entrada.id_item : null,
      accion: String(entrada.accion || 'movimiento'),
      detalle: entrada.detalle || null,
      creado_en: new Date().toISOString()
    });
  }

  async function registrarBitacoraSupabase(sb, entrada) {
    var registro = {
      id_usuario: entrada.id_usuario !== undefined ? entrada.id_usuario : getActorActualId(),
      id_reservacion: entrada.id_reservacion !== undefined ? entrada.id_reservacion : null,
      id_item: entrada.id_item !== undefined ? entrada.id_item : null,
      accion: String(entrada.accion || 'movimiento'),
      detalle: entrada.detalle || null
    };
    await sb.from('bitacora_movimientos').insert(registro);
  }

  async function registrarNotificacion(dbOSb, esDemo, notif) {
    var payloadNotif = {
      id_reservacion: notif.id_reservacion || null,
      destinatario: notif.destinatario || 'administracion',
      tipo: notif.tipo || 'sistema',
      estado_envio: notif.estado_envio || 'registrado',
      detalle: notif.detalle || null
    };

    if (esDemo) {
      dbOSb.notificaciones.push({
        id_notificacion: nextId(dbOSb.notificaciones, 'id_notificacion'),
        id_reservacion: payloadNotif.id_reservacion,
        destinatario: payloadNotif.destinatario,
        tipo: payloadNotif.tipo,
        estado_envio: payloadNotif.estado_envio,
        detalle: payloadNotif.detalle,
        creado_en: new Date().toISOString()
      });
      saveDemoDB(dbOSb);
      return;
    }

    try {
      await dbOSb.from('notificaciones').insert(payloadNotif);
    } catch (error) {
      // No interrumpir flujo principal si falla el registro auxiliar de notificación.
    }
  }

  /**
   * Dispara el webhook a Google Apps Script usando estrictamente
   * redirect: "follow" y Content-Type: "text/plain;charset=utf-8".
   */
  async function dispararWebhookAppsScript(payload, meta, dbOSb, esDemo) {
    var cfg = getConfig();
    var url = cfg.APPS_SCRIPT_URL;
    var destinatario = (payload && payload.alumno && payload.alumno.correo) ? payload.alumno.correo : 'administracion';
    var urlValida = Boolean(url) &&
      url.indexOf('TU_DEPLOYMENT_ID') === -1 &&
      /^https?:\/\//i.test(url);

    if (esDemo || !urlValida) {
      await registrarNotificacion(dbOSb, esDemo, {
        id_reservacion: meta && meta.id_reservacion ? meta.id_reservacion : null,
        destinatario: destinatario,
        tipo: payload.action,
        estado_envio: 'simulado_demo',
        detalle: 'Notificación registrada localmente (' + payload.action + ', folio ' + (payload.folio || '') + ').'
      });
      return { ok: true, simulado: true };
    }

    try {
      var respuesta = await fetch(url, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(payload)
      });

      var textoRespuesta = '';
      try {
        textoRespuesta = await respuesta.text();
      } catch (readError) {
        textoRespuesta = '';
      }

      var okHttp = respuesta.ok;
      await registrarNotificacion(dbOSb, false, {
        id_reservacion: meta && meta.id_reservacion ? meta.id_reservacion : null,
        destinatario: destinatario,
        tipo: payload.action,
        estado_envio: okHttp ? 'enviado' : 'error_http_' + respuesta.status,
        detalle: textoRespuesta ? textoRespuesta.slice(0, 300) : ('HTTP ' + respuesta.status)
      });

      return { ok: okHttp, simulado: false };
    } catch (error) {
      await registrarNotificacion(dbOSb, false, {
        id_reservacion: meta && meta.id_reservacion ? meta.id_reservacion : null,
        destinatario: destinatario,
        tipo: payload.action,
        estado_envio: 'error_red',
        detalle: error && error.message ? error.message : 'No se pudo contactar a Apps Script.'
      });
      return { ok: false, simulado: false, error: error };
    }
  }

  /* ==========================================================================
   * Helpers de consulta enriquecida para Supabase
   * ========================================================================== */

  async function cargarReservacionesEnriquecidasSupabase(sb, reservaciones) {
    if (!reservaciones || !reservaciones.length) {
      return [];
    }

    var idsRes = reservaciones.map(function (r) { return r.id_reservacion; });
    var idsUsuariosSet = {};
    reservaciones.forEach(function (r) {
      if (r.id_alumno) {
        idsUsuariosSet[r.id_alumno] = true;
      }
      if (r.resuelto_por) {
        idsUsuariosSet[r.resuelto_por] = true;
      }
    });
    var idsUsuarios = Object.keys(idsUsuariosSet).map(Number);

    var promesas = [
      sb.from('usuarios').select('id_usuario, nombre, correo, matricula, activo, creado_en').in('id_usuario', idsUsuarios),
      sb.from('reservacion_materiales').select('id_detalle, id_reservacion, id_item, cantidad').in('id_reservacion', idsRes),
      sb.from('almacen').select('*'),
      sb.from('asistencias').select('id_asistencia, id_reservacion, hora_entrada_real, hora_salida_real, registrado_por').in('id_reservacion', idsRes)
    ];

    var resultados = await Promise.all(promesas);
    var usuarios = (resultados[0] && resultados[0].data) || [];
    var detalles = (resultados[1] && resultados[1].data) || [];
    var almacen = (resultados[2] && resultados[2].data) || [];
    var asistencias = (resultados[3] && resultados[3].data) || [];

    return enriquecerReservaciones(reservaciones, usuarios, detalles, almacen, asistencias);
  }

  /* ==========================================================================
   * Métodos públicos de window.TallerAPI
   * ========================================================================== */

  /**
   * Autenticación propia validando dominio @une.edu.mx, estado activo y contraseña.
   */
  async function login(correo, contrasena) {
    var correoLimpio = String(correo || '').trim().toLowerCase();
    var pass = String(contrasena || '');

    if (!validarCorreoInstitucional(correoLimpio)) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        mensaje: 'Ingresa un correo institucional válido con terminación ' + getConfig().INSTITUTION_DOMAIN + '.'
      };
    }

    if (!pass) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        mensaje: 'Ingresa tu contraseña para iniciar sesión.'
      };
    }

    if (isDemoMode()) {
      var db = loadDemoDB();
      var usuario = db.usuarios.find(function (u) {
        return String(u.correo || '').trim().toLowerCase() === correoLimpio;
      });

      if (!usuario) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Correo o contraseña incorrectos.'
        };
      }

      if (!usuario.activo) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Tu cuenta se encuentra inactiva. Contacta a la administración del taller.'
        };
      }

      if (!verificarContrasena(pass, usuario.contrasena_hash)) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Correo o contraseña incorrectos.'
        };
      }

      var rolesIds = db.usuario_rol
        .filter(function (ur) { return Number(ur.id_usuario) === Number(usuario.id_usuario); })
        .map(function (ur) { return Number(ur.id_rol); });

      var rolesUsuario = db.roles
        .filter(function (r) { return rolesIds.indexOf(Number(r.id_rol)) !== -1; })
        .map(function (r) { return r.nombre_rol; });

      return {
        ok: true,
        usuario: sanitizarUsuario(usuario),
        roles: rolesUsuario,
        mensaje: 'Sesión iniciada correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var userRes = await sb
        .from('usuarios')
        .select('id_usuario, nombre, correo, contrasena_hash, matricula, activo, creado_en')
        .ilike('correo', correoLimpio)
        .limit(1);

      if (userRes.error) {
        throw userRes.error;
      }

      var filaUsuario = userRes.data && userRes.data[0];
      if (!filaUsuario) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Correo o contraseña incorrectos.'
        };
      }

      if (!filaUsuario.activo) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Tu cuenta se encuentra inactiva. Contacta a la administración del taller.'
        };
      }

      if (!verificarContrasena(pass, filaUsuario.contrasena_hash)) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          mensaje: 'Correo o contraseña incorrectos.'
        };
      }

      var urRes = await sb
        .from('usuario_rol')
        .select('id_rol')
        .eq('id_usuario', filaUsuario.id_usuario);

      if (urRes.error) {
        throw urRes.error;
      }

      var idsRoles = (urRes.data || []).map(function (r) { return r.id_rol; });
      var nombresRoles = [];

      if (idsRoles.length) {
        var rolesRes = await sb
          .from('roles')
          .select('id_rol, nombre_rol')
          .in('id_rol', idsRoles);

        if (rolesRes.error) {
          throw rolesRes.error;
        }
        nombresRoles = (rolesRes.data || []).map(function (r) { return r.nombre_rol; });
      }

      return {
        ok: true,
        usuario: sanitizarUsuario(filaUsuario),
        roles: nombresRoles,
        mensaje: 'Sesión iniciada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        mensaje: 'No fue posible validar el acceso: ' + (error && error.message ? error.message : 'Error de conexión.')
      };
    }
  }

  function validarMatricula(matricula) {
    if (window.TallerAuth && typeof window.TallerAuth.validarMatricula === 'function') {
      return window.TallerAuth.validarMatricula(matricula);
    }
    return typeof matricula === 'string' && /^\d{6}$/.test(matricula.trim());
  }

  function derivarNombreDesdeCorreo(correo) {
    var local = String(correo || '').split('@')[0] || '';
    if (!local) {
      return 'Alumno UNE';
    }
    if (/^[a-z]\d{4,}$/i.test(local)) {
      return 'Alumno ' + local.toUpperCase();
    }
    var palabras = local.replace(/[._-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    if (!palabras.length) {
      return 'Alumno UNE';
    }
    return palabras.map(function (p) {
      return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
    }).join(' ');
  }

  function normalizarNombre(valor) {
    if (window.TallerAuth && typeof window.TallerAuth.normalizarNombre === 'function') {
      return window.TallerAuth.normalizarNombre(valor);
    }
    return String(valor === undefined || valor === null ? '' : valor)
      .trim()
      .replace(/\s+/g, ' ');
  }

  function validarNombre(nombre) {
    if (window.TallerAuth && typeof window.TallerAuth.validarNombre === 'function') {
      return window.TallerAuth.validarNombre(nombre);
    }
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
   * Acceso de alumnos sin contraseña: correo institucional @une.edu.mx + matrícula de 6 dígitos.
   * Si se proporciona `nombre`, valida que sea nombre completo y lo guarda/actualiza.
   * Si el correo no existe y la matrícula está libre, crea automáticamente el registro de alumno.
   */
  async function loginAlumno(correo, matricula, nombre) {
    var correoLimpio = String(correo || '').trim().toLowerCase();
    var matriculaLimpia = String(matricula || '').trim();
    var nombreProvisto = nombre !== undefined;
    var nombreLimpio = nombreProvisto ? normalizarNombre(nombre) : null;

    if (!validarCorreoInstitucional(correoLimpio)) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        creado: false,
        mensaje: 'Ingresa un correo institucional válido con terminación ' + getConfig().INSTITUTION_DOMAIN + '.'
      };
    }

    if (!validarMatricula(matriculaLimpia)) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        creado: false,
        mensaje: 'Ingresa una clave válida de exactamente 6 dígitos numéricos.'
      };
    }

    if (nombreProvisto && !validarNombre(nombreLimpio)) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        creado: false,
        mensaje: 'Ingresa tu nombre completo (nombre y apellido).'
      };
    }

    if (isDemoMode()) {
      var db = loadDemoDB();
      var usuario = db.usuarios.find(function (u) {
        return String(u.correo || '').trim().toLowerCase() === correoLimpio;
      });

      if (usuario) {
        if (!usuario.activo) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'Tu cuenta se encuentra inactiva. Contacta a la administración del taller.'
          };
        }

        var rolesIds = db.usuario_rol
          .filter(function (ur) { return Number(ur.id_usuario) === Number(usuario.id_usuario); })
          .map(function (ur) { return Number(ur.id_rol); });

        var rolesUsuario = db.roles
          .filter(function (r) { return rolesIds.indexOf(Number(r.id_rol)) !== -1; })
          .map(function (r) { return r.nombre_rol; });

        if (rolesUsuario.indexOf('alumno') === -1) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'Esta cuenta pertenece a personal docente o administrativo. Ingresa desde el Panel de Administrador.'
          };
        }

        if (String(usuario.matricula || '').trim() !== matriculaLimpia) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'La clave no coincide con la registrada para este correo institucional.'
          };
        }

        if (nombreLimpio && usuario.nombre !== nombreLimpio) {
          usuario.nombre = nombreLimpio;
          saveDemoDB(db);
        }

        return {
          ok: true,
          usuario: sanitizarUsuario(usuario),
          roles: rolesUsuario,
          creado: false,
          mensaje: 'Acceso verificado correctamente.'
        };
      }

      var matriculaDuplicada = db.usuarios.find(function (u) {
        return u.matricula && String(u.matricula).trim() === matriculaLimpia;
      });
      if (matriculaDuplicada) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          creado: false,
          mensaje: 'Esta clave ya está asociada a otro correo institucional.'
        };
      }

      var nuevoId = nextId(db.usuarios, 'id_usuario');
      var nuevoUsuario = {
        id_usuario: nuevoId,
        nombre: nombreLimpio || derivarNombreDesdeCorreo(correoLimpio),
        correo: correoLimpio,
        contrasena_hash: null,
        matricula: matriculaLimpia,
        activo: true,
        creado_en: new Date().toISOString()
      };
      db.usuarios.push(nuevoUsuario);

      var rolAlumno = db.roles.find(function (r) { return r.nombre_rol === 'alumno'; });
      var idRolAlumno = rolAlumno ? Number(rolAlumno.id_rol) : 1;
      db.usuario_rol.push({ id_usuario: nuevoId, id_rol: idRolAlumno });

      registrarBitacoraDemo(db, {
        id_usuario: nuevoId,
        accion: 'registro_alumno',
        detalle: 'Registro automático de alumno ' + nuevoUsuario.nombre + ' (' + correoLimpio + ', clave ' + matriculaLimpia + ').'
      });
      saveDemoDB(db);

      return {
        ok: true,
        usuario: sanitizarUsuario(nuevoUsuario),
        roles: ['alumno'],
        creado: true,
        mensaje: '¡Bienvenido! Tu registro de alumno se creó automáticamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var userRes = await sb
        .from('usuarios')
        .select('id_usuario, nombre, correo, matricula, activo, creado_en')
        .ilike('correo', correoLimpio)
        .limit(1);

      if (userRes.error) {
        throw userRes.error;
      }

      var filaUsuario = userRes.data && userRes.data[0];
      if (filaUsuario) {
        if (!filaUsuario.activo) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'Tu cuenta se encuentra inactiva. Contacta a la administración del taller.'
          };
        }

        var urRes = await sb
          .from('usuario_rol')
          .select('id_rol')
          .eq('id_usuario', filaUsuario.id_usuario);
        if (urRes.error) {
          throw urRes.error;
        }

        var idsRoles = (urRes.data || []).map(function (r) { return r.id_rol; });
        var nombresRoles = [];
        if (idsRoles.length) {
          var rolesRes = await sb
            .from('roles')
            .select('id_rol, nombre_rol')
            .in('id_rol', idsRoles);
          if (rolesRes.error) {
            throw rolesRes.error;
          }
          nombresRoles = (rolesRes.data || []).map(function (r) { return r.nombre_rol; });
        }

        if (nombresRoles.indexOf('alumno') === -1) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'Esta cuenta pertenece a personal docente o administrativo. Ingresa desde el Panel de Administrador.'
          };
        }

        if (String(filaUsuario.matricula || '').trim() !== matriculaLimpia) {
          return {
            ok: false,
            usuario: null,
            roles: [],
            creado: false,
            mensaje: 'La clave no coincide con la registrada para este correo institucional.'
          };
        }

        if (nombreLimpio && filaUsuario.nombre !== nombreLimpio) {
          var updateNombreRes = await sb
            .from('usuarios')
            .update({ nombre: nombreLimpio })
            .eq('id_usuario', filaUsuario.id_usuario)
            .select('id_usuario, nombre, correo, matricula, activo, creado_en')
            .single();
          if (updateNombreRes.error) {
            throw updateNombreRes.error;
          }
          if (updateNombreRes.data) {
            filaUsuario = updateNombreRes.data;
          } else {
            filaUsuario.nombre = nombreLimpio;
          }
        }

        return {
          ok: true,
          usuario: sanitizarUsuario(filaUsuario),
          roles: nombresRoles,
          creado: false,
          mensaje: 'Acceso verificado correctamente.'
        };
      }

      var dupRes = await sb
        .from('usuarios')
        .select('id_usuario')
        .eq('matricula', matriculaLimpia)
        .limit(1);
      if (dupRes.error) {
        throw dupRes.error;
      }
      if (dupRes.data && dupRes.data.length > 0) {
        return {
          ok: false,
          usuario: null,
          roles: [],
          creado: false,
          mensaje: 'Esta clave ya está asociada a otro correo institucional.'
        };
      }

      var nombreNuevo = nombreLimpio || derivarNombreDesdeCorreo(correoLimpio);
      var insertRes = await sb
        .from('usuarios')
        .insert({
          nombre: nombreNuevo,
          correo: correoLimpio,
          contrasena_hash: null,
          matricula: matriculaLimpia,
          activo: true
        })
        .select('id_usuario, nombre, correo, matricula, activo, creado_en')
        .single();

      if (insertRes.error) {
        throw insertRes.error;
      }

      var nuevo = insertRes.data;
      var rolRes = await sb
        .from('roles')
        .select('id_rol')
        .eq('nombre_rol', 'alumno')
        .limit(1);
      var idRol = (rolRes.data && rolRes.data[0]) ? rolRes.data[0].id_rol : 1;

      var asignarRes = await sb
        .from('usuario_rol')
        .insert({ id_usuario: nuevo.id_usuario, id_rol: idRol });
      if (asignarRes.error) {
        throw asignarRes.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: nuevo.id_usuario,
        accion: 'registro_alumno',
        detalle: 'Registro automático de alumno ' + nombreNuevo + ' (' + correoLimpio + ', clave ' + matriculaLimpia + ').'
      });

      return {
        ok: true,
        usuario: sanitizarUsuario(nuevo),
        roles: ['alumno'],
        creado: true,
        mensaje: '¡Bienvenido! Tu registro de alumno se creó automáticamente.'
      };
    } catch (error) {
      return {
        ok: false,
        usuario: null,
        roles: [],
        creado: false,
        mensaje: 'No fue posible validar el acceso: ' + (error && error.message ? error.message : 'Error de conexión.')
      };
    }
  }

  /**
   * Devuelve todas las franjas de horarios_apertura ordenadas por día y hora.
   */
  async function getHorariosApertura() {
    if (isDemoMode()) {
      var db = loadDemoDB();
      return db.horarios_apertura
        .map(function (h) {
          return {
            id_horario: Number(h.id_horario),
            dia_semana: Number(h.dia_semana),
            hora_apertura: normalizeTime(h.hora_apertura),
            hora_cierre: normalizeTime(h.hora_cierre),
            activo: Boolean(h.activo)
          };
        })
        .sort(function (a, b) {
          if (a.dia_semana !== b.dia_semana) {
            return a.dia_semana - b.dia_semana;
          }
          return a.hora_apertura.localeCompare(b.hora_apertura);
        });
    }

    var sb = getSupabaseClient();
    var res = await sb
      .from('horarios_apertura')
      .select('id_horario, dia_semana, hora_apertura, hora_cierre, activo')
      .order('dia_semana', { ascending: true })
      .order('hora_apertura', { ascending: true });

    if (res.error) {
      throw res.error;
    }

    return (res.data || []).map(function (h) {
      return {
        id_horario: Number(h.id_horario),
        dia_semana: Number(h.dia_semana),
        hora_apertura: normalizeTime(h.hora_apertura),
        hora_cierre: normalizeTime(h.hora_cierre),
        activo: Boolean(h.activo)
      };
    });
  }

  /**
   * Devuelve reservaciones de una fecha específica (YYYY-MM-DD) enriquecidas.
   */
  async function getReservacionesPorFecha(fechaISO) {
    if (!fechaISO || !/^\d{4}-\d{2}-\d{2}$/.test(String(fechaISO))) {
      return [];
    }

    if (isDemoMode()) {
      var db = loadDemoDB();
      var filtradas = db.reservaciones.filter(function (r) {
        return r.fecha_uso === fechaISO;
      });
      return enriquecerReservaciones(
        filtradas,
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      ).sort(function (a, b) {
        return a.hora_entrada.localeCompare(b.hora_entrada);
      });
    }

    var sb = getSupabaseClient();
    var res = await sb
      .from('reservaciones')
      .select('*')
      .eq('fecha_uso', fechaISO)
      .order('hora_entrada', { ascending: true });

    if (res.error) {
      throw res.error;
    }

    return cargarReservacionesEnriquecidasSupabase(sb, res.data || []);
  }

  /**
   * Devuelve el inventario de almacén (herramientas, consumibles y EPP) con campos normalizados.
   */
  async function getAlmacen(incluirInactivos) {
    var mostrarTodos = Boolean(incluirInactivos);

    if (isDemoMode()) {
      var db = loadDemoDB();
      return db.almacen
        .filter(function (item) { return mostrarTodos || Boolean(item.activo); })
        .map(normalizarItemAlmacen)
        .sort(function (a, b) { return a.id_item - b.id_item; });
    }

    var sb = getSupabaseClient();
    var query = sb
      .from('almacen')
      .select('*')
      .order('id_item', { ascending: true });

    if (!mostrarTodos) {
      query = query.eq('activo', true);
    }

    var res = await query;
    if (res.error) {
      throw res.error;
    }

    return (res.data || []).map(normalizarItemAlmacen);
  }

  /* ==========================================================================
   * Bloqueos temporales ("soft locks") anti-empalmes entre pestañas/usuarios
   * ========================================================================== */

  function isMissingTableError(error) {
    if (!error) {
      return false;
    }
    var code = String(error.code || '').toUpperCase();
    var status = Number(error.status || error.statusCode || 0);
    var msg = String(error.message || error.details || error.hint || '');
    return code === '42P01' ||
      code === 'PGRST205' ||
      code === 'PGRST204' ||
      status === 404 ||
      /does not exist|could not find|relation .*bloqueos_temporales/i.test(msg);
  }

  function warnSoftLocksUnavailable(error) {
    softLocksTableMissing = true;
    if (!softLocksWarningLogged) {
      softLocksWarningLogged = true;
      console.warn(
        '[TallerAPI] La tabla bloqueos_temporales no está disponible aún; se omite el bloqueo temporal.',
        error && error.message ? error.message : error
      );
    }
  }

  function getSessionLockToken() {
    try {
      var existing = sessionStorage.getItem(LOCK_TOKEN_SESSION_KEY);
      if (existing && existing.trim()) {
        return existing.trim();
      }
    } catch (err) {
      // sessionStorage no disponible
    }

    if (fallbackSessionLockToken) {
      return fallbackSessionLockToken;
    }

    var token = 'lock-' + generarTokenAprobacion().slice(0, 16);
    fallbackSessionLockToken = token;
    try {
      sessionStorage.setItem(LOCK_TOKEN_SESSION_KEY, token);
    } catch (err2) {
      // Ignorar si sessionStorage falla
    }
    return token;
  }

  function normalizarBloqueo(b) {
    if (!b || !b.token_sesion) {
      return null;
    }
    var mats = [];
    if (Array.isArray(b.materiales)) {
      mats = normalizarMaterialesSolicitud(b.materiales);
    } else if (typeof b.materiales === 'string') {
      try {
        mats = normalizarMaterialesSolicitud(JSON.parse(b.materiales));
      } catch (e) {
        mats = [];
      }
    }
    return {
      id_bloqueo: b.id_bloqueo ? Number(b.id_bloqueo) : null,
      token_sesion: String(b.token_sesion).trim(),
      id_usuario: b.id_usuario !== undefined && b.id_usuario !== null ? Number(b.id_usuario) : null,
      fecha_uso: String(b.fecha_uso || '').slice(0, 10),
      hora_entrada: normalizeTime(b.hora_entrada),
      hora_salida: normalizeTime(b.hora_salida),
      materiales: mats,
      expira_en: b.expira_en || null,
      actualizado_en: b.actualizado_en || null
    };
  }

  function leerBloqueosActivosDemo() {
    var ahoraMs = Date.now();
    var lista = [];
    var cambio = false;

    try {
      var raw = localStorage.getItem(LOCKS_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach(function (item) {
            var norm = normalizarBloqueo(item);
            if (!norm || !norm.expira_en) {
              cambio = true;
              return;
            }
            var expMs = new Date(norm.expira_en).getTime();
            if (isNaN(expMs) || expMs <= ahoraMs) {
              cambio = true;
              return;
            }
            lista.push(norm);
          });
        } else {
          cambio = true;
        }
      }
    } catch (err) {
      return [];
    }

    if (cambio) {
      guardarBloqueosDemo(lista);
    }
    return lista;
  }

  function guardarBloqueosDemo(lista) {
    try {
      localStorage.setItem(LOCKS_STORAGE_KEY, JSON.stringify(Array.isArray(lista) ? lista : []));
    } catch (err) {
      // Ignorar errores de almacenamiento
    }
  }

  function calcularBloqueosOtros(bloqueos, myToken) {
    var mapa = {};
    (bloqueos || []).forEach(function (b) {
      if (!b || (myToken && b.token_sesion === myToken)) {
        return;
      }
      (b.materiales || []).forEach(function (m) {
        var idItem = Number(m.id_item);
        var cant = toStorageInt(m.cantidad);
        if (!isNaN(idItem) && idItem > 0 && !isNaN(cant) && cant > 0) {
          mapa[idItem] = (mapa[idItem] || 0) + cant;
        }
      });
    });
    return mapa;
  }

  /**
   * Devuelve bloqueos temporales vigentes (expira_en > NOW()), opcionalmente filtrados por fecha_uso.
   */
  async function getBloqueosActivos(fechaISO) {
    var fechaFiltro = (typeof fechaISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fechaISO.trim()))
      ? fechaISO.trim()
      : '';

    if (isDemoMode()) {
      var activos = leerBloqueosActivosDemo();
      return fechaFiltro
        ? activos.filter(function (b) { return b.fecha_uso === fechaFiltro; })
        : activos;
    }

    if (softLocksTableMissing) {
      return [];
    }

    try {
      var sb = getSupabaseClient();
      var ahoraISO = new Date().toISOString();
      var query = sb
        .from('bloqueos_temporales')
        .select('*')
        .gt('expira_en', ahoraISO);

      if (fechaFiltro) {
        query = query.eq('fecha_uso', fechaFiltro);
      }

      var res = await query;
      if (res.error) {
        if (isMissingTableError(res.error)) {
          warnSoftLocksUnavailable(res.error);
        } else {
          console.warn('[TallerAPI] Error consultando bloqueos_temporales:', res.error.message || res.error);
        }
        return [];
      }

      return (res.data || []).map(normalizarBloqueo).filter(Boolean);
    } catch (error) {
      if (isMissingTableError(error)) {
        warnSoftLocksUnavailable(error);
      } else {
        console.warn('[TallerAPI] Error inesperado en getBloqueosActivos:', error && error.message ? error.message : error);
      }
      return [];
    }
  }

  /**
   * Adquiere o renueva el bloqueo temporal de un horario y los materiales seleccionados (TTL 5 min).
   */
  async function adquirirORenovarBloqueo(datos) {
    var token = normalizarTextoOpcional(datos && datos.token_sesion, 120) || getSessionLockToken();
    var idUsuario = (datos && datos.id_usuario) ? Number(datos.id_usuario) : getActorActualId();
    var fechaUso = String((datos && datos.fecha_uso) || '').trim();
    var horaEntrada = normalizeTime(datos && datos.hora_entrada);
    var horaSalida = normalizeTime(datos && datos.hora_salida);
    var materiales = normalizarMaterialesSolicitud(datos && datos.materiales);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaUso) || !horaEntrada || !horaSalida || horaSalida <= horaEntrada) {
      return { ok: false, conflictoHorario: false, bloqueo: null, mensaje: 'Datos de horario inválidos para apartado temporal.' };
    }

    var ahora = Date.now();
    var ahoraISO = new Date(ahora).toISOString();
    var expiraISO = new Date(ahora + LOCK_TTL_MS).toISOString();

    if (isDemoMode()) {
      var activos = leerBloqueosActivosDemo();
      var conflicto = activos.find(function (b) {
        return b.token_sesion !== token &&
          b.fecha_uso === fechaUso &&
          horariosSeEmpalman(b.hora_entrada, b.hora_salida, horaEntrada, horaSalida);
      });
      if (conflicto) {
        return {
          ok: false,
          conflictoHorario: true,
          bloqueo: null,
          mensaje: 'Este horario está en proceso de reserva por otro alumno.'
        };
      }

      var existentes = activos.filter(function (b) { return b.token_sesion !== token; });
      var nuevoRegistro = {
        id_bloqueo: nextId(activos, 'id_bloqueo'),
        token_sesion: token,
        id_usuario: idUsuario || null,
        fecha_uso: fechaUso,
        hora_entrada: horaEntrada,
        hora_salida: horaSalida,
        materiales: materiales,
        expira_en: expiraISO,
        actualizado_en: ahoraISO
      };
      existentes.push(nuevoRegistro);
      guardarBloqueosDemo(existentes);

      return { ok: true, conflictoHorario: false, bloqueo: normalizarBloqueo(nuevoRegistro), mensaje: 'Bloqueo temporal activo.' };
    }

    if (softLocksTableMissing) {
      return { ok: true, degradado: true, conflictoHorario: false, bloqueo: null };
    }

    try {
      var sb = getSupabaseClient();
      var bloqueosDia = await getBloqueosActivos(fechaUso);
      if (softLocksTableMissing) {
        return { ok: true, degradado: true, conflictoHorario: false, bloqueo: null };
      }

      var conflictoSupa = bloqueosDia.find(function (b) {
        return b.token_sesion !== token &&
          horariosSeEmpalman(b.hora_entrada, b.hora_salida, horaEntrada, horaSalida);
      });
      if (conflictoSupa) {
        return {
          ok: false,
          conflictoHorario: true,
          bloqueo: null,
          mensaje: 'Este horario está en proceso de reserva por otro alumno.'
        };
      }

      var payload = {
        token_sesion: token,
        id_usuario: idUsuario || null,
        fecha_uso: fechaUso,
        hora_entrada: horaEntrada,
        hora_salida: horaSalida,
        materiales: materiales,
        expira_en: expiraISO,
        actualizado_en: ahoraISO
      };

      var upRes = await sb
        .from('bloqueos_temporales')
        .upsert(payload, { onConflict: 'token_sesion' })
        .select('*')
        .single();

      if (upRes.error) {
        if (isMissingTableError(upRes.error)) {
          warnSoftLocksUnavailable(upRes.error);
          return { ok: true, degradado: true, conflictoHorario: false, bloqueo: null };
        }
        console.warn('[TallerAPI] No se pudo guardar bloqueo temporal:', upRes.error.message || upRes.error);
        return { ok: true, degradado: true, conflictoHorario: false, bloqueo: null };
      }

      return {
        ok: true,
        conflictoHorario: false,
        bloqueo: normalizarBloqueo(upRes.data),
        mensaje: 'Bloqueo temporal activo.'
      };
    } catch (error) {
      if (isMissingTableError(error)) {
        warnSoftLocksUnavailable(error);
      } else {
        console.warn('[TallerAPI] Error en adquirirORenovarBloqueo:', error && error.message ? error.message : error);
      }
      return { ok: true, degradado: true, conflictoHorario: false, bloqueo: null };
    }
  }

  /**
   * Libera el bloqueo temporal asociado a `token_sesion`.
   */
  async function liberarBloqueo(tokenSesion) {
    var token = normalizarTextoOpcional(tokenSesion, 120) || getSessionLockToken();
    if (!token) {
      return { ok: true };
    }

    if (isDemoMode()) {
      var activos = leerBloqueosActivosDemo();
      var restantes = activos.filter(function (b) { return b.token_sesion !== token; });
      if (restantes.length !== activos.length) {
        guardarBloqueosDemo(restantes);
      }
      return { ok: true };
    }

    if (softLocksTableMissing) {
      return { ok: true, degradado: true };
    }

    try {
      var sb = getSupabaseClient();
      var delRes = await sb
        .from('bloqueos_temporales')
        .delete()
        .eq('token_sesion', token);

      if (delRes.error) {
        if (isMissingTableError(delRes.error)) {
          warnSoftLocksUnavailable(delRes.error);
        } else {
          console.warn('[TallerAPI] Error al liberar bloqueo temporal:', delRes.error.message || delRes.error);
        }
      }
    } catch (error) {
      if (isMissingTableError(error)) {
        warnSoftLocksUnavailable(error);
      } else {
        console.warn('[TallerAPI] Error inesperado al liberar bloqueo:', error && error.message ? error.message : error);
      }
    }
    return { ok: true };
  }

  /**
   * Liberación best-effort síncrona / keepalive para pagehide y beforeunload.
   */
  function liberarBloqueoSync(tokenSesion) {
    var token = normalizarTextoOpcional(tokenSesion, 120) || getSessionLockToken();
    if (!token) {
      return;
    }

    if (isDemoMode()) {
      var activos = leerBloqueosActivosDemo();
      var restantes = activos.filter(function (b) { return b.token_sesion !== token; });
      if (restantes.length !== activos.length) {
        guardarBloqueosDemo(restantes);
      }
      return;
    }

    if (softLocksTableMissing) {
      return;
    }

    try {
      var cfg = getConfig();
      if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
        return;
      }
      var endpoint = cfg.SUPABASE_URL.replace(/\/+$/, '') +
        '/rest/v1/bloqueos_temporales?token_sesion=eq.' + encodeURIComponent(token);

      fetch(endpoint, {
        method: 'DELETE',
        keepalive: true,
        headers: {
          apikey: cfg.SUPABASE_ANON_KEY,
          Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY
        }
      }).catch(function () {
        // Ignorar fallos de red durante cierre de pestaña
      });
    } catch (err) {
      // Ignorar errores en unload
    }
  }

  /**
   * Crea una nueva solicitud de reservación en estado 'pendiente'.
   * Maneja cantidades enteras estrictas y doble validación contra reservaciones y bloqueos temporales.
   */
  async function crearSolicitud(datos) {
    var idAlumno = Number(datos && datos.id_alumno);
    var fechaUso = String((datos && datos.fecha_uso) || '').trim();
    var horaEntrada = normalizeTime(datos && datos.hora_entrada);
    var horaSalida = normalizeTime(datos && datos.hora_salida);
    var materialesReq = normalizarMaterialesSolicitud(datos && datos.materiales);
    var myLockToken = normalizarTextoOpcional(datos && datos.token_sesion, 120) || getSessionLockToken();

    if (!idAlumno || isNaN(idAlumno)) {
      return { ok: false, reservacion: null, mensaje: 'No se identificó al alumno solicitante.' };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaUso) || fechaUso < getLocalDate()) {
      return { ok: false, reservacion: null, mensaje: 'Selecciona una fecha válida a partir de hoy.' };
    }
    if (!horaEntrada || !horaSalida || horaSalida <= horaEntrada) {
      return { ok: false, reservacion: null, mensaje: 'El rango horario seleccionado no es válido.' };
    }

    var diaSemana = getDiaSemanaISO(fechaUso);

    if (isDemoMode()) {
      var db = loadDemoDB();

      var alumno = db.usuarios.find(function (u) { return Number(u.id_usuario) === idAlumno && u.activo; });
      if (!alumno) {
        return { ok: false, reservacion: null, mensaje: 'El usuario solicitante no existe o está inactivo.' };
      }

      // Validar apertura activa del taller
      var franjaActiva = db.horarios_apertura.some(function (h) {
        return Number(h.dia_semana) === diaSemana &&
          Boolean(h.activo) &&
          normalizeTime(h.hora_apertura) <= horaEntrada &&
          normalizeTime(h.hora_cierre) >= horaSalida;
      });
      if (!franjaActiva) {
        return { ok: false, reservacion: null, mensaje: 'El taller no cuenta con horario de apertura activo en esa fecha y franja.' };
      }

      // Validar no empalme con reservaciones autorizadas o pendientes
      var hayEmpalme = db.reservaciones.some(function (r) {
        return r.fecha_uso === fechaUso &&
          (r.estado === 'autorizada' || r.estado === 'pendiente') &&
          horariosSeEmpalman(r.hora_entrada, r.hora_salida, horaEntrada, horaSalida);
      });
      if (hayEmpalme) {
        return {
          ok: false,
          reservacion: null,
          mensaje: 'El horario seleccionado ya tiene una reservación registrada o pendiente de aprobación.'
        };
      }

      // Validar no empalme con bloqueos temporales vigentes de otros usuarios
      var bloqueosActivosDemo = leerBloqueosActivosDemo();
      var bloqueoHorarioOtro = bloqueosActivosDemo.find(function (b) {
        return b.token_sesion !== myLockToken &&
          b.fecha_uso === fechaUso &&
          horariosSeEmpalman(b.hora_entrada, b.hora_salida, horaEntrada, horaSalida);
      });
      if (bloqueoHorarioOtro) {
        return {
          ok: false,
          reservacion: null,
          mensaje: 'Este horario está siendo completado por otro alumno en este momento.'
        };
      }

      var bloqueadosDemo = calcularBloqueosOtros(bloqueosActivosDemo, myLockToken);

      // Validar stock suficiente de materiales considerando otros bloqueos temporales (enteros)
      for (var i = 0; i < materialesReq.length; i += 1) {
        var req = materialesReq[i];
        var item = db.almacen.find(function (a) { return Number(a.id_item) === req.id_item && a.activo; });
        if (!item) {
          return { ok: false, reservacion: null, mensaje: 'Uno de los materiales seleccionados ya no está disponible en almacén.' };
        }
        var dispBase = toStorageInt(item.existencia);
        var bloqueadoOtro = bloqueadosDemo[req.id_item] || 0;
        var dispEfectivo = Math.max(0, dispBase - bloqueadoOtro);
        if (req.cantidad <= 0 || dispEfectivo < req.cantidad) {
          return {
            ok: false,
            reservacion: null,
            mensaje: bloqueadoOtro > 0
              ? 'Disponibilidad insuficiente para "' + item.nombre + '" porque otro alumno tiene piezas apartadas temporalmente (disponible ahora: ' + formatQty(dispEfectivo) + ' ' + item.unidad + ').'
              : 'Existencia insuficiente para "' + item.nombre + '" (disponible: ' + formatQty(dispEfectivo) + ' ' + item.unidad + ').'
          };
        }
      }

      var ahoraISO = new Date().toISOString();
      var nuevoId = nextId(db.reservaciones, 'id_reservacion');
      var folio = generarFolio(fechaUso, db.reservaciones);
      var token = generarTokenAprobacion();

      var nuevaRes = {
        id_reservacion: nuevoId,
        folio: folio,
        id_alumno: idAlumno,
        fecha_uso: fechaUso,
        hora_entrada: horaEntrada,
        hora_salida: horaSalida,
        estado: 'pendiente',
        token_aprobacion: token,
        comentario_resolucion: null,
        resuelto_por: null,
        creado_en: ahoraISO,
        actualizado_en: ahoraISO
      };
      db.reservaciones.push(nuevaRes);

      materialesReq.forEach(function (reqItem) {
        db.reservacion_materiales.push({
          id_detalle: nextId(db.reservacion_materiales, 'id_detalle'),
          id_reservacion: nuevoId,
          id_item: reqItem.id_item,
          cantidad: toStorageInt(reqItem.cantidad)
        });
      });

      registrarBitacoraDemo(db, {
        id_usuario: idAlumno,
        id_reservacion: nuevoId,
        accion: 'crear_solicitud',
        detalle: 'Solicitud ' + folio + ' creada para ' + fechaUso + ' (' + horaEntrada + '-' + horaSalida + ').'
      });

      saveDemoDB(db);
      await liberarBloqueo(myLockToken);

      var enriquecida = enriquecerReservaciones(
        [nuevaRes],
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      )[0];

      var payloadWebhook = {
        action: 'nueva_solicitud',
        folio: enriquecida.folio,
        token_aprobacion: enriquecida.token_aprobacion,
        alumno: {
          nombre: enriquecida.alumno.nombre,
          matricula: enriquecida.alumno.matricula || '',
          correo: enriquecida.alumno.correo
        },
        fecha_uso: enriquecida.fecha_uso,
        hora_entrada: enriquecida.hora_entrada,
        hora_salida: enriquecida.hora_salida,
        materiales: enriquecida.materiales.map(function (m) {
          return {
            nombre: m.nombre,
            tipo: m.tipo,
            cantidad: toStorageInt(m.cantidad),
            unidad: m.unidad
          };
        })
      };

      await dispararWebhookAppsScript(payloadWebhook, { id_reservacion: nuevoId }, db, true);

      return {
        ok: true,
        reservacion: enriquecida,
        mensaje: 'Solicitud enviada correctamente. Folio: ' + folio + '.'
      };
    }

    // Modo Supabase
    try {
      var sb = getSupabaseClient();

      var checks = await Promise.all([
        sb.from('usuarios').select('id_usuario, nombre, correo, matricula, activo').eq('id_usuario', idAlumno).limit(1),
        sb.from('horarios_apertura').select('*').eq('dia_semana', diaSemana).eq('activo', true),
        sb.from('reservaciones').select('id_reservacion, hora_entrada, hora_salida, estado').eq('fecha_uso', fechaUso).in('estado', ['autorizada', 'pendiente']),
        sb.from('almacen').select('*').eq('activo', true),
        getBloqueosActivos()
      ]);

      var alumnoSupa = checks[0].data && checks[0].data[0];
      if (!alumnoSupa || !alumnoSupa.activo) {
        return { ok: false, reservacion: null, mensaje: 'El usuario solicitante no existe o está inactivo.' };
      }

      var horariosDia = checks[1].data || [];
      var aperturaOk = horariosDia.some(function (h) {
        return normalizeTime(h.hora_apertura) <= horaEntrada && normalizeTime(h.hora_cierre) >= horaSalida;
      });
      if (!aperturaOk) {
        return { ok: false, reservacion: null, mensaje: 'El taller no cuenta con horario de apertura activo en esa fecha y franja.' };
      }

      var ocupadasDia = checks[2].data || [];
      var empalmeSupa = ocupadasDia.some(function (r) {
        return horariosSeEmpalman(r.hora_entrada, r.hora_salida, horaEntrada, horaSalida);
      });
      if (empalmeSupa) {
        return { ok: false, reservacion: null, mensaje: 'El horario seleccionado ya tiene una reservación registrada o pendiente de aprobación.' };
      }

      var bloqueosSupa = checks[4] || [];
      var bloqueoHorarioSupa = bloqueosSupa.find(function (b) {
        return b.token_sesion !== myLockToken &&
          b.fecha_uso === fechaUso &&
          horariosSeEmpalman(b.hora_entrada, b.hora_salida, horaEntrada, horaSalida);
      });
      if (bloqueoHorarioSupa) {
        return {
          ok: false,
          reservacion: null,
          mensaje: 'Este horario está siendo completado por otro alumno en este momento.'
        };
      }

      var bloqueadosSupa = calcularBloqueosOtros(bloqueosSupa, myLockToken);
      var almacenSupa = checks[3].data || [];
      for (var k = 0; k < materialesReq.length; k += 1) {
        var mReq = materialesReq[k];
        var itemSupa = almacenSupa.find(function (a) { return Number(a.id_item) === mReq.id_item; });
        if (!itemSupa) {
          return { ok: false, reservacion: null, mensaje: 'Uno de los materiales seleccionados no está activo en almacén.' };
        }
        var dispSupaBase = toStorageInt(itemSupa.existencia);
        var bloqueadoOtroSupa = bloqueadosSupa[mReq.id_item] || 0;
        var dispSupaEfectivo = Math.max(0, dispSupaBase - bloqueadoOtroSupa);
        if (mReq.cantidad <= 0 || dispSupaEfectivo < mReq.cantidad) {
          return {
            ok: false,
            reservacion: null,
            mensaje: bloqueadoOtroSupa > 0
              ? 'Disponibilidad insuficiente para "' + itemSupa.nombre + '" porque otro alumno tiene piezas apartadas temporalmente (disponible ahora: ' + formatQty(dispSupaEfectivo) + ' ' + itemSupa.unidad + ').'
              : 'Existencia insuficiente para "' + itemSupa.nombre + '" (disponible: ' + formatQty(dispSupaEfectivo) + ' ' + itemSupa.unidad + ').'
          };
        }
      }

      var anio = fechaUso.slice(0, 4);
      var foliosRes = await sb
        .from('reservaciones')
        .select('folio')
        .like('folio', 'TS-' + anio + '-%');

      var folioSupa = generarFolio(fechaUso, foliosRes.data || []);
      var tokenSupa = generarTokenAprobacion();

      var insertRes = await sb
        .from('reservaciones')
        .insert({
          folio: folioSupa,
          id_alumno: idAlumno,
          fecha_uso: fechaUso,
          hora_entrada: horaEntrada,
          hora_salida: horaSalida,
          estado: 'pendiente',
          token_aprobacion: tokenSupa
        })
        .select('*')
        .single();

      if (insertRes.error) {
        throw insertRes.error;
      }

      var creada = insertRes.data;

      if (materialesReq.length) {
        var filasMat = materialesReq.map(function (m) {
          return {
            id_reservacion: creada.id_reservacion,
            id_item: m.id_item,
            cantidad: toStorageInt(m.cantidad)
          };
        });
        var matInsert = await sb.from('reservacion_materiales').insert(filasMat);
        if (matInsert.error) {
          throw matInsert.error;
        }
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: idAlumno,
        id_reservacion: creada.id_reservacion,
        accion: 'crear_solicitud',
        detalle: 'Solicitud ' + folioSupa + ' creada para ' + fechaUso + ' (' + horaEntrada + '-' + horaSalida + ').'
      });

      await liberarBloqueo(myLockToken);

      var enriquecidaSupa = (await cargarReservacionesEnriquecidasSupabase(sb, [creada]))[0];

      var payloadSupa = {
        action: 'nueva_solicitud',
        folio: enriquecidaSupa.folio,
        token_aprobacion: enriquecidaSupa.token_aprobacion,
        alumno: {
          nombre: enriquecidaSupa.alumno.nombre,
          matricula: enriquecidaSupa.alumno.matricula || '',
          correo: enriquecidaSupa.alumno.correo
        },
        fecha_uso: enriquecidaSupa.fecha_uso,
        hora_entrada: enriquecidaSupa.hora_entrada,
        hora_salida: enriquecidaSupa.hora_salida,
        materiales: enriquecidaSupa.materiales.map(function (m) {
          return {
            nombre: m.nombre,
            tipo: m.tipo,
            cantidad: toStorageInt(m.cantidad),
            unidad: m.unidad
          };
        })
      };

      await dispararWebhookAppsScript(payloadSupa, { id_reservacion: creada.id_reservacion }, sb, false);

      return {
        ok: true,
        reservacion: enriquecidaSupa,
        mensaje: 'Solicitud enviada correctamente. Folio: ' + folioSupa + '.'
      };
    } catch (error) {
      return {
        ok: false,
        reservacion: null,
        mensaje: 'No se pudo registrar la solicitud: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Devuelve todas las solicitudes de un alumno con materiales y asistencia.
   */
  async function getMisSolicitudes(idAlumno) {
    var alumnoId = Number(idAlumno);
    if (!alumnoId || isNaN(alumnoId)) {
      return [];
    }

    if (isDemoMode()) {
      var db = loadDemoDB();
      var mias = db.reservaciones.filter(function (r) {
        return Number(r.id_alumno) === alumnoId;
      });
      return enriquecerReservaciones(
        mias,
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      ).sort(function (a, b) {
        return String(b.creado_en || '').localeCompare(String(a.creado_en || '')) ||
          (b.id_reservacion - a.id_reservacion);
      });
    }

    var sb = getSupabaseClient();
    var res = await sb
      .from('reservaciones')
      .select('*')
      .eq('id_alumno', alumnoId)
      .order('creado_en', { ascending: false });

    if (res.error) {
      throw res.error;
    }

    return cargarReservacionesEnriquecidasSupabase(sb, res.data || []);
  }

  /**
   * Cancela una solicitud del alumno únicamente si fecha_actual < fecha_uso.
   * Si la reservación estaba 'autorizada', reintegra las existencias decimales al almacén.
   */
  async function cancelarSolicitud(idReservacion, idAlumno) {
    var resId = Number(idReservacion);
    var alumnoId = Number(idAlumno);
    var hoy = getLocalDate();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var res = db.reservaciones.find(function (r) { return Number(r.id_reservacion) === resId; });

      if (!res) {
        return { ok: false, reservacion: null, mensaje: 'No se encontró la reservación indicada.' };
      }
      if (Number(res.id_alumno) !== alumnoId) {
        return { ok: false, reservacion: null, mensaje: 'No tienes permiso para cancelar esta reservación.' };
      }
      if (res.estado !== 'pendiente' && res.estado !== 'autorizada') {
        return { ok: false, reservacion: null, mensaje: 'Solo se pueden cancelar solicitudes en estado pendiente o autorizada.' };
      }
      if (!(hoy < res.fecha_uso)) {
        return { ok: false, reservacion: null, mensaje: 'Solo puedes cancelar una reservación antes de la fecha programada de uso.' };
      }

      var estadoAnterior = res.estado;
      var ahoraISO = new Date().toISOString();

      if (estadoAnterior === 'autorizada') {
        var detalles = db.reservacion_materiales.filter(function (d) {
          return Number(d.id_reservacion) === resId;
        });
        detalles.forEach(function (det) {
          var item = db.almacen.find(function (a) { return Number(a.id_item) === Number(det.id_item); });
          if (item) {
            item.existencia = toStorageInt(Number(item.existencia) + Number(det.cantidad));
            item.actualizado_en = ahoraISO;
          }
        });
      }

      res.estado = 'cancelada';
      res.actualizado_en = ahoraISO;

      registrarBitacoraDemo(db, {
        id_usuario: alumnoId,
        id_reservacion: resId,
        accion: 'cancelar_solicitud',
        detalle: 'Solicitud ' + res.folio + ' cancelada por el alumno' +
          (estadoAnterior === 'autorizada' ? ' (materiales reintegrados al almacén).' : '.')
      });

      saveDemoDB(db);

      var enriquecida = enriquecerReservaciones(
        [res],
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      )[0];

      return {
        ok: true,
        reservacion: enriquecida,
        mensaje: 'Reservación ' + res.folio + ' cancelada correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var found = await sb
        .from('reservaciones')
        .select('*')
        .eq('id_reservacion', resId)
        .limit(1);

      if (found.error) {
        throw found.error;
      }

      var rSupa = found.data && found.data[0];
      if (!rSupa) {
        return { ok: false, reservacion: null, mensaje: 'No se encontró la reservación indicada.' };
      }
      if (Number(rSupa.id_alumno) !== alumnoId) {
        return { ok: false, reservacion: null, mensaje: 'No tienes permiso para cancelar esta reservación.' };
      }
      if (rSupa.estado !== 'pendiente' && rSupa.estado !== 'autorizada') {
        return { ok: false, reservacion: null, mensaje: 'Solo se pueden cancelar solicitudes en estado pendiente o autorizada.' };
      }
      if (!(hoy < rSupa.fecha_uso)) {
        return { ok: false, reservacion: null, mensaje: 'Solo puedes cancelar una reservación antes de la fecha programada de uso.' };
      }

      var ahora = new Date().toISOString();
      var prevEstado = rSupa.estado;

      if (prevEstado === 'autorizada') {
        var matRes = await sb
          .from('reservacion_materiales')
          .select('id_item, cantidad')
          .eq('id_reservacion', resId);

        var mats = matRes.data || [];
        for (var i = 0; i < mats.length; i += 1) {
          var itemCur = await sb
            .from('almacen')
            .select('id_item, existencia')
            .eq('id_item', mats[i].id_item)
            .single();
          if (itemCur.data) {
            await sb
              .from('almacen')
              .update({
                existencia: toStorageInt(Number(itemCur.data.existencia) + Number(mats[i].cantidad)),
                actualizado_en: ahora
              })
              .eq('id_item', mats[i].id_item);
          }
        }
      }

      var upd = await sb
        .from('reservaciones')
        .update({ estado: 'cancelada', actualizado_en: ahora })
        .eq('id_reservacion', resId)
        .select('*')
        .single();

      if (upd.error) {
        throw upd.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: alumnoId,
        id_reservacion: resId,
        accion: 'cancelar_solicitud',
        detalle: 'Solicitud ' + rSupa.folio + ' cancelada por el alumno' +
          (prevEstado === 'autorizada' ? ' (materiales reintegrados al almacén).' : '.')
      });

      var enriquecidaSupa = (await cargarReservacionesEnriquecidasSupabase(sb, [upd.data]))[0];
      return {
        ok: true,
        reservacion: enriquecidaSupa,
        mensaje: 'Reservación ' + rSupa.folio + ' cancelada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        reservacion: null,
        mensaje: 'No se pudo cancelar la reservación: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Lista todas las solicitudes para el panel de administración/maestro.
   */
  async function getSolicitudesAdmin(filtroEstado) {
    var estado = typeof filtroEstado === 'string' ? filtroEstado.trim().toLowerCase() : '';
    var filtrar = Boolean(estado) && estado !== 'todas' && estado !== 'all';

    if (isDemoMode()) {
      var db = loadDemoDB();
      var lista = db.reservaciones.filter(function (r) {
        return !filtrar || r.estado === estado;
      });
      return enriquecerReservaciones(
        lista,
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      ).sort(function (a, b) {
        return String(b.creado_en || '').localeCompare(String(a.creado_en || '')) ||
          (b.id_reservacion - a.id_reservacion);
      });
    }

    var sb = getSupabaseClient();
    var query = sb
      .from('reservaciones')
      .select('*')
      .order('creado_en', { ascending: false });

    if (filtrar) {
      query = query.eq('estado', estado);
    }

    var res = await query;
    if (res.error) {
      throw res.error;
    }

    return cargarReservacionesEnriquecidasSupabase(sb, res.data || []);
  }

  /**
   * Aprueba ('autorizada') o rechaza ('rechazada') una solicitud pendiente.
   * Al aprobar valida no empalme con otra autorizada, valida stock suficiente y descuenta almacén (soporte decimal).
   */
  async function resolverSolicitud(datos) {
    var idReservacion = Number(datos && datos.id_reservacion);
    var nuevoEstado = String((datos && datos.nuevo_estado) || '').trim().toLowerCase();
    var comentario = typeof (datos && datos.comentario) === 'string' ? datos.comentario.trim() : '';
    var idActor = getActorActualId(datos && datos.id_actor);

    if (nuevoEstado !== 'autorizada' && nuevoEstado !== 'rechazada') {
      return { ok: false, reservacion: null, mensaje: 'Estado de resolución no válido.' };
    }

    if (isDemoMode()) {
      var db = loadDemoDB();
      var res = db.reservaciones.find(function (r) { return Number(r.id_reservacion) === idReservacion; });

      if (!res) {
        return { ok: false, reservacion: null, mensaje: 'No se encontró la solicitud indicada.' };
      }
      if (res.estado !== 'pendiente') {
        return {
          ok: false,
          reservacion: null,
          mensaje: 'La solicitud ' + res.folio + ' ya fue procesada (estado actual: ' + res.estado + ').'
        };
      }

      var ahoraISO = new Date().toISOString();
      var detalles = db.reservacion_materiales.filter(function (d) {
        return Number(d.id_reservacion) === idReservacion;
      });

      if (nuevoEstado === 'autorizada') {
        var empalme = db.reservaciones.find(function (otra) {
          return Number(otra.id_reservacion) !== idReservacion &&
            otra.fecha_uso === res.fecha_uso &&
            otra.estado === 'autorizada' &&
            horariosSeEmpalman(otra.hora_entrada, otra.hora_salida, res.hora_entrada, res.hora_salida);
        });
        if (empalme) {
          return {
            ok: false,
            reservacion: null,
            mensaje: 'Conflicto de horario: ya existe una reservación autorizada (' + empalme.folio + ') en ese horario.'
          };
        }

        for (var i = 0; i < detalles.length; i += 1) {
          var det = detalles[i];
          var cantDet = toStorageInt(det.cantidad);
          var item = db.almacen.find(function (a) { return Number(a.id_item) === Number(det.id_item); });
          if (!item || !item.activo) {
            return {
              ok: false,
              reservacion: null,
              mensaje: 'No se puede autorizar: un material solicitado ya no está activo en almacén.'
            };
          }
          var existItem = toStorageInt(item.existencia);
          if (existItem < cantDet) {
            return {
              ok: false,
              reservacion: null,
              mensaje: 'Existencia insuficiente para "' + item.nombre + '" (solicitado: ' + formatQty(cantDet) + ', disponible: ' + formatQty(existItem) + ').'
            };
          }
        }

        detalles.forEach(function (detItem) {
          var itemAlm = db.almacen.find(function (a) { return Number(a.id_item) === Number(detItem.id_item); });
          if (itemAlm) {
            var nuevaExist = toStorageInt(itemAlm.existencia) - toStorageInt(detItem.cantidad);
            itemAlm.existencia = nuevaExist < 0 ? 0 : nuevaExist;
            itemAlm.actualizado_en = ahoraISO;
          }
        });
      }

      res.estado = nuevoEstado;
      res.comentario_resolucion = comentario || null;
      res.resuelto_por = idActor;
      res.actualizado_en = ahoraISO;

      registrarBitacoraDemo(db, {
        id_usuario: idActor,
        id_reservacion: idReservacion,
        accion: nuevoEstado === 'autorizada' ? 'autorizar_solicitud' : 'rechazar_solicitud',
        detalle: 'Solicitud ' + res.folio + ' marcada como ' + nuevoEstado +
          (comentario ? '. Comentario: ' + comentario : '.')
      });

      saveDemoDB(db);

      var enriquecida = enriquecerReservaciones(
        [res],
        db.usuarios,
        db.reservacion_materiales,
        db.almacen,
        db.asistencias
      )[0];

      var payloadResolucion = {
        action: 'notificar_resolucion',
        folio: enriquecida.folio,
        nuevo_estado: nuevoEstado,
        comentario: comentario,
        alumno: {
          nombre: enriquecida.alumno.nombre,
          correo: enriquecida.alumno.correo
        },
        fecha_uso: enriquecida.fecha_uso,
        hora_entrada: enriquecida.hora_entrada,
        hora_salida: enriquecida.hora_salida,
        materiales: enriquecida.materiales.map(function (m) {
          return {
            nombre: m.nombre,
            tipo: m.tipo,
            cantidad: toStorageInt(m.cantidad),
            unidad: m.unidad
          };
        })
      };

      await dispararWebhookAppsScript(payloadResolucion, { id_reservacion: idReservacion }, db, true);

      return {
        ok: true,
        reservacion: enriquecida,
        mensaje: nuevoEstado === 'autorizada'
          ? 'Solicitud ' + res.folio + ' autorizada y existencias descontadas del almacén.'
          : 'Solicitud ' + res.folio + ' rechazada correctamente.'
      };
    }

    // Modo Supabase
    try {
      var sb = getSupabaseClient();
      var resQuery = await sb
        .from('reservaciones')
        .select('*')
        .eq('id_reservacion', idReservacion)
        .limit(1);

      if (resQuery.error) {
        throw resQuery.error;
      }

      var rSupa = resQuery.data && resQuery.data[0];
      if (!rSupa) {
        return { ok: false, reservacion: null, mensaje: 'No se encontró la solicitud indicada.' };
      }
      if (rSupa.estado !== 'pendiente') {
        return {
          ok: false,
          reservacion: null,
          mensaje: 'La solicitud ' + rSupa.folio + ' ya fue procesada (estado actual: ' + rSupa.estado + ').'
        };
      }

      var ahoraSupa = new Date().toISOString();

      if (nuevoEstado === 'autorizada') {
        var autorizadasMismoDia = await sb
          .from('reservaciones')
          .select('id_reservacion, folio, hora_entrada, hora_salida')
          .eq('fecha_uso', rSupa.fecha_uso)
          .eq('estado', 'autorizada')
          .neq('id_reservacion', idReservacion);

        if (autorizadasMismoDia.error) {
          throw autorizadasMismoDia.error;
        }

        var conflicto = (autorizadasMismoDia.data || []).find(function (otra) {
          return horariosSeEmpalman(otra.hora_entrada, otra.hora_salida, rSupa.hora_entrada, rSupa.hora_salida);
        });
        if (conflicto) {
          return {
            ok: false,
            reservacion: null,
            mensaje: 'Conflicto de horario: ya existe una reservación autorizada (' + conflicto.folio + ') en ese horario.'
          };
        }

        var matRes = await sb
          .from('reservacion_materiales')
          .select('id_item, cantidad')
          .eq('id_reservacion', idReservacion);

        if (matRes.error) {
          throw matRes.error;
        }

        var detSupa = matRes.data || [];
        var itemsActuales = [];
        if (detSupa.length) {
          var idsItems = detSupa.map(function (d) { return d.id_item; });
          var almRes = await sb
            .from('almacen')
            .select('id_item, nombre, existencia, activo')
            .in('id_item', idsItems);
          if (almRes.error) {
            throw almRes.error;
          }
          itemsActuales = almRes.data || [];

          for (var j = 0; j < detSupa.length; j += 1) {
            var dItem = detSupa[j];
            var cantSupa = toStorageInt(dItem.cantidad);
            var foundItem = itemsActuales.find(function (a) { return Number(a.id_item) === Number(dItem.id_item); });
            if (!foundItem || !foundItem.activo) {
              return { ok: false, reservacion: null, mensaje: 'Uno de los materiales solicitados ya no está activo en almacén.' };
            }
            var dispItem = toStorageInt(foundItem.existencia);
            if (dispItem < cantSupa) {
              return {
                ok: false,
                reservacion: null,
                mensaje: 'Existencia insuficiente para "' + foundItem.nombre + '" (solicitado: ' + formatQty(cantSupa) + ', disponible: ' + formatQty(dispItem) + ').'
              };
            }
          }

          for (var m = 0; m < detSupa.length; m += 1) {
            var dDesc = detSupa[m];
            var itemDesc = itemsActuales.find(function (a) { return Number(a.id_item) === Number(dDesc.id_item); });
            var restante = toStorageInt(itemDesc.existencia) - toStorageInt(dDesc.cantidad);
            var descRes = await sb
              .from('almacen')
              .update({
                existencia: restante < 0 ? 0 : restante,
                actualizado_en: ahoraSupa
              })
              .eq('id_item', dDesc.id_item);
            if (descRes.error) {
              throw descRes.error;
            }
          }
        }
      }

      var updRes = await sb
        .from('reservaciones')
        .update({
          estado: nuevoEstado,
          comentario_resolucion: comentario || null,
          resuelto_por: idActor,
          actualizado_en: ahoraSupa
        })
        .eq('id_reservacion', idReservacion)
        .select('*')
        .single();

      if (updRes.error) {
        throw updRes.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: idActor,
        id_reservacion: idReservacion,
        accion: nuevoEstado === 'autorizada' ? 'autorizar_solicitud' : 'rechazar_solicitud',
        detalle: 'Solicitud ' + rSupa.folio + ' marcada como ' + nuevoEstado +
          (comentario ? '. Comentario: ' + comentario : '.')
      });

      var enriquecidaSupa = (await cargarReservacionesEnriquecidasSupabase(sb, [updRes.data]))[0];

      var payloadSupa = {
        action: 'notificar_resolucion',
        folio: enriquecidaSupa.folio,
        nuevo_estado: nuevoEstado,
        comentario: comentario,
        alumno: {
          nombre: enriquecidaSupa.alumno.nombre,
          correo: enriquecidaSupa.alumno.correo
        },
        fecha_uso: enriquecidaSupa.fecha_uso,
        hora_entrada: enriquecidaSupa.hora_entrada,
        hora_salida: enriquecidaSupa.hora_salida,
        materiales: enriquecidaSupa.materiales.map(function (mat) {
          return {
            nombre: mat.nombre,
            tipo: mat.tipo,
            cantidad: toStorageInt(mat.cantidad),
            unidad: mat.unidad
          };
        })
      };

      await dispararWebhookAppsScript(payloadSupa, { id_reservacion: idReservacion }, sb, false);

      return {
        ok: true,
        reservacion: enriquecidaSupa,
        mensaje: nuevoEstado === 'autorizada'
          ? 'Solicitud ' + rSupa.folio + ' autorizada y existencias descontadas del almacén.'
          : 'Solicitud ' + rSupa.folio + ' rechazada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        reservacion: null,
        mensaje: 'No se pudo resolver la solicitud: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Crea o actualiza una franja de horario de apertura.
   */
  async function guardarHorario(horario) {
    var idHorario = horario && horario.id_horario ? Number(horario.id_horario) : null;
    var diaSemana = Number(horario && horario.dia_semana);
    var horaApertura = normalizeTime(horario && horario.hora_apertura);
    var horaCierre = normalizeTime(horario && horario.hora_cierre);
    var activo = horario && horario.activo !== undefined ? Boolean(horario.activo) : true;
    var idActor = getActorActualId(horario && horario.id_actor);

    if (isNaN(diaSemana) || diaSemana < 1 || diaSemana > 7) {
      return { ok: false, horario: null, mensaje: 'Selecciona un día de la semana válido (Lunes a Domingo).' };
    }
    if (!horaApertura || !horaCierre || horaCierre <= horaApertura) {
      return { ok: false, horario: null, mensaje: 'La hora de cierre debe ser posterior a la hora de apertura.' };
    }

    var nombreDia = (window.TallerDataUtils && window.TallerDataUtils.DIAS_SEMANA[diaSemana]) || ('Día ' + diaSemana);

    if (isDemoMode()) {
      var db = loadDemoDB();
      var registro;

      if (idHorario) {
        registro = db.horarios_apertura.find(function (h) { return Number(h.id_horario) === idHorario; });
        if (!registro) {
          return { ok: false, horario: null, mensaje: 'No se encontró la franja horaria a editar.' };
        }
        registro.dia_semana = diaSemana;
        registro.hora_apertura = horaApertura;
        registro.hora_cierre = horaCierre;
        registro.activo = activo;
      } else {
        registro = {
          id_horario: nextId(db.horarios_apertura, 'id_horario'),
          dia_semana: diaSemana,
          hora_apertura: horaApertura,
          hora_cierre: horaCierre,
          activo: activo
        };
        db.horarios_apertura.push(registro);
      }

      registrarBitacoraDemo(db, {
        id_usuario: idActor,
        accion: idHorario ? 'actualizar_horario' : 'crear_horario',
        detalle: nombreDia + ' ' + horaApertura + '-' + horaCierre + ' (' + (activo ? 'activo' : 'inactivo') + ').'
      });

      saveDemoDB(db);

      return {
        ok: true,
        horario: clonarDatos(registro),
        mensaje: idHorario ? 'Franja horaria actualizada correctamente.' : 'Nueva franja horaria agregada correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var payload = {
        dia_semana: diaSemana,
        hora_apertura: horaApertura,
        hora_cierre: horaCierre,
        activo: activo
      };

      var resp = idHorario
        ? await sb.from('horarios_apertura').update(payload).eq('id_horario', idHorario).select('*').single()
        : await sb.from('horarios_apertura').insert(payload).select('*').single();

      if (resp.error) {
        throw resp.error;
      }

      var guardado = {
        id_horario: Number(resp.data.id_horario),
        dia_semana: Number(resp.data.dia_semana),
        hora_apertura: normalizeTime(resp.data.hora_apertura),
        hora_cierre: normalizeTime(resp.data.hora_cierre),
        activo: Boolean(resp.data.activo)
      };

      await registrarBitacoraSupabase(sb, {
        id_usuario: idActor,
        accion: idHorario ? 'actualizar_horario' : 'crear_horario',
        detalle: nombreDia + ' ' + horaApertura + '-' + horaCierre + ' (' + (activo ? 'activo' : 'inactivo') + ').'
      });

      return {
        ok: true,
        horario: guardado,
        mensaje: idHorario ? 'Franja horaria actualizada correctamente.' : 'Nueva franja horaria agregada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        horario: null,
        mensaje: 'No se pudo guardar el horario: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Activa o desactiva una franja de horario de apertura.
   */
  async function toggleHorario(idHorario, activo) {
    var id = Number(idHorario);
    var nuevoActivo = Boolean(activo);
    var idActor = getActorActualId();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var franja = db.horarios_apertura.find(function (h) { return Number(h.id_horario) === id; });
      if (!franja) {
        return { ok: false, horario: null, mensaje: 'No se encontró la franja horaria.' };
      }

      franja.activo = nuevoActivo;
      var nombreDia = (window.TallerDataUtils && window.TallerDataUtils.DIAS_SEMANA[franja.dia_semana]) || ('Día ' + franja.dia_semana);

      registrarBitacoraDemo(db, {
        id_usuario: idActor,
        accion: nuevoActivo ? 'activar_horario' : 'desactivar_horario',
        detalle: nombreDia + ' ' + franja.hora_apertura + '-' + franja.hora_cierre + ' marcada como ' + (nuevoActivo ? 'activa' : 'inactiva') + '.'
      });

      saveDemoDB(db);
      return {
        ok: true,
        horario: clonarDatos(franja),
        mensaje: 'Franja horaria ' + (nuevoActivo ? 'activada' : 'desactivada') + ' correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var resp = await sb
        .from('horarios_apertura')
        .update({ activo: nuevoActivo })
        .eq('id_horario', id)
        .select('*')
        .single();

      if (resp.error) {
        throw resp.error;
      }

      var h = {
        id_horario: Number(resp.data.id_horario),
        dia_semana: Number(resp.data.dia_semana),
        hora_apertura: normalizeTime(resp.data.hora_apertura),
        hora_cierre: normalizeTime(resp.data.hora_cierre),
        activo: Boolean(resp.data.activo)
      };

      var diaTxt = (window.TallerDataUtils && window.TallerDataUtils.DIAS_SEMANA[h.dia_semana]) || ('Día ' + h.dia_semana);
      await registrarBitacoraSupabase(sb, {
        id_usuario: idActor,
        accion: nuevoActivo ? 'activar_horario' : 'desactivar_horario',
        detalle: diaTxt + ' ' + h.hora_apertura + '-' + h.hora_cierre + ' marcada como ' + (nuevoActivo ? 'activa' : 'inactiva') + '.'
      });

      return {
        ok: true,
        horario: h,
        mensaje: 'Franja horaria ' + (nuevoActivo ? 'activada' : 'desactivada') + ' correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        horario: null,
        mensaje: 'No se pudo actualizar el estado del horario: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Crea o actualiza un ítem del almacén (herramienta, consumible o epp) con números enteros estrictos.
   */
  async function guardarItemAlmacen(item) {
    var idItem = item && item.id_item ? Number(item.id_item) : null;
    var nombre = String((item && item.nombre) || '').trim();
    var tipo = String((item && item.tipo) || '').trim().toLowerCase();
    var subcategoria = normalizarTextoOpcional(item && item.subcategoria, 80);
    var unidad = String((item && item.unidad) || '').trim();
    var existencia = parseStrictNonNegInt(item && item.existencia);
    var hasStockMax = item && item.stock_maximo !== undefined && item.stock_maximo !== null && item.stock_maximo !== '';
    var stockMaximo = hasStockMax ? parseStrictNonNegInt(item.stock_maximo) : null;
    var hasDescripcion = Boolean(item && Object.prototype.hasOwnProperty.call(item, 'descripcion'));
    var descripcion = hasDescripcion ? normalizarTextoOpcional(item.descripcion, 300) : undefined;
    var observaciones = normalizarTextoOpcional(item && item.observaciones, 300);
    var activo = item && item.activo !== undefined ? Boolean(item.activo) : true;
    var idActor = getActorActualId(item && item.id_actor);

    if (!nombre) {
      return { ok: false, item: null, mensaje: 'El nombre del artículo es obligatorio.' };
    }
    if (VALID_ITEM_TYPES.indexOf(tipo) === -1) {
      return { ok: false, item: null, mensaje: 'El tipo debe ser "herramienta", "consumible" o "epp".' };
    }
    if (!unidad) {
      return { ok: false, item: null, mensaje: 'Indica la unidad de medida (ej. pza, kg, par, caja, litro).' };
    }
    if (isNaN(existencia) || existencia < 0) {
      return { ok: false, item: null, mensaje: 'La existencia debe ser un número entero mayor o igual a 0.' };
    }
    if (hasStockMax && (isNaN(stockMaximo) || stockMaximo < 0)) {
      return { ok: false, item: null, mensaje: 'El stock máximo debe ser un número entero mayor o igual a 0.' };
    }

    var ahoraISO = new Date().toISOString();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var registro;

      if (idItem) {
        registro = db.almacen.find(function (a) { return Number(a.id_item) === idItem; });
        if (!registro) {
          return { ok: false, item: null, mensaje: 'No se encontró el artículo en el almacén.' };
        }
        registro.nombre = nombre;
        registro.tipo = tipo;
        registro.subcategoria = subcategoria;
        registro.unidad = unidad;
        registro.existencia = existencia;
        registro.stock_maximo = stockMaximo;
        if (hasDescripcion) {
          registro.descripcion = descripcion;
        }
        registro.observaciones = observaciones;
        registro.activo = activo;
        registro.actualizado_en = ahoraISO;
      } else {
        var newIdItem = nextId(db.almacen, 'id_item');
        registro = {
          id_item: newIdItem,
          nombre: nombre,
          tipo: tipo,
          subcategoria: subcategoria,
          unidad: unidad,
          existencia: existencia,
          stock_maximo: stockMaximo,
          descripcion: hasDescripcion ? descripcion : getDescripcionItem(newIdItem, ''),
          observaciones: observaciones,
          activo: activo,
          actualizado_en: ahoraISO
        };
        db.almacen.push(registro);
      }

      registrarBitacoraDemo(db, {
        id_usuario: idActor,
        id_item: registro.id_item,
        accion: idItem ? 'actualizar_almacen' : 'crear_item_almacen',
        detalle: (idItem ? 'Artículo actualizado: ' : 'Nuevo artículo agregado: ') +
          nombre + ' (' + tipo + ', existencia: ' + formatQty(existencia) + ' ' + unidad + ', ' + (activo ? 'activo' : 'inactivo') + ').'
      });

      saveDemoDB(db);
      return {
        ok: true,
        item: normalizarItemAlmacen(registro),
        mensaje: idItem ? 'Artículo actualizado correctamente.' : 'Artículo agregado al almacén.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var payload = {
        nombre: nombre,
        tipo: tipo,
        subcategoria: subcategoria,
        unidad: unidad,
        existencia: existencia,
        stock_maximo: stockMaximo,
        observaciones: observaciones,
        activo: activo,
        actualizado_en: ahoraISO
      };
      if (hasDescripcion) {
        payload.descripcion = descripcion;
      }

      var resp = idItem
        ? await sb.from('almacen').update(payload).eq('id_item', idItem).select('*').single()
        : await sb.from('almacen').insert(payload).select('*').single();

      if (resp.error && hasDescripcion &&
          /descripcion/i.test(String(resp.error.message || resp.error.details || ''))) {
        delete payload.descripcion;
        resp = idItem
          ? await sb.from('almacen').update(payload).eq('id_item', idItem).select('*').single()
          : await sb.from('almacen').insert(payload).select('*').single();
      }

      if (resp.error) {
        throw resp.error;
      }

      var guardado = normalizarItemAlmacen(resp.data);
      await registrarBitacoraSupabase(sb, {
        id_usuario: idActor,
        id_item: guardado.id_item,
        accion: idItem ? 'actualizar_almacen' : 'crear_item_almacen',
        detalle: (idItem ? 'Artículo actualizado: ' : 'Nuevo artículo agregado: ') +
          nombre + ' (' + tipo + ', existencia: ' + formatQty(existencia) + ' ' + unidad + ', ' + (activo ? 'activo' : 'inactivo') + ').'
      });

      return {
        ok: true,
        item: guardado,
        mensaje: idItem ? 'Artículo actualizado correctamente.' : 'Artículo agregado al almacén.'
      };
    } catch (error) {
      return {
        ok: false,
        item: null,
        mensaje: 'No se pudo guardar el artículo: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Ajusta la existencia de un artículo del almacén validando entero >= 0.
   */
  async function ajustarExistencia(idItem, nuevaExistencia) {
    var id = Number(idItem);
    var cantidad = parseStrictNonNegInt(nuevaExistencia);
    var idActor = getActorActualId();

    if (isNaN(cantidad) || cantidad < 0) {
      return { ok: false, item: null, mensaje: 'La existencia debe ser un número entero mayor o igual a 0.' };
    }
    var ahoraISO = new Date().toISOString();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var item = db.almacen.find(function (a) { return Number(a.id_item) === id; });
      if (!item) {
        return { ok: false, item: null, mensaje: 'No se encontró el artículo en el almacén.' };
      }

      var anterior = toStorageInt(item.existencia);
      item.existencia = cantidad;
      item.actualizado_en = ahoraISO;

      registrarBitacoraDemo(db, {
        id_usuario: idActor,
        id_item: id,
        accion: 'ajustar_existencia',
        detalle: 'Existencia de "' + item.nombre + '" ajustada de ' + formatQty(anterior) + ' a ' + formatQty(cantidad) + ' ' + item.unidad + '.'
      });

      saveDemoDB(db);
      return {
        ok: true,
        item: normalizarItemAlmacen(item),
        mensaje: 'Existencia actualizada a ' + formatQty(cantidad) + ' ' + item.unidad + '.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var prev = await sb
        .from('almacen')
        .select('id_item, nombre, unidad, existencia')
        .eq('id_item', id)
        .single();

      if (prev.error || !prev.data) {
        return { ok: false, item: null, mensaje: 'No se encontró el artículo en el almacén.' };
      }

      var upd = await sb
        .from('almacen')
        .update({ existencia: cantidad, actualizado_en: ahoraISO })
        .eq('id_item', id)
        .select('*')
        .single();

      if (upd.error) {
        throw upd.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: idActor,
        id_item: id,
        accion: 'ajustar_existencia',
        detalle: 'Existencia de "' + prev.data.nombre + '" ajustada de ' + formatQty(prev.data.existencia) + ' a ' + formatQty(cantidad) + ' ' + prev.data.unidad + '.'
      });

      return {
        ok: true,
        item: normalizarItemAlmacen(upd.data),
        mensaje: 'Existencia actualizada a ' + formatQty(cantidad) + ' ' + prev.data.unidad + '.'
      };
    } catch (error) {
      return {
        ok: false,
        item: null,
        mensaje: 'No se pudo ajustar la existencia: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Registra la hora de entrada real de una reservación autorizada.
   */
  async function registrarEntrada(idReservacion, idMaestro) {
    var resId = Number(idReservacion);
    var maestroId = getActorActualId(idMaestro);
    var ahoraISO = new Date().toISOString();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var res = db.reservaciones.find(function (r) { return Number(r.id_reservacion) === resId; });
      if (!res) {
        return { ok: false, asistencia: null, mensaje: 'No se encontró la reservación.' };
      }
      if (res.estado !== 'autorizada') {
        return { ok: false, asistencia: null, mensaje: 'Solo se puede registrar asistencia en reservaciones autorizadas.' };
      }

      var asist = db.asistencias.find(function (a) { return Number(a.id_reservacion) === resId; });
      if (asist) {
        asist.hora_entrada_real = ahoraISO;
        asist.registrado_por = maestroId;
      } else {
        asist = {
          id_asistencia: nextId(db.asistencias, 'id_asistencia'),
          id_reservacion: resId,
          hora_entrada_real: ahoraISO,
          hora_salida_real: null,
          registrado_por: maestroId
        };
        db.asistencias.push(asist);
      }

      registrarBitacoraDemo(db, {
        id_usuario: maestroId,
        id_reservacion: resId,
        accion: 'registrar_entrada',
        detalle: 'Entrada real registrada para la reservación ' + res.folio + '.'
      });

      saveDemoDB(db);
      return {
        ok: true,
        asistencia: clonarDatos(asist),
        mensaje: 'Entrada real registrada correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var resQuery = await sb
        .from('reservaciones')
        .select('id_reservacion, folio, estado')
        .eq('id_reservacion', resId)
        .single();

      if (resQuery.error || !resQuery.data) {
        return { ok: false, asistencia: null, mensaje: 'No se encontró la reservación.' };
      }
      if (resQuery.data.estado !== 'autorizada') {
        return { ok: false, asistencia: null, mensaje: 'Solo se puede registrar asistencia en reservaciones autorizadas.' };
      }

      var existing = await sb
        .from('asistencias')
        .select('*')
        .eq('id_reservacion', resId)
        .limit(1);

      var resp = (existing.data && existing.data.length)
        ? await sb.from('asistencias').update({ hora_entrada_real: ahoraISO, registrado_por: maestroId }).eq('id_reservacion', resId).select('*').single()
        : await sb.from('asistencias').insert({ id_reservacion: resId, hora_entrada_real: ahoraISO, hora_salida_real: null, registrado_por: maestroId }).select('*').single();

      if (resp.error) {
        throw resp.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: maestroId,
        id_reservacion: resId,
        accion: 'registrar_entrada',
        detalle: 'Entrada real registrada para la reservación ' + resQuery.data.folio + '.'
      });

      return {
        ok: true,
        asistencia: resp.data,
        mensaje: 'Entrada real registrada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        asistencia: null,
        mensaje: 'No se pudo registrar la entrada: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Registra la hora de salida real de una reservación autorizada.
   */
  async function registrarSalida(idReservacion, idMaestro) {
    var resId = Number(idReservacion);
    var maestroId = getActorActualId(idMaestro);
    var ahoraISO = new Date().toISOString();

    if (isDemoMode()) {
      var db = loadDemoDB();
      var res = db.reservaciones.find(function (r) { return Number(r.id_reservacion) === resId; });
      if (!res) {
        return { ok: false, asistencia: null, mensaje: 'No se encontró la reservación.' };
      }
      if (res.estado !== 'autorizada') {
        return { ok: false, asistencia: null, mensaje: 'Solo se puede registrar asistencia en reservaciones autorizadas.' };
      }

      var asist = db.asistencias.find(function (a) { return Number(a.id_reservacion) === resId; });
      if (asist) {
        asist.hora_salida_real = ahoraISO;
        asist.registrado_por = maestroId;
      } else {
        asist = {
          id_asistencia: nextId(db.asistencias, 'id_asistencia'),
          id_reservacion: resId,
          hora_entrada_real: null,
          hora_salida_real: ahoraISO,
          registrado_por: maestroId
        };
        db.asistencias.push(asist);
      }

      registrarBitacoraDemo(db, {
        id_usuario: maestroId,
        id_reservacion: resId,
        accion: 'registrar_salida',
        detalle: 'Salida real registrada para la reservación ' + res.folio + '.'
      });

      saveDemoDB(db);
      return {
        ok: true,
        asistencia: clonarDatos(asist),
        mensaje: 'Salida real registrada correctamente.'
      };
    }

    try {
      var sb = getSupabaseClient();
      var resQuery = await sb
        .from('reservaciones')
        .select('id_reservacion, folio, estado')
        .eq('id_reservacion', resId)
        .single();

      if (resQuery.error || !resQuery.data) {
        return { ok: false, asistencia: null, mensaje: 'No se encontró la reservación.' };
      }
      if (resQuery.data.estado !== 'autorizada') {
        return { ok: false, asistencia: null, mensaje: 'Solo se puede registrar asistencia en reservaciones autorizadas.' };
      }

      var existing = await sb
        .from('asistencias')
        .select('*')
        .eq('id_reservacion', resId)
        .limit(1);

      var resp = (existing.data && existing.data.length)
        ? await sb.from('asistencias').update({ hora_salida_real: ahoraISO, registrado_por: maestroId }).eq('id_reservacion', resId).select('*').single()
        : await sb.from('asistencias').insert({ id_reservacion: resId, hora_entrada_real: null, hora_salida_real: ahoraISO, registrado_por: maestroId }).select('*').single();

      if (resp.error) {
        throw resp.error;
      }

      await registrarBitacoraSupabase(sb, {
        id_usuario: maestroId,
        id_reservacion: resId,
        accion: 'registrar_salida',
        detalle: 'Salida real registrada para la reservación ' + resQuery.data.folio + '.'
      });

      return {
        ok: true,
        asistencia: resp.data,
        mensaje: 'Salida real registrada correctamente.'
      };
    } catch (error) {
      return {
        ok: false,
        asistencia: null,
        mensaje: 'No se pudo registrar la salida: ' + (error && error.message ? error.message : 'Error inesperado.')
      };
    }
  }

  /**
   * Devuelve la bitácora de movimientos ordenada de más reciente a más antigua con nombres resueltos.
   */
  async function getBitacora() {
    if (isDemoMode()) {
      var db = loadDemoDB();
      var usuariosMap = {};
      db.usuarios.forEach(function (u) { usuariosMap[Number(u.id_usuario)] = u.nombre; });
      var resMap = {};
      db.reservaciones.forEach(function (r) { resMap[Number(r.id_reservacion)] = r.folio; });
      var itemMap = {};
      db.almacen.forEach(function (a) { itemMap[Number(a.id_item)] = a.nombre; });

      return db.bitacora_movimientos
        .map(function (b) {
          return {
            id_movimiento: Number(b.id_movimiento),
            id_usuario: b.id_usuario ? Number(b.id_usuario) : null,
            usuario_nombre: b.id_usuario ? (usuariosMap[Number(b.id_usuario)] || ('Usuario #' + b.id_usuario)) : 'Sistema',
            id_reservacion: b.id_reservacion ? Number(b.id_reservacion) : null,
            reservacion_folio: b.id_reservacion ? (resMap[Number(b.id_reservacion)] || null) : null,
            id_item: b.id_item ? Number(b.id_item) : null,
            item_nombre: b.id_item ? (itemMap[Number(b.id_item)] || null) : null,
            accion: b.accion,
            detalle: b.detalle || '',
            creado_en: b.creado_en
          };
        })
        .sort(function (a, b) {
          return String(b.creado_en || '').localeCompare(String(a.creado_en || '')) ||
            (b.id_movimiento - a.id_movimiento);
        });
    }

    var sb = getSupabaseClient();
    var resBit = await sb
      .from('bitacora_movimientos')
      .select('*')
      .order('creado_en', { ascending: false })
      .limit(250);

    if (resBit.error) {
      throw resBit.error;
    }

    var movimientos = resBit.data || [];
    if (!movimientos.length) {
      return [];
    }

    var lookups = await Promise.all([
      sb.from('usuarios').select('id_usuario, nombre'),
      sb.from('reservaciones').select('id_reservacion, folio'),
      sb.from('almacen').select('id_item, nombre')
    ]);

    var uMap = {};
    ((lookups[0] && lookups[0].data) || []).forEach(function (u) { uMap[Number(u.id_usuario)] = u.nombre; });
    var rMap = {};
    ((lookups[1] && lookups[1].data) || []).forEach(function (r) { rMap[Number(r.id_reservacion)] = r.folio; });
    var iMap = {};
    ((lookups[2] && lookups[2].data) || []).forEach(function (a) { iMap[Number(a.id_item)] = a.nombre; });

    return movimientos.map(function (b) {
      return {
        id_movimiento: Number(b.id_movimiento),
        id_usuario: b.id_usuario ? Number(b.id_usuario) : null,
        usuario_nombre: b.id_usuario ? (uMap[Number(b.id_usuario)] || ('Usuario #' + b.id_usuario)) : 'Sistema',
        id_reservacion: b.id_reservacion ? Number(b.id_reservacion) : null,
        reservacion_folio: b.id_reservacion ? (rMap[Number(b.id_reservacion)] || null) : null,
        id_item: b.id_item ? Number(b.id_item) : null,
        item_nombre: b.id_item ? (iMap[Number(b.id_item)] || null) : null,
        accion: b.accion,
        detalle: b.detalle || '',
        creado_en: b.creado_en
      };
    });
  }

  function escaparCeldaCSV(valor) {
    var texto = valor === null || valor === undefined ? '' : String(valor);
    if (/[",\r\n]/.test(texto)) {
      return '"' + texto.replace(/"/g, '""') + '"';
    }
    return texto;
  }

  function formatearHoraISO(isoStr) {
    if (!isoStr) {
      return '';
    }
    var fecha = new Date(isoStr);
    if (isNaN(fecha.getTime())) {
      return String(isoStr);
    }
    return fecha.toLocaleString('es-MX', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  /**
   * Genera un reporte CSV UTF-8 con BOM de reservaciones dentro del rango [desde, hasta].
   * Conserva cantidades decimales (p. ej. 0.5).
   */
  async function exportarReporteCSV(desde, hasta) {
    var fechaDesde = typeof desde === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(desde.trim()) ? desde.trim() : '';
    var fechaHasta = typeof hasta === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(hasta.trim()) ? hasta.trim() : '';

    var todas = await getSolicitudesAdmin('todas');
    var filtradas = todas.filter(function (r) {
      if (fechaDesde && r.fecha_uso < fechaDesde) {
        return false;
      }
      if (fechaHasta && r.fecha_uso > fechaHasta) {
        return false;
      }
      return true;
    }).sort(function (a, b) {
      return a.fecha_uso.localeCompare(b.fecha_uso) || a.hora_entrada.localeCompare(b.hora_entrada);
    });

    var encabezados = [
      'Folio',
      'Fecha de uso',
      'Hora entrada',
      'Hora salida',
      'Estado',
      'Alumno',
      'Clave',
      'Correo',
      'Materiales',
      'Entrada real',
      'Salida real',
      'Comentario de resolución'
    ];

    var rows = filtradas.map(function (r) {
      var materialesTexto = (r.materiales || []).map(function (m) {
        return m.nombre + ' (' + formatQty(m.cantidad) + ' ' + m.unidad + ')';
      }).join('; ');

      return {
        folio: r.folio,
        fecha_uso: r.fecha_uso,
        hora_entrada: r.hora_entrada,
        hora_salida: r.hora_salida,
        estado: r.estado,
        alumno: r.alumno ? r.alumno.nombre : '',
        matricula: (r.alumno && r.alumno.matricula) || '',
        correo: r.alumno ? r.alumno.correo : '',
        materiales: materialesTexto,
        hora_entrada_real: r.asistencia ? formatearHoraISO(r.asistencia.hora_entrada_real) : '',
        hora_salida_real: r.asistencia ? formatearHoraISO(r.asistencia.hora_salida_real) : '',
        comentario_resolucion: r.comentario_resolucion || ''
      };
    });

    var lineas = [encabezados.map(escaparCeldaCSV).join(',')];
    rows.forEach(function (fila) {
      lineas.push([
        fila.folio,
        fila.fecha_uso,
        fila.hora_entrada,
        fila.hora_salida,
        fila.estado,
        fila.alumno,
        fila.matricula,
        fila.correo,
        fila.materiales,
        fila.hora_entrada_real,
        fila.hora_salida_real,
        fila.comentario_resolucion
      ].map(escaparCeldaCSV).join(','));
    });

    var csv = '\uFEFF' + lineas.join('\r\n');
    var sufijo = (fechaDesde || 'inicio') + '_a_' + (fechaHasta || getLocalDate());
    var filename = 'reporte_taller_soldadura_' + sufijo + '.csv';

    return {
      ok: true,
      filename: filename,
      csv: csv,
      rows: rows,
      total: rows.length
    };
  }

  /**
   * Restablece la base local de demostración a los datos semilla iniciales.
   */
  async function resetDemoData() {
    var fresca = crearSemillaFresca();
    saveDemoDB(fresca);
    window.DEMO_SEED = clonarDatos(fresca);
    return {
      ok: true,
      mensaje: 'Datos de demostración restablecidos correctamente.'
    };
  }

  window.TallerAPI = {
    login: login,
    loginAlumno: loginAlumno,
    getHorariosApertura: getHorariosApertura,
    getReservacionesPorFecha: getReservacionesPorFecha,
    getAlmacen: getAlmacen,
    getSessionLockToken: getSessionLockToken,
    getBloqueosActivos: getBloqueosActivos,
    adquirirORenovarBloqueo: adquirirORenovarBloqueo,
    liberarBloqueo: liberarBloqueo,
    liberarBloqueoSync: liberarBloqueoSync,
    crearSolicitud: crearSolicitud,
    getMisSolicitudes: getMisSolicitudes,
    cancelarSolicitud: cancelarSolicitud,
    getSolicitudesAdmin: getSolicitudesAdmin,
    resolverSolicitud: resolverSolicitud,
    guardarHorario: guardarHorario,
    toggleHorario: toggleHorario,
    guardarItemAlmacen: guardarItemAlmacen,
    ajustarExistencia: ajustarExistencia,
    registrarEntrada: registrarEntrada,
    registrarSalida: registrarSalida,
    getBitacora: getBitacora,
    exportarReporteCSV: exportarReporteCSV,
    resetDemoData: resetDemoData
  };
}());
