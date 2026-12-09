/**
 * Datos semilla y utilidades de fechas para el Sistema de Reservación y Control de Almacén
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * Catálogo real PIAR (50 artículos) alineado 100% con supabase/schema.sql y apps-script/Code.gs.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------------------
   * Respaldo de configuración: si js/config.js no existe (p. ej. despliegue en
   * Netlify sin ese archivo, que está en .gitignore) o le faltan claves, se
   * completa con valores seguros. Regla ÚNICA para todo el sistema:
   * DEMO_MODE es true salvo que esté explícitamente en `false`.
   * ------------------------------------------------------------------------ */
  var CONFIG_DEFAULTS = {
    DEMO_MODE: true,
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    APPS_SCRIPT_URL: '',
    SESSION_TIMEOUT_MIN: 30,
    INSTITUTION_DOMAIN: '@une.edu.mx'
  };
  function hasValidSupabaseCredentials(cfg) {
    var url = String((cfg && cfg.SUPABASE_URL) || '').trim();
    var key = String((cfg && cfg.SUPABASE_ANON_KEY) || '').trim();
    return Boolean(
      url &&
      key &&
      url.indexOf('TU-PROYECTO') === -1 &&
      key.indexOf('TU_ANON_KEY') === -1 &&
      /^https?:\/\//i.test(url)
    );
  }

  /**
   * Regla única de modo demo (compartida por auth.js, api.js, app.js y admin.js).
   * Conecta a Supabase cuando DEMO_MODE === false y existen credenciales válidas;
   * de lo contrario mantiene respaldo seguro en modo demo.
   * @returns {boolean}
   */
  function isDemoMode() {
    var cfg = window.APP_CONFIG;
    if (!cfg || cfg.DEMO_MODE !== false) {
      return true;
    }
    return !hasValidSupabaseCredentials(cfg);
  }

  var cfgPrevia = (window.APP_CONFIG && typeof window.APP_CONFIG === 'object') ? window.APP_CONFIG : {};
  window.APP_CONFIG = Object.assign({}, CONFIG_DEFAULTS, cfgPrevia);
  window.APP_CONFIG.DEMO_MODE = isDemoMode();

  var SEED_VERSION = 'piar-2026-12-r3';
  var SEED_VERSION_ANTERIOR = 'piar-2026-12-r2';
  var SEED_VERSIONES_MIGRABLES = ['piar-2026-12', 'piar-2026-12-r2'];

  var DESCRIPCIONES_ALMACEN = {
    1: 'Equipo para soldadura por electrodo revestido.',
    2: 'Herramienta eléctrica para cortar y desbastar metal.',
    3: 'Retira escoria tras el cordón de soldadura.',
    4: 'Limpia óxido, escoria y salpicaduras metálicas.',
    5: 'Sujeta piezas metálicas en ángulo al soldar.',
    6: 'Fija piezas para cortar, lijar o armar.',
    7: 'Sujeción manual tipo "C" para piezas.',
    8: 'Sujeta uniones metálicas exactas a 90°.',
    9: 'Sujeta y bloquea piezas firmemente sin soltar.',
    10: 'Ajusta y cambia discos en la amoladora.',
    11: 'Corta o desbasta metal en frío.',
    12: 'Corta varillas, pernos y alambre grueso.',
    13: 'Moldes para doblar tubos de acero.',
    14: 'Material de aporte para soldadura SMAW.',
    15: 'Alambre tubular de aporte sin gas.',
    16: 'Repuesto conductor para antorcha MIG/FCAW.',
    17: 'Filtro oscuro de repuesto para caretas.',
    18: 'Discos abrasivos para corte de metal.',
    19: 'Desbasta y pule cordones de soldadura.',
    20: 'Disco grande para cortadora de metal.',
    21: 'Rueda abrasiva para esmeril de banco.',
    22: 'Cepillo giratorio para limpiar y pulir metal.',
    23: 'Perforación precisa en piezas metálicas.',
    24: 'Prepara superficies metálicas antes de pintar.',
    25: 'Protege hierro y acero contra oxidación.',
    26: 'Pintura en spray acabado rojo metálico.',
    27: 'Pintura en spray acabado cromado metálico.',
    28: 'Lubrica, afloja piezas y desplaza humedad.',
    29: 'Protege rostro y ojos con oscurecimiento automático.',
    30: 'Protege rostro y ojos con filtro electrónico.',
    31: 'Protege rostro y vista con filtro fijo.',
    32: 'Escudo manual contra chispas y radiación.',
    33: 'Visor transparente contra chispas al esmerilar.',
    34: 'Protegen manos del calor y chispas.',
    35: 'Protege torso y piernas contra salpicaduras.',
    36: 'Protegen calzado y tobillos de chispas.',
    37: 'Protegen brazos del calor y salpicaduras.',
    38: 'Protegen ojos contra partículas al cortar.',
    39: 'Reducen ruido intenso de máquinas y esmeril.',
    40: 'Mide ángulos rectos y verifica nivelación.',
    41: 'Cinta métrica retráctil para medir longitudes.',
    42: 'Mide y traza líneas rectas en metal.',
    43: 'Mide espesores y diámetros con precisión.',
    44: 'Mide dimensiones pequeñas con alta precisión.',
    45: 'Aísla el área contra chispas y fuego.',
    46: 'Equipo eléctrico para unir piezas metálicas.',
    47: 'Lija manual para alisar y limpiar metal.',
    48: 'Accesorio guía para curvar tubos metálicos.',
    49: 'Acople auxiliar para doblar distintos diámetros.',
    50: 'Arco con hoja dentada para cortar metal.'
  };

  function getDescripcionItem(idItem, descripcionActual) {
    var limpia = typeof descripcionActual === 'string' ? descripcionActual.trim() : '';
    if (limpia) {
      return limpia;
    }
    return DESCRIPCIONES_ALMACEN[Number(idItem)] || '';
  }

  /* Matrículas demo de 6 dígitos (alumnos sin contraseña). */
  var MATRICULAS_DEMO = {
    'juan.perez@une.edu.mx': '188001',
    'maria.garcia@une.edu.mx': '188002'
  };

  /*
   * Administradores reales. Solo se guarda el hash SHA-256 hex de su contraseña;
   * las contraseñas se entregan por separado y NUNCA se escriben en el proyecto.
   */
  var ADMINS_REALES = [
    {
      id_usuario: 5,
      nombre: 'J. Silva',
      correo: 'jsilva@une.edu.mx',
      contrasena_hash: '13ce808efdc665ec0393fcbc2369687529453d92fb8f6251eae88e64f1e997c6'
    },
    {
      id_usuario: 6,
      nombre: 'Administrador A188768',
      correo: 'a188768@une.edu.mx',
      contrasena_hash: 'c3bf15dc261bd6c06057b99f62b73e8c97f589563db5342d59e7ac11b3f151d6'
    },
    {
      id_usuario: 7,
      nombre: 'Administrador A188075',
      correo: 'a188075@une.edu.mx',
      contrasena_hash: '989c3138e2a2f767e807dc2d6d1978fe623765836781dd9c613898ffa6b37cd4'
    }
  ];
  var ID_ROL_ADMIN = 3;

  function buildAdminUsuario(admin, ahoraISO) {
    return {
      id_usuario: admin.id_usuario,
      nombre: admin.nombre,
      correo: admin.correo,
      contrasena_hash: admin.contrasena_hash,
      matricula: null,
      activo: true,
      creado_en: ahoraISO
    };
  }

  var DIAS_SEMANA = {
    1: 'Lunes',
    2: 'Martes',
    3: 'Miércoles',
    4: 'Jueves',
    5: 'Viernes',
    6: 'Sábado',
    7: 'Domingo'
  };

  /**
   * Devuelve una fecha local en formato YYYY-MM-DD.
   * @param {Date} [fecha]
   * @returns {string}
   */
  function getLocalDate(fecha) {
    var d = fecha instanceof Date ? fecha : new Date();
    var anio = d.getFullYear();
    var mes = String(d.getMonth() + 1).padStart(2, '0');
    var dia = String(d.getDate()).padStart(2, '0');
    return anio + '-' + mes + '-' + dia;
  }

  /**
   * Convierte una fecha YYYY-MM-DD a día de semana ISO (1=Lunes .. 7=Domingo).
   * @param {string} fechaISO
   * @returns {number}
   */
  function getDiaSemanaISO(fechaISO) {
    if (typeof fechaISO !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fechaISO)) {
      return 0;
    }
    var partes = fechaISO.split('-');
    var fecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    var day = fecha.getDay(); // 0=Domingo .. 6=Sábado
    return day === 0 ? 7 : day;
  }

  /**
   * Devuelve hoy (si es día hábil L-V) o el próximo lunes en formato YYYY-MM-DD.
   * @param {Date} [fechaBase]
   * @returns {string}
   */
  function getProximoDiaHabil(fechaBase) {
    var fecha = fechaBase instanceof Date ? new Date(fechaBase.getTime()) : new Date();
    var day = fecha.getDay(); // 0=Dom, 6=Sáb
    if (day === 6) {
      fecha.setDate(fecha.getDate() + 2);
    } else if (day === 0) {
      fecha.setDate(fecha.getDate() + 1);
    }
    return getLocalDate(fecha);
  }

  /**
   * Construye las franjas iniciales de horarios_apertura.
   * Lunes (1) a Viernes (5): 08:00-10:00, 10:00-12:00, 12:00-14:00, 15:00-17:00 (activo: true)
   * Sábado (6): 09:00-12:00 (activo: false)
   */
  function buildHorariosIniciales() {
    var franjas = [
      { hora_apertura: '08:00', hora_cierre: '10:00' },
      { hora_apertura: '10:00', hora_cierre: '12:00' },
      { hora_apertura: '12:00', hora_cierre: '14:00' },
      { hora_apertura: '15:00', hora_cierre: '17:00' }
    ];
    var horarios = [];
    var idHorario = 1;

    for (var dia = 1; dia <= 5; dia += 1) {
      for (var i = 0; i < franjas.length; i += 1) {
        horarios.push({
          id_horario: idHorario,
          dia_semana: dia,
          hora_apertura: franjas[i].hora_apertura,
          hora_cierre: franjas[i].hora_cierre,
          activo: true
        });
        idHorario += 1;
      }
    }

    horarios.push({
      id_horario: idHorario,
      dia_semana: 6,
      hora_apertura: '09:00',
      hora_cierre: '12:00',
      activo: false
    });

    return horarios;
  }

  /**
   * Catálogo real del almacén PIAR (50 artículos exactos).
   * @param {string} ahoraISO
   */
  function buildAlmacenPIAR(ahoraISO) {
    var filas = [
      [1, 'Soldadora Inversora SMAW (Munich 110V)', 'herramienta', 'Eléctricas', 1, 1, 'pza', '[ATENCIÓN] Pinza portaelectrodo sin tornillo de sujeción (requiere tornillo para usarse).'],
      [2, 'Amoladoras / Pulidor', 'herramienta', 'Eléctricas', 1, 2, 'pza', '[ATENCIÓN] Una amoladora tiene el switch de encendido dañado.'],
      [3, 'Piqueta martillo para soldador', 'herramienta', 'Manuales', 2, 2, 'pza', 'Para retirar escoria.'],
      [4, 'Cepillo de alambre', 'herramienta', 'Manuales', 5, 5, 'pza', 'Limpieza de óxido, escoria y salpicaduras.'],
      [5, 'Escuadra magnética', 'herramienta', 'Manuales', 1, 1, 'pza', 'Para sujetar piezas metálicas al soldar (en PIAR-REDES figuraban 2).'],
      [6, 'Tornillo de banco 4"', 'herramienta', 'Manuales', 1, 1, 'pza', 'Sujeción fija para corte, lijado o armado.'],
      [7, 'Prensa de hierro nodular 4"', 'herramienta', 'Manuales', 1, 1, 'pza', 'Sujeción tipo "C".'],
      [8, 'Prensa esquinera profesional 3" (aluminio)', 'herramienta', 'Manuales', 3, 3, 'pza', 'Para uniones de piezas a 90 grados.'],
      [9, 'Pinza de presión', 'herramienta', 'Manuales', 1, 2, 'pza', '[ATENCIÓN] 1 pinza de presión de 5" no sirve.'],
      [10, 'Llave de amoladora', 'herramienta', 'Manuales', 1, 1, 'pza', 'Para cambiar discos de corte/desbaste.'],
      [11, 'Cincel', 'herramienta', 'Manuales', 1, 1, 'pza', 'Corte o desbaste de metal en frío.'],
      [12, 'Pinza corta pernos 24" (cizallas)', 'herramienta', 'Manuales', 1, 1, 'pza', 'Corte de varillas/metal.'],
      [13, 'Juego de dados matriz para dobladora de tubo', 'herramienta', 'Manuales', 5, 6, 'pza', 'Herrería / doblado de tubos de acero.'],
      [14, 'Electrodos E6013 1/8"', 'consumible', 'Aporte', 6, 10, 'kg', 'Electrodo de aporte para soldadura SMAW.'],
      [15, 'Carrete de microalambre tubular sin gas 1 kg (Truper 13750, FCAW)', 'consumible', 'Aporte', 3, 3, 'kg', 'Soldadura de núcleo fundente (en PIAR-REDES figuraban 4 kg).'],
      [16, 'Paquete puntas de contacto 0.9 mm (.035")', 'consumible', 'Aporte', 3, 10, 'pza', '[STOCK BAJO] Repuesto para soldadora MIG/FCAW.'],
      [17, 'Cristal para careta sombra 12', 'consumible', 'Aporte', 100, 100, 'pza', 'Filtro pasivo de repuesto para caretas de soldar.'],
      [18, 'Discos de corte (para metal)', 'consumible', 'Abrasivos', 3, 3, 'caja', 'Cada caja contiene 50 discos.'],
      [19, 'Disco lija laminado (Discos Flap)', 'consumible', 'Abrasivos', 7, 7, 'pza', 'Desbaste y pulido de metales.'],
      [20, 'Disco abrasivo Austromex 733 corte metal 14"', 'consumible', 'Abrasivos', 1, 3, 'pza', '[STOCK BAJO] Para cortadora sensitiva/tronzadora.'],
      [21, 'Disco rueda abrasiva', 'consumible', 'Abrasivos', 1, 1, 'pza', 'Óxido de aluminio para esmeril de banco.'],
      [22, 'Cardas circulares para esmeril de banco (6" Truper)', 'consumible', 'Abrasivos', 2, 2, 'pza', 'Limpieza y acabado fino en metal.'],
      [23, 'Brocas para metal', 'consumible', 'Abrasivos', 2, 2, 'pza', 'Adicional: el Kit de Brocas incluye 2 brocas de metal (5/32 y 7/32).'],
      [24, 'Primario para herreros', 'consumible', 'Abrasivos', 1, 1, 'pza', 'Preparación de superficies metálicas.'],
      [25, 'Fondo anticorrosivo (Berel Noxid rojo óxido)', 'consumible', 'Abrasivos', 1, 1, 'litro', 'Protección contra corrosión en hierro/acero.'],
      [26, 'Pintura aerosol Aerocomex rojo metálico', 'consumible', 'Abrasivos', 1, 1, 'pza', 'Uso en metal ferroso (50% restante).'],
      [27, 'Pintura en aerosol (Pretul cromado metálico)', 'consumible', 'Abrasivos', 1, 1, 'pza', 'Acabado cromado metálico (50% restante).'],
      [28, 'Lubricante multiusos WD-40', 'consumible', 'Abrasivos', 0, 2, 'pza', '[AGOTADO] Se indica que se necesita comprar.'],
      [29, 'Careta para soldar eléctrica Oakland', 'epp', 'EPP', 4, 4, 'pza', '[ATENCIÓN] 1 careta dañada del mecanismo de apertura.'],
      [30, 'Careta para soldar eléctrica Foy', 'epp', 'EPP', 1, 1, 'pza', 'Careta electrónica en buen estado.'],
      [31, 'Careta para soldar pasiva (Cabel)', 'epp', 'EPP', 2, 2, 'pza', '[ATENCIÓN] Se encuentran deterioradas del visor.'],
      [32, 'Careta para soldar manual', 'epp', 'EPP', 1, 1, 'pza', '[ATENCIÓN] Falta colocarle el vidrio (hay cristales sombra 12 en stock).'],
      [33, 'Careta de protección facial (esmerilado/pulido)', 'epp', 'EPP', 2, 2, 'pza', '[ATENCIÓN] Una se encuentra dañada.'],
      [34, 'Guantes para soldar', 'epp', 'EPP', 11, 11, 'par', 'Azules: 6, Rojos: 2, Blancos: 3.'],
      [35, 'Petos / Delantales de carnaza', 'epp', 'EPP', 6, 6, 'pza', '[ATENCIÓN] 2 amarillos y 5 blancos; uno tiene la correa rota.'],
      [36, 'Polainas de carnaza', 'epp', 'EPP', 7, 7, 'par', '4 Dogotuls, 2 INFRA y 1 sin marca.'],
      [37, 'Mangas de carnaza para soldador', 'epp', 'EPP', 9, 10, 'par', '[ATENCIÓN] Amarillas: 6, Blancas: 2, Naranja: 1, Rojas: 0 (agotadas).'],
      [38, 'Lentes de seguridad micas claras', 'epp', 'EPP', 15, 18, 'pza', '[ATENCIÓN] Sumando ambos registros (4/4 y 11/14); 2 rotos.'],
      [39, 'Protectores auditivos', 'epp', 'EPP', 10, 11, 'pza', 'Concha: 2/2, Tapones desechables: 8/9 (útiles para amoladora/esmeril).'],
      [40, 'Escuadra de 30 cm con nivel', 'herramienta', 'Medición', 1, 1, 'pza', 'Instrumento de medición y trazado.'],
      [41, 'Flexómetro Truper 5 m', 'herramienta', 'Medición', 2, 2, 'pza', 'Instrumento de medición y trazado.'],
      [42, 'Regla metálica 30 cm', 'herramienta', 'Medición', 3, 3, 'pza', 'Instrumento de medición y trazado.'],
      [43, 'Vernier (carátula / análogo / digital)', 'herramienta', 'Medición', 1, 1, 'pza', 'Verificar disponibilidad exacta en almacén PIAR.'],
      [44, 'Micrómetro', 'herramienta', 'Medición', 1, 1, 'pza', 'Verificar disponibilidad exacta en almacén PIAR.'],
      [45, 'Lona roja protectora para soldadura (A-EQSOLDAR-LONARJ)', 'epp', 'PIAR-REDES', 1, 1, 'pza', '[ATENCIÓN] Solo aparece en hoja PIAR-REDES (verificar existencia / solicitar).'],
      [46, 'Máquina de soldar (C-EQSOLDAR-MQSOLD)', 'herramienta', 'PIAR-REDES', 1, 1, 'pza', '[ATENCIÓN] Solo en PIAR-REDES; verificar si es soldadora MIG/microalambre.'],
      [47, 'Lijas de fierro (B-CONSUMIBLE-LIJFIER)', 'consumible', 'PIAR-REDES', 3, 3, 'pza', 'Solo aparece en hoja PIAR-REDES (verificar existencia).'],
      [48, 'Rodillo para dobladora de tubo (A-HERRAMIENTA-RDLLS)', 'herramienta', 'PIAR-REDES', 2, 2, 'pza', 'Solo aparece en hoja PIAR-REDES (verificar existencia).'],
      [49, 'Adaptadores para doblador de tubos (C-HERRAMIENTA-ADPDO)', 'herramienta', 'PIAR-REDES', 0, 1, 'pza', '[AGOTADO] Solo en PIAR-REDES (SOLICITAR).'],
      [50, 'Segueta / Cegueta (C-HERRAMIENTA-CEGU)', 'herramienta', 'PIAR-REDES', 0, 1, 'pza', '[AGOTADO] Solo en PIAR-REDES (SOLICITAR).']
    ];

    return filas.map(function (f) {
      return {
        id_item: f[0],
        nombre: f[1],
        tipo: f[2],
        subcategoria: f[3],
        existencia: f[4],
        stock_maximo: f[5],
        unidad: f[6],
        descripcion: DESCRIPCIONES_ALMACEN[f[0]] || '',
        observaciones: f[7],
        activo: true,
        actualizado_en: ahoraISO
      };
    });
  }

  /**
   * Genera una copia limpia y dinámica de los datos semilla para DEMO_MODE.
   * Las contraseñas demo usan SHA-256 hex:
   * - Une2026!     => 889f64614c7a389b187395798de14cd5ed337cb3a155c4831453e28bf93e9590
   * - Maestro2026! => ea8ee62183eec56bec05de7eeb2ac348ca765846c76a79ef26034eca2fd2b0db
   * - Admin2026!   => 04445e6487736590d1ef50186b414e737e0164683cbbec64e00e73c000fd3bef
   */
  function buildDemoSeed() {
    var ahora = new Date();
    var ahoraISO = ahora.toISOString();
    var haceUnaHoraISO = new Date(ahora.getTime() - 60 * 60 * 1000).toISOString();
    var haceMediaHoraISO = new Date(ahora.getTime() - 30 * 60 * 1000).toISOString();
    var fechaHabil = getProximoDiaHabil(ahora);
    var anio = fechaHabil.slice(0, 4);

    return {
      seed_version: SEED_VERSION,
      roles: [
        { id_rol: 1, nombre_rol: 'alumno' },
        { id_rol: 2, nombre_rol: 'maestro' },
        { id_rol: 3, nombre_rol: 'administrador' }
      ],
      usuarios: [
        {
          id_usuario: 1,
          nombre: 'Juan Pérez López',
          correo: 'juan.perez@une.edu.mx',
          contrasena_hash: null,
          matricula: '188001',
          activo: true,
          creado_en: ahoraISO
        },
        {
          id_usuario: 2,
          nombre: 'María García Torres',
          correo: 'maria.garcia@une.edu.mx',
          contrasena_hash: null,
          matricula: '188002',
          activo: true,
          creado_en: ahoraISO
        },
        {
          id_usuario: 3,
          nombre: 'Ing. Carlos Méndez Ruiz',
          correo: 'carlos.mendez@une.edu.mx',
          contrasena_hash: 'ea8ee62183eec56bec05de7eeb2ac348ca765846c76a79ef26034eca2fd2b0db',
          matricula: null,
          activo: true,
          creado_en: ahoraISO
        },
        {
          id_usuario: 4,
          nombre: 'Ing. Laura Morales Vega',
          correo: 'admin.taller@une.edu.mx',
          contrasena_hash: '04445e6487736590d1ef50186b414e737e0164683cbbec64e00e73c000fd3bef',
          matricula: null,
          activo: true,
          creado_en: ahoraISO
        }
      ].concat(ADMINS_REALES.map(function (a) { return buildAdminUsuario(a, ahoraISO); })),
      usuario_rol: [
        { id_usuario: 1, id_rol: 1 },
        { id_usuario: 2, id_rol: 1 },
        { id_usuario: 3, id_rol: 2 },
        { id_usuario: 4, id_rol: 3 },
        { id_usuario: 4, id_rol: 2 }
      ].concat(ADMINS_REALES.map(function (a) { return { id_usuario: a.id_usuario, id_rol: ID_ROL_ADMIN }; })),
      horarios_apertura: buildHorariosIniciales(),
      almacen: buildAlmacenPIAR(ahoraISO),
      reservaciones: [
        {
          id_reservacion: 1,
          folio: 'TS-' + anio + '-0001',
          id_alumno: 1,
          fecha_uso: fechaHabil,
          hora_entrada: '10:00',
          hora_salida: '12:00',
          estado: 'autorizada',
          token_aprobacion: 'tok-demo-autorizada-0001',
          comentario_resolucion: 'Autorizada para práctica de soldadura SMAW.',
          resuelto_por: 4,
          creado_en: haceUnaHoraISO,
          actualizado_en: haceMediaHoraISO
        },
        {
          id_reservacion: 2,
          folio: 'TS-' + anio + '-0002',
          id_alumno: 2,
          fecha_uso: fechaHabil,
          hora_entrada: '12:00',
          hora_salida: '14:00',
          estado: 'pendiente',
          token_aprobacion: 'tok-demo-pendiente-0002',
          comentario_resolucion: null,
          resuelto_por: null,
          creado_en: ahoraISO,
          actualizado_en: ahoraISO
        }
      ],
      reservacion_materiales: [
        { id_detalle: 1, id_reservacion: 1, id_item: 14, cantidad: 2 },
        { id_detalle: 2, id_reservacion: 1, id_item: 30, cantidad: 1 },
        { id_detalle: 3, id_reservacion: 2, id_item: 29, cantidad: 1 },
        { id_detalle: 4, id_reservacion: 2, id_item: 34, cantidad: 1 },
        { id_detalle: 5, id_reservacion: 2, id_item: 4, cantidad: 1 }
      ],
      asistencias: [],
      notificaciones: [
        {
          id_notificacion: 1,
          id_reservacion: 1,
          destinatario: 'juan.perez@une.edu.mx',
          tipo: 'notificar_resolucion',
          estado_envio: 'simulado_demo',
          detalle: 'Confirmación de reservación autorizada TS-' + anio + '-0001.',
          creado_en: haceMediaHoraISO
        },
        {
          id_notificacion: 2,
          id_reservacion: 2,
          destinatario: 'maria.garcia@une.edu.mx',
          tipo: 'nueva_solicitud',
          estado_envio: 'simulado_demo',
          detalle: 'Acuse de solicitud pendiente TS-' + anio + '-0002.',
          creado_en: ahoraISO
        }
      ],
      bitacora_movimientos: [
        {
          id_movimiento: 1,
          id_usuario: 1,
          id_reservacion: 1,
          id_item: null,
          accion: 'crear_solicitud',
          detalle: 'Solicitud TS-' + anio + '-0001 creada para ' + fechaHabil + ' (10:00-12:00).',
          creado_en: haceUnaHoraISO
        },
        {
          id_movimiento: 2,
          id_usuario: 4,
          id_reservacion: 1,
          id_item: null,
          accion: 'autorizar_solicitud',
          detalle: 'Solicitud TS-' + anio + '-0001 autorizada por administración.',
          creado_en: haceMediaHoraISO
        },
        {
          id_movimiento: 3,
          id_usuario: 2,
          id_reservacion: 2,
          id_item: null,
          accion: 'crear_solicitud',
          detalle: 'Solicitud TS-' + anio + '-0002 creada para ' + fechaHabil + ' (12:00-14:00).',
          creado_en: ahoraISO
        }
      ]
    };
  }

  window.TallerDataUtils = {
    SEED_VERSION: SEED_VERSION,
    SEED_VERSION_ANTERIOR: SEED_VERSION_ANTERIOR,
    SEED_VERSIONES_MIGRABLES: SEED_VERSIONES_MIGRABLES,
    DESCRIPCIONES_ALMACEN: DESCRIPCIONES_ALMACEN,
    MATRICULAS_DEMO: MATRICULAS_DEMO,
    ADMINS_REALES: ADMINS_REALES,
    ID_ROL_ADMIN: ID_ROL_ADMIN,
    DIAS_SEMANA: DIAS_SEMANA,
    isDemoMode: isDemoMode,
    getDescripcionItem: getDescripcionItem,
    getLocalDate: getLocalDate,
    getDiaSemanaISO: getDiaSemanaISO,
    getProximoDiaHabil: getProximoDiaHabil,
    buildDemoSeed: buildDemoSeed
  };

  window.DEMO_SEED = buildDemoSeed();
}());
