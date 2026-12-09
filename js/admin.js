(function () {
  'use strict';

  var ALLOWED_ROLES = ['administrador', 'maestro'];
  var DAYS_OF_WEEK = [
    { id: 1, name: 'Lunes' },
    { id: 2, name: 'Martes' },
    { id: 3, name: 'Miércoles' },
    { id: 4, name: 'Jueves' },
    { id: 5, name: 'Viernes' },
    { id: 6, name: 'Sábado' },
    { id: 7, name: 'Domingo' }
  ];

  var state = {
    session: null,
    activeTab: 'solicitudes',
    solicitudes: [],
    horarios: [],
    almacen: [],
    bitacora: [],
    historyStatusFilter: 'todas',
    historySearch: '',
    invTypeFilter: 'todos',
    invOnlyOut: false,
    invSearch: '',
    attMode: 'fecha',
    attDate: getTodayISO(),
    bitacoraSearch: '',
    editingScheduleId: null,
    inactivityMonitorStarted: false,
    isLoading: false
  };

  /* -------------------- Utilidades de formato y seguridad -------------------- */

  function escapeHTML(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(num) {
    return String(num).padStart(2, '0');
  }

  function getTodayISO() {
    var now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function addDaysISO(baseISO, deltaDays) {
    var parts = String(baseISO || getTodayISO()).split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    d.setDate(d.getDate() + deltaDays);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function formatTimeHHMM(timeStr) {
    if (!timeStr) return '--:--';
    return String(timeStr).trim().slice(0, 5);
  }

  function formatDateES(dateISO) {
    if (!dateISO) return '—';
    var parts = String(dateISO).slice(0, 10).split('-');
    if (parts.length !== 3) return dateISO;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(d.getTime())) return dateISO;
    var dias = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    var meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return dias[d.getDay()] + ' ' + pad2(d.getDate()) + ' ' + meses[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatDateTimeES(isoStr) {
    if (!isoStr) return '—';
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    return (
      pad2(d.getDate()) +
      '/' +
      pad2(d.getMonth() + 1) +
      '/' +
      d.getFullYear() +
      ' ' +
      pad2(d.getHours()) +
      ':' +
      pad2(d.getMinutes())
    );
  }

  function formatRealHour(timestamp) {
    if (!timestamp) return null;
    var str = String(timestamp).trim();
    if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) {
      return str.slice(0, 5);
    }
    var d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ' (' + pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + ')';
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function isDemoMode() {
    if (window.TallerDataUtils && typeof window.TallerDataUtils.isDemoMode === 'function') {
      return window.TallerDataUtils.isDemoMode();
    }
    return !(window.APP_CONFIG && window.APP_CONFIG.DEMO_MODE === false);
  }

  function setButtonLabel(btn, text) {
    if (!btn) return;
    var labelSpan = btn.querySelector('.uiv-next-label');
    if (labelSpan) {
      labelSpan.textContent = text;
    } else {
      btn.textContent = text;
    }
  }

  function getRoleLabel(roles) {
    var list = Array.isArray(roles) ? roles : [];
    if (list.indexOf('administrador') !== -1) return 'Administrador';
    if (list.indexOf('maestro') !== -1) return 'Maestro';
    return 'Alumno';
  }

  function hasAllowedRole(roles) {
    if (!Array.isArray(roles)) return false;
    return roles.some(function (r) {
      return ALLOWED_ROLES.indexOf(String(r).toLowerCase()) !== -1;
    });
  }

  function getStatusLabel(estado) {
    switch (estado) {
      case 'pendiente': return 'Pendiente';
      case 'autorizada': return 'Autorizada';
      case 'rechazada': return 'Rechazada';
      case 'cancelada': return 'Cancelada';
      default: return estado || 'Desconocido';
    }
  }

  function getStatusBadgeClass(estado) {
    switch (estado) {
      case 'pendiente': return 'adm-badge adm-badge-pendiente badge-pendiente';
      case 'autorizada': return 'adm-badge adm-badge-autorizada badge-autorizada';
      case 'rechazada': return 'adm-badge adm-badge-rechazada badge-rechazada';
      case 'cancelada': return 'adm-badge adm-badge-cancelada badge-cancelada';
      default: return 'adm-badge adm-badge-inactivo';
    }
  }

  function toInt(value) {
    var num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return 0;
    if (num < 1) return 1;
    return Math.floor(num);
  }

  function formatQty(value) {
    return String(toInt(value));
  }

  function getTypeLabel(tipo) {
    switch (String(tipo || '').toLowerCase()) {
      case 'herramienta': return 'Herramienta';
      case 'consumible': return 'Consumible';
      case 'epp': return 'EPP';
      default: return tipo || 'Otro';
    }
  }

  function getTypeBadgeClass(tipo) {
    switch (String(tipo || '').toLowerCase()) {
      case 'herramienta': return 'adm-badge adm-badge-tipo';
      case 'consumible': return 'adm-badge adm-badge-consumible';
      case 'epp': return 'adm-badge adm-badge-epp badge-epp';
      default: return 'adm-badge adm-badge-inactivo';
    }
  }

  function isItemLowStock(item) {
    var ex = toInt(item && item.existencia);
    if (ex <= 0) return false;
    var obs = String((item && item.observaciones) || '').trim();
    if (/^\[STOCK BAJO\]/i.test(obs)) return true;
    var max = item && item.stock_maximo !== null && item.stock_maximo !== undefined && item.stock_maximo !== ''
      ? toInt(item.stock_maximo)
      : null;
    if (max !== null && max > 0) {
      return ex < max * 0.5;
    }
    return ex <= 3;
  }

  function renderObservacionesHTML(observaciones) {
    var raw = String(observaciones || '').trim();
    if (!raw) return '';

    var badgeHTML = '';
    var text = raw;
    var matchAtencion = /^\[ATENCI[ÓO]N\]\s*/i;
    var matchBajo = /^\[STOCK BAJO\]\s*/i;
    var matchAgotado = /^\[AGOTADO\]\s*/i;

    if (matchAtencion.test(raw)) {
      badgeHTML = '<span class="adm-obs-badge adm-obs-atencion">Atención</span>';
      text = raw.replace(matchAtencion, '').trim();
    } else if (matchBajo.test(raw)) {
      badgeHTML = '<span class="adm-obs-badge adm-obs-stock-bajo">Stock bajo</span>';
      text = raw.replace(matchBajo, '').trim();
    } else if (matchAgotado.test(raw)) {
      badgeHTML = '<span class="adm-obs-badge adm-obs-agotado">Agotado</span>';
      text = raw.replace(matchAgotado, '').trim();
    }

    return (
      '<div class="adm-obs-wrap" title="' +
      escapeHTML(raw) +
      '">' +
      badgeHTML +
      '<span class="adm-obs-text">' +
      escapeHTML(text || raw) +
      '</span>' +
      '</div>'
    );
  }

  function normalizeStudent(sol) {
    var a = sol.alumno || sol.usuario || sol.usuarios || {};
    return {
      id_usuario: a.id_usuario || sol.id_alumno || null,
      nombre: a.nombre || 'Alumno sin nombre',
      correo: a.correo || '',
      matricula: a.matricula || 'Sin clave'
    };
  }

  function normalizeMaterials(sol) {
    var raw = sol.materiales || sol.reservacion_materiales || [];
    if (!Array.isArray(raw)) return [];
    return raw.map(function (m) {
      var item = m.almacen || m.item || {};
      return {
        id_item: m.id_item || item.id_item || null,
        nombre: m.nombre || item.nombre || ('Ítem #' + (m.id_item || '?')),
        tipo: m.tipo || item.tipo || '',
        subcategoria: m.subcategoria || item.subcategoria || '',
        unidad: m.unidad || item.unidad || 'pza',
        cantidad: toInt(m.cantidad || 0)
      };
    });
  }

  function normalizeAttendance(sol) {
    var att = sol.asistencia || sol.asistencias || null;
    if (Array.isArray(att)) {
      att = att.length > 0 ? att[0] : null;
    }
    return att;
  }

  function normalizeBitacoraRow(row) {
    var usuarioNombre =
      row.usuario_nombre ||
      (row.usuario && row.usuario.nombre) ||
      (row.usuarios && row.usuarios.nombre) ||
      (row.id_usuario ? 'Usuario #' + row.id_usuario : 'Sistema');

    var folioRef = row.reservacion_folio || row.folio || '';
    var detalle = row.detalle || '';
    if (folioRef && detalle.indexOf(folioRef) === -1) {
      detalle = '[' + folioRef + '] ' + detalle;
    }

    return {
      creado_en: row.creado_en || '',
      usuario: usuarioNombre,
      accion: row.accion || 'movimiento',
      detalle: detalle || '—'
    };
  }

  /* -------------------- Toasts y helpers DOM -------------------- */

  function $(id) {
    return document.getElementById(id);
  }

  function withLoader(asyncFn, message) {
    if (window.TallerLoader && typeof window.TallerLoader.wrap === 'function') {
      return window.TallerLoader.wrap(asyncFn, { message: message || 'Cargando...' });
    }
    return Promise.resolve().then(asyncFn);
  }

  function setLoaderMessage(message) {
    if (window.TallerLoader && typeof window.TallerLoader.setMessage === 'function') {
      window.TallerLoader.setMessage(message);
    }
  }

  function showToast(message, type) {
    var container = $('toast-container');
    if (!container) return;
    var toast = document.createElement('div');
    toast.className = 'adm-toast adm-toast-' + (type || 'info');
    toast.setAttribute('role', 'status');
    toast.innerHTML = '<span>' + escapeHTML(message) + '</span>';
    container.appendChild(toast);

    setTimeout(function () {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 4500);
  }

  function showInlineAlert(el, message, variant) {
    if (!el) return;
    if (!message) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.className = 'adm-alert adm-alert-' + (variant || 'error');
    el.textContent = message;
    el.hidden = false;
  }

  /* -------------------- Autenticación y Control de Acceso -------------------- */

  function updateHeaderForSession(session) {
    var userInfo = $('header-user-info');
    var userName = $('header-user-name');
    var logoutBtn = $('btn-logout');

    if (session && session.usuario && hasAllowedRole(session.roles)) {
      userName.textContent = session.usuario.nombre || session.usuario.correo;
      userInfo.hidden = false;
      logoutBtn.hidden = false;
    } else {
      userInfo.hidden = true;
      logoutBtn.hidden = true;
    }
  }

  function showAuthGate(alertMessage, alertVariant) {
    state.session = null;
    updateHeaderForSession(null);
    $('admin-dashboard').hidden = true;
    $('admin-auth-gate').hidden = false;
    showInlineAlert($('admin-login-error'), '');
    showInlineAlert($('auth-gate-alert'), alertMessage || '', alertVariant || 'warning');
  }

  function handleSessionExpired() {
    if (window.TallerAuth && typeof window.TallerAuth.cerrarSesion === 'function') {
      window.TallerAuth.cerrarSesion();
    }
    var mins = (window.APP_CONFIG && window.APP_CONFIG.SESSION_TIMEOUT_MIN) || 30;
    showAuthGate(
      'Tu sesión se cerró automáticamente tras ' + mins + ' minutos de inactividad. Inicia sesión nuevamente.',
      'warning'
    );
    showToast('Sesión cerrada por inactividad.', 'warning');
  }

  function enterDashboard(session, options) {
    var opts = options || {};
    state.session = session;
    updateHeaderForSession(session);
    $('admin-auth-gate').hidden = true;
    $('admin-dashboard').hidden = false;
    showInlineAlert($('auth-gate-alert'), '');
    showInlineAlert($('admin-login-error'), '');

    var greeting = $('dash-greeting');
    if (greeting) {
      greeting.textContent =
        'Sesión activa: ' +
        (session.usuario.nombre || session.usuario.correo) +
        ' (' +
        getRoleLabel(session.roles) +
        ') · ' +
        formatDateES(getTodayISO());
    }

    if (
      !state.inactivityMonitorStarted &&
      window.TallerAuth &&
      typeof window.TallerAuth.iniciarMonitorInactividad === 'function'
    ) {
      state.inactivityMonitorStarted = true;
      window.TallerAuth.iniciarMonitorInactividad(handleSessionExpired);
    }

    return loadAllData({
      showLoader: opts.showLoader !== false,
      message: opts.loaderMessage || 'Cargando panel...'
    });
  }

  function checkInitialSession() {
    if (!window.TallerAuth || typeof window.TallerAuth.getSesion !== 'function') {
      showAuthGate('Error al cargar el módulo de autenticación (js/auth.js).', 'error');
      return;
    }

    var session = window.TallerAuth.getSesion();
    if (session && session.usuario) {
      var authorized =
        typeof window.TallerAuth.tieneRol === 'function'
          ? window.TallerAuth.tieneRol(ALLOWED_ROLES)
          : hasAllowedRole(session.roles);

      if (authorized) {
        enterDashboard(session);
        return;
      }

      showAuthGate(
        'Actualmente tienes sesión iniciada como ' +
          (session.usuario.nombre || session.usuario.correo) +
          ' (rol Alumno). Este panel es exclusivo para Administrador o Maestro. Puedes regresar a la Vista del Alumno o iniciar sesión abajo con una cuenta autorizada.',
        'warning'
      );
      return;
    }

    showAuthGate('');
  }

  async function handleAdminLogin(correo, contrasena) {
    var errorEl = $('admin-login-error');
    var submitBtn = $('admin-login-submit');
    showInlineAlert(errorEl, '');

    var cleanEmail = String(correo || '').trim().toLowerCase();
    var cleanPass = String(contrasena || '');

    if (!cleanEmail || !cleanPass) {
      showInlineAlert(errorEl, 'Ingresa tu correo institucional y contraseña.', 'error');
      return;
    }

    if (
      window.TallerAuth &&
      typeof window.TallerAuth.validarCorreoInstitucional === 'function' &&
      !window.TallerAuth.validarCorreoInstitucional(cleanEmail)
    ) {
      var domain = (window.APP_CONFIG && window.APP_CONFIG.INSTITUTION_DOMAIN) || '@une.edu.mx';
      showInlineAlert(errorEl, 'Solo se permiten correos institucionales con dominio ' + domain + '.', 'error');
      return;
    }

    if (!window.TallerAPI || typeof window.TallerAPI.login !== 'function') {
      showInlineAlert(errorEl, 'Error al cargar la API del sistema (js/api.js).', 'error');
      return;
    }

    submitBtn.disabled = true;
    setButtonLabel(submitBtn, 'Verificando acceso...');

    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.login(cleanEmail, cleanPass);
        if (!res || !res.ok) {
          showInlineAlert(errorEl, (res && res.mensaje) || 'Credenciales incorrectas.', 'error');
          return;
        }

        var roles = Array.isArray(res.roles) ? res.roles : [];
        if (!hasAllowedRole(roles)) {
          showInlineAlert(
            errorEl,
            'Acceso denegado: la cuenta ' +
              cleanEmail +
              ' tiene únicamente rol de Alumno. Usa una cuenta de Administrador o Maestro, o ingresa desde la Vista del Alumno.',
            'error'
          );
          return;
        }

        window.TallerAuth.guardarSesion({ usuario: res.usuario, roles: roles });
        var saved = window.TallerAuth.getSesion() || { usuario: res.usuario, roles: roles };
        $('admin-password').value = '';
        showToast('Bienvenido(a), ' + (res.usuario.nombre || res.usuario.correo) + '.', 'success');
        setLoaderMessage('Cargando panel...');
        await enterDashboard(saved, { showLoader: false });
      }, 'Iniciando sesión...');
    } catch (err) {
      showInlineAlert(errorEl, 'Ocurrió un error al iniciar sesión: ' + (err && err.message ? err.message : 'Intenta de nuevo.'), 'error');
    } finally {
      submitBtn.disabled = false;
      setButtonLabel(submitBtn, 'Ingresar al panel');
    }
  }

  /* -------------------- Carga de datos -------------------- */

  async function loadAllData(options) {
    if (!window.TallerAPI) return;
    if (state.isLoading) return;
    state.isLoading = true;

    var opts = options && typeof options === 'object' ? options : { showLoader: options !== true };
    var useLoader = Boolean(opts.showLoader);
    var loaderMsg = opts.message || 'Cargando panel...';

    var refreshBtn = $('btn-refresh-all');
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Actualizando...';
    }

    var fetchTask = async function () {
      var results = await Promise.all([
        window.TallerAPI.getSolicitudesAdmin(),
        window.TallerAPI.getHorariosApertura(),
        window.TallerAPI.getAlmacen(true),
        window.TallerAPI.getBitacora()
      ]);

      state.solicitudes = Array.isArray(results[0]) ? results[0] : [];
      state.horarios = Array.isArray(results[1]) ? results[1] : [];
      state.almacen = Array.isArray(results[2]) ? results[2] : [];
      state.bitacora = Array.isArray(results[3]) ? results[3] : [];

      renderAll();
    };

    try {
      if (useLoader) {
        await withLoader(fetchTask, loaderMsg);
      } else {
        await fetchTask();
      }
    } catch (err) {
      showToast('Error al cargar datos del panel: ' + (err && err.message ? err.message : 'verifica conexión'), 'error');
    } finally {
      state.isLoading = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.textContent = '↻ Actualizar datos';
      }
    }
  }

  function renderAll() {
    renderKPIs();
    renderPendingRequests();
    renderHistoryTable();
    renderSchedulesByDay();
    renderInventoryTable();
    renderAttendanceTable();
    renderBitacoraTable();
  }

  /* -------------------- KPIs y Pestañas -------------------- */

  function renderKPIs() {
    var today = getTodayISO();
    var pendientes = state.solicitudes.filter(function (s) {
      return s.estado === 'pendiente';
    });
    var autorizadas = state.solicitudes.filter(function (s) {
      return s.estado === 'autorizada';
    });
    var autorizadasHoy = autorizadas.filter(function (s) {
      return String(s.fecha_uso || '').slice(0, 10) === today;
    });

    var activosAlmacen = state.almacen.filter(function (i) {
      return i.activo !== false;
    });
    var agotados = activosAlmacen.filter(function (i) {
      return toInt(i.existencia) <= 0;
    });
    var bajoStock = activosAlmacen.filter(function (i) {
      return isItemLowStock(i);
    });

    var franjasActivas = state.horarios.filter(function (h) {
      return Boolean(h.activo);
    });

    $('kpi-pendientes').textContent = String(pendientes.length);
    $('kpi-pendientes-sub').textContent =
      pendientes.length === 1 ? '1 solicitud por revisar' : pendientes.length + ' solicitudes por revisar';

    $('kpi-autorizadas-hoy').textContent = String(autorizadasHoy.length);
    $('kpi-autorizadas-sub').textContent = autorizadas.length + ' autorizadas en total';

    $('kpi-almacen-critico').textContent = String(agotados.length + bajoStock.length);
    $('kpi-almacen-sub').textContent = agotados.length + ' agotados · ' + bajoStock.length + ' bajo stock';

    $('kpi-franjas-activas').textContent = String(franjasActivas.length);
    $('kpi-franjas-sub').textContent = 'De ' + state.horarios.length + ' franjas configuradas';

    var tabPendBadge = $('tab-badge-pendientes');
    tabPendBadge.textContent = String(pendientes.length);
    tabPendBadge.classList.toggle('is-zero', pendientes.length === 0);

    var tabAgotBadge = $('tab-badge-agotados');
    tabAgotBadge.textContent = String(agotados.length);
    tabAgotBadge.classList.toggle('is-zero', agotados.length === 0);
  }

  function switchTab(tabName) {
    var changed = state.activeTab !== tabName;
    state.activeTab = tabName;
    var tabs = document.querySelectorAll('.admin-tab-btn[data-tab]');
    tabs.forEach(function (btn) {
      var isActive = btn.getAttribute('data-tab') === tabName;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    ['solicitudes', 'horarios', 'almacen', 'asistencia'].forEach(function (name) {
      var panel = $('panel-' + name);
      if (panel) {
        panel.hidden = name !== tabName;
      }
    });

    if (changed && state.session) {
      loadAllData({ showLoader: true, message: 'Actualizando vista...' });
    }
  }

  /* -------------------- Pestaña 1: Solicitudes -------------------- */

  function getStockByItemId(idItem) {
    for (var i = 0; i < state.almacen.length; i++) {
      if (Number(state.almacen[i].id_item) === Number(idItem)) {
        return Number(state.almacen[i].existencia);
      }
    }
    return null;
  }

  function renderPendingRequests() {
    var container = $('pending-requests-list');
    var countBadge = $('pending-section-count');
    var pending = state.solicitudes
      .filter(function (s) {
        return s.estado === 'pendiente';
      })
      .sort(function (a, b) {
        var ka = String(a.fecha_uso || '') + ' ' + formatTimeHHMM(a.hora_entrada);
        var kb = String(b.fecha_uso || '') + ' ' + formatTimeHHMM(b.hora_entrada);
        return ka.localeCompare(kb);
      });

    countBadge.textContent = pending.length + (pending.length === 1 ? ' pendiente' : ' pendientes');

    if (pending.length === 0) {
      container.innerHTML =
        '<div class="empty-state"><strong>¡Todo al día!</strong> No hay solicitudes pendientes por aprobar o rechazar.</div>';
      return;
    }

    container.innerHTML = pending
      .map(function (sol) {
        var student = normalizeStudent(sol);
        var mats = normalizeMaterials(sol);

        var matsHTML =
          mats.length === 0
            ? '<span class="muted-small">Sin herramientas ni consumibles solicitados</span>'
            : '<div class="materials-chips">' +
              mats
                .map(function (m) {
                  var currentStock = getStockByItemId(m.id_item);
                  var shortage = currentStock !== null && toInt(currentStock) < toInt(m.cantidad);
                  return (
                    '<span class="mat-chip' +
                    (shortage ? ' is-shortage' : '') +
                    '" title="' +
                    (shortage ? 'Existencia insuficiente en almacén (' + formatQty(currentStock) + ')' : 'Disponible en almacén') +
                    '">' +
                    escapeHTML(m.nombre) +
                    ' × ' +
                    escapeHTML(formatQty(m.cantidad)) +
                    ' ' +
                    escapeHTML(m.unidad) +
                    (shortage ? ' (stock: ' + formatQty(currentStock) + ')' : '') +
                    '</span>'
                  );
                })
                .join('') +
              '</div>';

        return (
          '<article class="pending-item" data-pending-card="' +
          escapeHTML(sol.id_reservacion) +
          '">' +
          '  <div class="pending-item-top">' +
          '    <div>' +
          '      <span class="pending-folio">' +
          escapeHTML(sol.folio || '#' + sol.id_reservacion) +
          '</span>' +
          '      <span class="muted-small" style="margin-left: 8px;">Solicitada: ' +
          escapeHTML(formatDateTimeES(sol.creado_en)) +
          '</span>' +
          '    </div>' +
          '    <span class="' +
          getStatusBadgeClass('pendiente') +
          '">Pendiente</span>' +
          '  </div>' +
          '  <div class="pending-meta-grid">' +
          '    <div class="pending-meta-box">' +
          '      <strong>Alumno</strong>' +
          '      <div>' +
          escapeHTML(student.nombre) +
          '</div>' +
          '      <div class="muted-small">Clave: ' +
          escapeHTML(student.matricula) +
          ' · ' +
          escapeHTML(student.correo) +
          '</div>' +
          '    </div>' +
          '    <div class="pending-meta-box">' +
          '      <strong>Fecha de uso</strong>' +
          '      <div>' +
          escapeHTML(formatDateES(sol.fecha_uso)) +
          '</div>' +
          '      <div class="muted-small">' +
          escapeHTML(String(sol.fecha_uso || '').slice(0, 10)) +
          '</div>' +
          '    </div>' +
          '    <div class="pending-meta-box">' +
          '      <strong>Horario solicitado</strong>' +
          '      <div>' +
          escapeHTML(formatTimeHHMM(sol.hora_entrada)) +
          ' – ' +
          escapeHTML(formatTimeHHMM(sol.hora_salida)) +
          '</div>' +
          '    </div>' +
          '  </div>' +
          '  <div>' +
          '    <strong class="muted-small" style="text-transform: uppercase; letter-spacing: 0.04em;">Materiales solicitados</strong>' +
          matsHTML +
          '  </div>' +
          '  <div class="pending-actions-bar">' +
          '    <input type="text" class="pending-comment-input" data-comment-for="' +
          escapeHTML(sol.id_reservacion) +
          '" placeholder="Comentario opcional (ej. indicaciones de seguridad o motivo de rechazo)..." aria-label="Comentario para solicitud ' +
          escapeHTML(sol.folio) +
          '">' +
          '    <div class="pending-btn-group">' +
          '      <button type="button" class="adm-btn adm-btn-success adm-btn-sm" data-resolve-action="autorizada" data-res-id="' +
          escapeHTML(sol.id_reservacion) +
          '">✓ Aprobar</button>' +
          '      <button type="button" class="adm-btn adm-btn-danger adm-btn-sm" data-resolve-action="rechazada" data-res-id="' +
          escapeHTML(sol.id_reservacion) +
          '">✕ Rechazar</button>' +
          '    </div>' +
          '  </div>' +
          '  <div class="pending-feedback" data-feedback-for="' +
          escapeHTML(sol.id_reservacion) +
          '" hidden></div>' +
          '</article>'
        );
      })
      .join('');
  }

  async function handleResolveRequest(idReservacion, nuevoEstado, triggerBtn) {
    var card = document.querySelector('[data-pending-card="' + idReservacion + '"]');
    var commentInput = document.querySelector('[data-comment-for="' + idReservacion + '"]');
    var feedbackEl = document.querySelector('[data-feedback-for="' + idReservacion + '"]');
    var comentario = commentInput ? commentInput.value.trim() : '';

    if (feedbackEl) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = '';
    }

    var buttons = card ? card.querySelectorAll('button[data-resolve-action]') : [triggerBtn];
    buttons.forEach(function (b) {
      b.disabled = true;
    });
    var prevText = triggerBtn.textContent;
    triggerBtn.textContent = nuevoEstado === 'autorizada' ? 'Aprobando...' : 'Rechazando...';

    try {
      await withLoader(async function () {
        var idActor = state.session && state.session.usuario ? state.session.usuario.id_usuario : null;
        var res = await window.TallerAPI.resolverSolicitud({
          id_reservacion: Number(idReservacion),
          nuevo_estado: nuevoEstado,
          comentario: comentario || null,
          id_actor: idActor
        });

        if (!res || !res.ok) {
          var msg = (res && res.mensaje) || 'No se pudo procesar la solicitud.';
          if (feedbackEl) {
            feedbackEl.textContent = msg;
            feedbackEl.hidden = false;
          }
          showToast(msg, 'error');
          buttons.forEach(function (b) {
            b.disabled = false;
          });
          triggerBtn.textContent = prevText;
          return;
        }

        showToast(
          res.mensaje ||
            (nuevoEstado === 'autorizada'
              ? 'Solicitud aprobada y existencias actualizadas.'
              : 'Solicitud rechazada correctamente.'),
          'success'
        );
        await loadAllData({ showLoader: false });
      }, 'Procesando solicitud...');
    } catch (err) {
      var errMsg = 'Error al resolver solicitud: ' + (err && err.message ? err.message : 'intenta nuevamente');
      if (feedbackEl) {
        feedbackEl.textContent = errMsg;
        feedbackEl.hidden = false;
      }
      showToast(errMsg, 'error');
      buttons.forEach(function (b) {
        b.disabled = false;
      });
      triggerBtn.textContent = prevText;
    }
  }

  function renderHistoryTable() {
    var tbody = $('history-table-body');
    var query = normalizeText(state.historySearch);

    var filtered = state.solicitudes
      .filter(function (sol) {
        if (state.historyStatusFilter !== 'todas' && sol.estado !== state.historyStatusFilter) {
          return false;
        }
        if (!query) return true;
        var student = normalizeStudent(sol);
        var haystack = normalizeText(
          [sol.folio, student.nombre, student.matricula, student.correo, sol.fecha_uso, sol.estado].join(' ')
        );
        return haystack.indexOf(query) !== -1;
      })
      .sort(function (a, b) {
        var ka = String(a.fecha_uso || '') + ' ' + formatTimeHHMM(a.hora_entrada);
        var kb = String(b.fecha_uso || '') + ' ' + formatTimeHHMM(b.hora_entrada);
        return kb.localeCompare(ka) || Number(b.id_reservacion) - Number(a.id_reservacion);
      });

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--adm-muted);">No se encontraron solicitudes con los filtros actuales.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map(function (sol) {
        var student = normalizeStudent(sol);
        var mats = normalizeMaterials(sol);
        var matsText =
          mats.length === 0
            ? '<span class="muted-small">Ninguno</span>'
            : mats
                .map(function (m) {
                  return escapeHTML(m.nombre) + ' (' + escapeHTML(formatQty(m.cantidad)) + ' ' + escapeHTML(m.unidad) + ')';
                })
                .join('<br>');

        return (
          '<tr>' +
          '  <td><strong>' +
          escapeHTML(sol.folio || '#' + sol.id_reservacion) +
          '</strong></td>' +
          '  <td>' +
          '    <div><strong>' +
          escapeHTML(formatDateES(sol.fecha_uso)) +
          '</strong></div>' +
          '    <div class="muted-small">' +
          escapeHTML(formatTimeHHMM(sol.hora_entrada)) +
          ' – ' +
          escapeHTML(formatTimeHHMM(sol.hora_salida)) +
          '</div>' +
          '  </td>' +
          '  <td>' +
          '    <div>' +
          escapeHTML(student.nombre) +
          '</div>' +
          '    <div class="muted-small">' +
          escapeHTML(student.matricula) +
          '</div>' +
          '  </td>' +
          '  <td>' +
          matsText +
          '</td>' +
          '  <td><span class="' +
          getStatusBadgeClass(sol.estado) +
          '">' +
          escapeHTML(getStatusLabel(sol.estado)) +
          '</span></td>' +
          '  <td>' +
          (sol.comentario_resolucion ? escapeHTML(sol.comentario_resolucion) : '<span class="muted-small">—</span>') +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  /* -------------------- Pestaña 2: Horarios del Taller -------------------- */

  function renderSchedulesByDay() {
    var container = $('schedules-by-day');
    container.innerHTML = DAYS_OF_WEEK.map(function (day) {
      var slots = state.horarios
        .filter(function (h) {
          return Number(h.dia_semana) === day.id;
        })
        .sort(function (a, b) {
          return formatTimeHHMM(a.hora_apertura).localeCompare(formatTimeHHMM(b.hora_apertura));
        });

      var activeCount = slots.filter(function (s) {
        return Boolean(s.activo);
      }).length;

      var dayBadge =
        activeCount > 0
          ? '<span class="adm-badge adm-badge-ok">' + activeCount + (activeCount === 1 ? ' activa' : ' activas') + '</span>'
          : '<span class="adm-badge adm-badge-inactivo">Cerrado</span>';

      var slotsHTML;
      if (slots.length === 0) {
        slotsHTML = '<div class="muted-small" style="padding: 8px 0;">Sin franjas registradas para este día.</div>';
      } else {
        slotsHTML = slots
          .map(function (slot) {
            var isEditing = Number(state.editingScheduleId) === Number(slot.id_horario);
            var hStart = formatTimeHHMM(slot.hora_apertura);
            var hEnd = formatTimeHHMM(slot.hora_cierre);

            if (isEditing) {
              return (
                '<div class="slot-row">' +
                '  <form class="slot-edit-form" data-edit-schedule-form="' +
                escapeHTML(slot.id_horario) +
                '" data-day-id="' +
                day.id +
                '" data-active-val="' +
                (slot.activo ? '1' : '0') +
                '">' +
                '    <input type="time" class="adm-input" name="hora_apertura" value="' +
                escapeHTML(hStart) +
                '" required aria-label="Hora de apertura">' +
                '    <span>a</span>' +
                '    <input type="time" class="adm-input" name="hora_cierre" value="' +
                escapeHTML(hEnd) +
                '" required aria-label="Hora de cierre">' +
                '    <button type="submit" class="adm-btn adm-btn-primary adm-btn-sm">Guardar</button>' +
                '    <button type="button" class="adm-btn adm-btn-outline adm-btn-sm" data-cancel-edit-sched="1">Cancelar</button>' +
                '  </form>' +
                '</div>'
              );
            }

            return (
              '<div class="slot-row' +
              (slot.activo ? '' : ' is-inactive') +
              '">' +
              '  <span class="slot-time-label">' +
              escapeHTML(hStart) +
              ' – ' +
              escapeHTML(hEnd) +
              '</span>' +
              '  <div class="adm-toolbar-group">' +
              '    <button type="button" class="switch-btn ' +
              (slot.activo ? 'is-on' : 'is-off') +
              '" data-toggle-sched="' +
              escapeHTML(slot.id_horario) +
              '" data-next-active="' +
              (slot.activo ? '0' : '1') +
              '" aria-pressed="' +
              (slot.activo ? 'true' : 'false') +
              '">' +
              (slot.activo ? '● Activa' : '○ Inactiva') +
              '    </button>' +
              '    <button type="button" class="adm-btn adm-btn-outline adm-btn-sm" data-start-edit-sched="' +
              escapeHTML(slot.id_horario) +
              '">Editar</button>' +
              '  </div>' +
              '</div>'
            );
          })
          .join('');
      }

      return (
        '<article class="day-card">' +
        '  <div class="day-card-header">' +
        '    <h3>' +
        escapeHTML(day.name) +
        '</h3>' +
        dayBadge +
        '  </div>' +
        slotsHTML +
        '</article>'
      );
    }).join('');
  }

  async function handleAddSchedule(evt) {
    evt.preventDefault();
    var msgEl = $('new-schedule-msg');
    showInlineAlert(msgEl, '');

    var diaSemana = Number($('sched-day').value);
    var horaApertura = $('sched-start').value;
    var horaCierre = $('sched-end').value;
    var activo = $('sched-active').checked;

    if (!horaApertura || !horaCierre) {
      showInlineAlert(msgEl, 'Selecciona hora de apertura y hora de cierre.', 'error');
      return;
    }
    if (horaCierre <= horaApertura) {
      showInlineAlert(msgEl, 'La hora de cierre debe ser posterior a la hora de apertura.', 'error');
      return;
    }

    var btn = $('btn-add-schedule');
    btn.disabled = true;
    setButtonLabel(btn, 'Guardando...');

    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.guardarHorario({
          dia_semana: diaSemana,
          hora_apertura: horaApertura,
          hora_cierre: horaCierre,
          activo: activo
        });
        if (!res || !res.ok) {
          showInlineAlert(msgEl, (res && res.mensaje) || 'No se pudo guardar la franja horaria.', 'error');
          return;
        }
        showToast(res.mensaje || 'Franja horaria agregada.', 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando horarios...');
    } catch (err) {
      showInlineAlert(msgEl, 'Error al guardar franja: ' + (err && err.message ? err.message : 'intenta de nuevo'), 'error');
    } finally {
      btn.disabled = false;
      setButtonLabel(btn, '+ Agregar franja');
    }
  }

  async function handleToggleSchedule(idHorario, nextActive, btn) {
    btn.disabled = true;
    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.toggleHorario(Number(idHorario), Boolean(nextActive));
        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo actualizar el estado del horario.', 'error');
          btn.disabled = false;
          return;
        }
        showToast(res.mensaje || (nextActive ? 'Franja activada.' : 'Franja desactivada.'), 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando horarios...');
    } catch (err) {
      showToast('Error al cambiar horario: ' + (err && err.message ? err.message : ''), 'error');
      btn.disabled = false;
    }
  }

  async function handleSaveEditedSchedule(form) {
    var idHorario = Number(form.getAttribute('data-edit-schedule-form'));
    var diaSemana = Number(form.getAttribute('data-day-id'));
    var activo = form.getAttribute('data-active-val') === '1';
    var horaApertura = form.querySelector('input[name="hora_apertura"]').value;
    var horaCierre = form.querySelector('input[name="hora_cierre"]').value;

    if (!horaApertura || !horaCierre || horaCierre <= horaApertura) {
      showToast('La hora de cierre debe ser mayor que la hora de apertura.', 'error');
      return;
    }

    var submitBtn = form.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.guardarHorario({
          id_horario: idHorario,
          dia_semana: diaSemana,
          hora_apertura: horaApertura,
          hora_cierre: horaCierre,
          activo: activo
        });
        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo actualizar la franja.', 'error');
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        state.editingScheduleId = null;
        showToast(res.mensaje || 'Horario actualizado.', 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando horarios...');
    } catch (err) {
      showToast('Error al guardar horario: ' + (err && err.message ? err.message : ''), 'error');
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  /* -------------------- Pestaña 3: Almacén -------------------- */

  function renderInventoryTable() {
    var tbody = $('inventory-table-body');
    var summaryBar = $('inventory-summary-bar');
    var query = normalizeText(state.invSearch);

    var totalAgotados = state.almacen.filter(function (i) {
      return toInt(i.existencia) <= 0;
    }).length;
    var totalBajoStock = state.almacen.filter(function (i) {
      return i.activo !== false && isItemLowStock(i);
    }).length;
    var totalInactivos = state.almacen.filter(function (i) {
      return i.activo === false;
    }).length;

    var filtered = state.almacen
      .filter(function (item) {
        if (state.invTypeFilter !== 'todos' && item.tipo !== state.invTypeFilter) {
          return false;
        }
        if (state.invOnlyOut && toInt(item.existencia) > 0) {
          return false;
        }
        if (!query) return true;
        var hay = normalizeText(
          [item.nombre, item.tipo, item.subcategoria, item.unidad, item.observaciones].join(' ')
        );
        return hay.indexOf(query) !== -1;
      })
      .sort(function (a, b) {
        if (a.activo !== b.activo) return a.activo ? -1 : 1;
        return Number(a.id_item) - Number(b.id_item);
      });

    summaryBar.textContent =
      'Mostrando ' +
      filtered.length +
      ' de ' +
      state.almacen.length +
      ' ítems · ' +
      totalAgotados +
      ' agotados · ' +
      totalBajoStock +
      ' bajo stock · ' +
      totalInactivos +
      ' inactivos.';

    if (filtered.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--adm-muted);">No hay ítems que coincidan con el filtro seleccionado.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map(function (item) {
        var ex = toInt(item.existencia || 0);
        var maxStock =
          item.stock_maximo !== null && item.stock_maximo !== undefined && item.stock_maximo !== ''
            ? toInt(item.stock_maximo)
            : null;
        var isOut = ex <= 0;
        var isLow = !isOut && isItemLowStock(item);
        var isInactive = item.activo === false;

        var rowClass = isInactive ? 'row-inactivo' : isOut ? 'row-agotado' : '';
        var statusBadges = [];
        if (isInactive) {
          statusBadges.push('<span class="adm-badge adm-badge-inactivo">Inactivo</span>');
        }
        if (isOut) {
          statusBadges.push('<span class="adm-badge adm-badge-agotado badge-agotado">Agotado</span>');
        } else if (isLow) {
          statusBadges.push('<span class="adm-badge adm-badge-bajo">Bajo stock</span>');
        } else if (!isInactive) {
          statusBadges.push('<span class="adm-badge adm-badge-ok">Disponible</span>');
        }

        var typeLabel = getTypeLabel(item.tipo);
        var subcategory = String(item.subcategoria || '').trim();
        var subcatHTML = subcategory && typeLabel.trim().toLowerCase() !== subcategory.toLowerCase()
          ? '<div class="adm-item-meta-row"><span class="adm-subcat-tag">' +
            escapeHTML(subcategory) +
            '</span></div>'
          : '';
        var obsHTML = renderObservacionesHTML(item.observaciones);
        var ratioHTML =
          maxStock !== null && maxStock > 0
            ? '<span class="stock-ratio-hint">Existencia: ' +
              escapeHTML(formatQty(ex)) +
              ' / ' +
              escapeHTML(formatQty(maxStock)) +
              ' ' +
              escapeHTML(item.unidad) +
              '</span>'
            : '';

        return (
          '<tr class="' +
          rowClass +
          '" data-item-row="' +
          escapeHTML(item.id_item) +
          '">' +
          '  <td class="adm-item-cell">' +
          '    <div><strong>' +
          escapeHTML(item.nombre) +
          '</strong></div>' +
          subcatHTML +
          obsHTML +
          '  </td>' +
          '  <td><span class="' +
          getTypeBadgeClass(item.tipo) +
          '">' +
          escapeHTML(typeLabel) +
          '</span></td>' +
          '  <td>' +
          escapeHTML(item.unidad) +
          '</td>' +
          '  <td>' +
          statusBadges.join(' ') +
          '</td>' +
          '  <td>' +
          '    <div class="stock-cell-stack">' +
          ratioHTML +
          '      <div class="stock-control-group">' +
          '        <button type="button" class="stock-step-btn" data-stock-step="-1" data-item-id="' +
          escapeHTML(item.id_item) +
          '" ' +
          (ex <= 0 ? 'disabled' : '') +
          ' aria-label="Disminuir existencia de ' +
          escapeHTML(item.nombre) +
          '">−</button>' +
          '        <input type="number" min="0" step="1" class="stock-num-input" data-stock-input="' +
          escapeHTML(item.id_item) +
          '" value="' +
          escapeHTML(formatQty(ex)) +
          '" aria-label="Existencia de ' +
          escapeHTML(item.nombre) +
          '">' +
          '        <button type="button" class="stock-step-btn" data-stock-step="1" data-item-id="' +
          escapeHTML(item.id_item) +
          '" aria-label="Aumentar existencia de ' +
          escapeHTML(item.nombre) +
          '">+</button>' +
          '        <button type="button" class="adm-btn adm-btn-outline adm-btn-sm" data-stock-save="' +
          escapeHTML(item.id_item) +
          '">Guardar</button>' +
          '      </div>' +
          '    </div>' +
          '  </td>' +
          '  <td>' +
          '    <div class="adm-toolbar-group">' +
          '      <button type="button" class="adm-btn adm-btn-outline adm-btn-sm" data-edit-item="' +
          escapeHTML(item.id_item) +
          '">Editar</button>' +
          '      <button type="button" class="adm-btn ' +
          (isInactive ? 'adm-btn-success' : 'adm-btn-ghost') +
          ' adm-btn-sm" data-toggle-item="' +
          escapeHTML(item.id_item) +
          '">' +
          (isInactive ? 'Activar' : 'Desactivar') +
          '</button>' +
          '    </div>' +
          '  </td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function findItemById(idItem) {
    for (var i = 0; i < state.almacen.length; i++) {
      if (Number(state.almacen[i].id_item) === Number(idItem)) {
        return state.almacen[i];
      }
    }
    return null;
  }

  async function handleAdjustStock(idItem, nuevaExistencia, triggerBtn) {
    var raw = Number(nuevaExistencia);
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) {
      showToast('La existencia debe ser un número entero mayor o igual a 0.', 'error');
      return;
    }
    var parsed = raw;

    if (triggerBtn) triggerBtn.disabled = true;
    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.ajustarExistencia(Number(idItem), parsed);
        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo ajustar la existencia.', 'error');
          if (triggerBtn) triggerBtn.disabled = false;
          return;
        }
        showToast(res.mensaje || 'Existencia actualizada a ' + formatQty(parsed) + '.', 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando almacén...');
    } catch (err) {
      showToast('Error al ajustar existencia: ' + (err && err.message ? err.message : ''), 'error');
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  async function handleToggleItemActive(idItem, triggerBtn) {
    var item = findItemById(idItem);
    if (!item) return;

    triggerBtn.disabled = true;
    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.guardarItemAlmacen({
          id_item: item.id_item,
          nombre: item.nombre,
          tipo: item.tipo,
          subcategoria: item.subcategoria || null,
          unidad: item.unidad,
          existencia: toInt(item.existencia),
          stock_maximo:
            item.stock_maximo !== null && item.stock_maximo !== undefined && item.stock_maximo !== ''
              ? toInt(item.stock_maximo)
              : null,
          descripcion: item.descripcion || null,
          observaciones: item.observaciones || null,
          activo: item.activo === false
        });
        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo actualizar el estado del ítem.', 'error');
          triggerBtn.disabled = false;
          return;
        }
        showToast(res.mensaje || (item.activo === false ? 'Ítem activado.' : 'Ítem desactivado.'), 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando almacén...');
    } catch (err) {
      showToast('Error al actualizar ítem: ' + (err && err.message ? err.message : ''), 'error');
      triggerBtn.disabled = false;
    }
  }

  function openItemModal(item) {
    showInlineAlert($('item-modal-error'), '');
    if (item) {
      $('item-modal-title').textContent = 'Editar ítem de almacén';
      $('item-id').value = String(item.id_item);
      $('item-nombre').value = item.nombre || '';
      $('item-tipo').value = item.tipo || 'herramienta';
      $('item-subcategoria').value = item.subcategoria || '';
      $('item-unidad').value = item.unidad || 'pza';
      $('item-existencia').value = formatQty(item.existencia || 0);
      $('item-stock-maximo').value =
        item.stock_maximo !== null && item.stock_maximo !== undefined && item.stock_maximo !== ''
          ? formatQty(item.stock_maximo)
          : '';
      if ($('item-descripcion')) {
        $('item-descripcion').value = item.descripcion || '';
      }
      $('item-observaciones').value = item.observaciones || '';
      $('item-activo').checked = item.activo !== false;
    } else {
      $('item-modal-title').textContent = 'Nuevo ítem de almacén';
      $('item-id').value = '';
      $('item-nombre').value = '';
      $('item-tipo').value = 'herramienta';
      $('item-subcategoria').value = '';
      $('item-unidad').value = 'pza';
      $('item-existencia').value = '0';
      $('item-stock-maximo').value = '';
      if ($('item-descripcion')) {
        $('item-descripcion').value = '';
      }
      $('item-observaciones').value = '';
      $('item-activo').checked = true;
    }
    $('item-modal-backdrop').hidden = false;
    $('item-nombre').focus();
  }

  function closeItemModal() {
    $('item-modal-backdrop').hidden = true;
  }

  async function handleSaveItemModal(evt) {
    evt.preventDefault();
    var errorEl = $('item-modal-error');
    showInlineAlert(errorEl, '');

    var idVal = $('item-id').value.trim();
    var nombre = $('item-nombre').value.trim();
    var tipo = $('item-tipo').value;
    var subcategoria = $('item-subcategoria').value.trim();
    var unidad = $('item-unidad').value.trim();
    var existenciaRaw = $('item-existencia').value.trim();
    var existenciaNum = Number(existenciaRaw);
    var stockMaxRaw = $('item-stock-maximo').value.trim();
    var stockMaxVal = null;
    var descripcion = $('item-descripcion') ? $('item-descripcion').value.trim() : '';
    var observaciones = $('item-observaciones').value.trim();
    var activo = $('item-activo').checked;

    if (!nombre) {
      showInlineAlert(errorEl, 'Ingresa el nombre del ítem.', 'error');
      return;
    }
    if (tipo !== 'herramienta' && tipo !== 'consumible' && tipo !== 'epp') {
      showInlineAlert(errorEl, 'Selecciona un tipo válido (Herramienta, Consumible o EPP).', 'error');
      return;
    }
    if (!unidad) {
      showInlineAlert(errorEl, 'Indica la unidad de medida (ej. pza, kg, par, litro).', 'error');
      return;
    }
    if (existenciaRaw === '' || !Number.isFinite(existenciaNum) || existenciaNum < 0 || !Number.isInteger(existenciaNum)) {
      showInlineAlert(errorEl, 'La existencia debe ser un número entero mayor o igual a 0.', 'error');
      return;
    }
    if (stockMaxRaw !== '') {
      var parsedMax = Number(stockMaxRaw);
      if (!Number.isFinite(parsedMax) || parsedMax < 0 || !Number.isInteger(parsedMax)) {
        showInlineAlert(errorEl, 'El stock máximo debe ser un número entero mayor o igual a 0.', 'error');
        return;
      }
      stockMaxVal = parsedMax;
    }

    var saveBtn = $('item-modal-save');
    saveBtn.disabled = true;
    setButtonLabel(saveBtn, 'Guardando...');

    var payload = {
      nombre: nombre,
      tipo: tipo,
      subcategoria: subcategoria || null,
      unidad: unidad,
      existencia: existenciaNum,
      stock_maximo: stockMaxVal,
      descripcion: descripcion || null,
      observaciones: observaciones || null,
      activo: activo
    };
    if (idVal) {
      payload.id_item = Number(idVal);
    }

    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.guardarItemAlmacen(payload);
        if (!res || !res.ok) {
          showInlineAlert(errorEl, (res && res.mensaje) || 'No se pudo guardar el ítem.', 'error');
          return;
        }
        closeItemModal();
        showToast(res.mensaje || (idVal ? 'Ítem actualizado.' : 'Ítem agregado al almacén.'), 'success');
        await loadAllData({ showLoader: false });
      }, 'Actualizando almacén...');
    } catch (err) {
      showInlineAlert(errorEl, 'Error al guardar ítem: ' + (err && err.message ? err.message : ''), 'error');
    } finally {
      saveBtn.disabled = false;
      setButtonLabel(saveBtn, 'Guardar ítem');
    }
  }

  /* -------------------- Pestaña 4: Asistencia, CSV y Bitácora -------------------- */

  function renderAttendanceTable() {
    var tbody = $('attendance-table-body');
    var countLabel = $('attendance-count-label');

    var allAuthorized = state.solicitudes
      .filter(function (s) {
        return s.estado === 'autorizada';
      })
      .sort(function (a, b) {
        var ka = String(a.fecha_uso || '') + ' ' + formatTimeHHMM(a.hora_entrada);
        var kb = String(b.fecha_uso || '') + ' ' + formatTimeHHMM(b.hora_entrada);
        return ka.localeCompare(kb);
      });

    var visible =
      state.attMode === 'todas'
        ? allAuthorized
        : allAuthorized.filter(function (s) {
            return String(s.fecha_uso || '').slice(0, 10) === state.attDate;
          });

    countLabel.textContent =
      visible.length +
      (visible.length === 1 ? ' reservación autorizada' : ' reservaciones autorizadas') +
      (state.attMode === 'fecha' ? ' para ' + formatDateES(state.attDate) : ' en total');

    if (visible.length === 0) {
      var extraAction =
        state.attMode === 'fecha' && allAuthorized.length > 0
          ? '<div style="margin-top: 10px;"><button type="button" class="adm-btn adm-btn-outline adm-btn-sm" id="btn-switch-att-all">Ver todas las autorizadas (' +
            allAuthorized.length +
            ')</button></div>'
          : '';
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--adm-muted);">No hay reservaciones autorizadas para el filtro actual.' +
        extraAction +
        '</td></tr>';
      return;
    }

    tbody.innerHTML = visible
      .map(function (sol) {
        var student = normalizeStudent(sol);
        var mats = normalizeMaterials(sol);
        var att = normalizeAttendance(sol);
        var entradaReal = att && att.hora_entrada_real ? formatRealHour(att.hora_entrada_real) : null;
        var salidaReal = att && att.hora_salida_real ? formatRealHour(att.hora_salida_real) : null;

        var matsText =
          mats.length === 0
            ? '<span class="muted-small">Sin materiales</span>'
            : mats
                .map(function (m) {
                  return escapeHTML(m.nombre) + ' × ' + escapeHTML(formatQty(m.cantidad));
                })
                .join(', ');

        var entradaCell = entradaReal
          ? '<span class="att-time-pill">✓ ' + escapeHTML(entradaReal) + '</span>'
          : '<button type="button" class="adm-btn adm-btn-primary adm-btn-sm" data-att-action="entrada" data-res-id="' +
            escapeHTML(sol.id_reservacion) +
            '">Registrar entrada real</button>';

        var salidaCell = salidaReal
          ? '<span class="att-time-pill">✓ ' + escapeHTML(salidaReal) + '</span>'
          : '<button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-att-action="salida" data-res-id="' +
            escapeHTML(sol.id_reservacion) +
            '">Registrar salida real</button>';

        return (
          '<tr>' +
          '  <td><strong>' +
          escapeHTML(sol.folio || '#' + sol.id_reservacion) +
          '</strong></td>' +
          '  <td>' +
          '    <div><strong>' +
          escapeHTML(formatDateES(sol.fecha_uso)) +
          '</strong></div>' +
          '    <div class="muted-small">' +
          escapeHTML(formatTimeHHMM(sol.hora_entrada)) +
          ' – ' +
          escapeHTML(formatTimeHHMM(sol.hora_salida)) +
          '</div>' +
          '  </td>' +
          '  <td>' +
          '    <div>' +
          escapeHTML(student.nombre) +
          '</div>' +
          '    <div class="muted-small">' +
          escapeHTML(student.matricula) +
          '</div>' +
          '  </td>' +
          '  <td>' +
          matsText +
          '</td>' +
          '  <td>' +
          entradaCell +
          '</td>' +
          '  <td>' +
          salidaCell +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  async function handleAttendanceAction(action, idReservacion, btn) {
    btn.disabled = true;
    var prevText = btn.textContent;
    btn.textContent = 'Registrando...';

    try {
      await withLoader(async function () {
        var idMaestro = state.session && state.session.usuario ? state.session.usuario.id_usuario : null;
        var res =
          action === 'entrada'
            ? await window.TallerAPI.registrarEntrada(Number(idReservacion), idMaestro)
            : await window.TallerAPI.registrarSalida(Number(idReservacion), idMaestro);

        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo registrar la asistencia.', 'error');
          btn.disabled = false;
          btn.textContent = prevText;
          return;
        }

        showToast(
          res.mensaje || (action === 'entrada' ? 'Entrada real registrada.' : 'Salida real registrada.'),
          'success'
        );
        await loadAllData({ showLoader: false });
      }, 'Registrando asistencia...');
    } catch (err) {
      showToast('Error al registrar asistencia: ' + (err && err.message ? err.message : ''), 'error');
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  async function handleExportCSV(evt) {
    evt.preventDefault();
    var desde = $('csv-desde').value;
    var hasta = $('csv-hasta').value;
    var feedback = $('csv-feedback');
    showInlineAlert(feedback, '');

    if (!desde || !hasta) {
      showInlineAlert(feedback, 'Selecciona las fechas Desde y Hasta para exportar el reporte.', 'error');
      return;
    }
    if (hasta < desde) {
      showInlineAlert(feedback, 'La fecha Hasta debe ser igual o posterior a la fecha Desde.', 'error');
      return;
    }

    var btn = $('btn-export-csv');
    btn.disabled = true;
    btn.textContent = 'Generando CSV...';

    try {
      await withLoader(async function () {
        var res = await window.TallerAPI.exportarReporteCSV(desde, hasta);
        if (!res || !res.ok || typeof res.csv !== 'string') {
          showInlineAlert(feedback, (res && res.mensaje) || 'No se pudo generar el archivo CSV.', 'error');
          return;
        }

        var csvContent = res.csv.charCodeAt(0) === 0xfeff ? res.csv : '\uFEFF' + res.csv;
        var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = res.filename || 'reporte_taller_soldadura_' + desde + '_a_' + hasta + '.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1500);

        var rowCount = Array.isArray(res.rows)
          ? res.rows.length
          : typeof res.total === 'number'
            ? res.total
            : typeof res.rows === 'number'
              ? res.rows
              : 0;
        showInlineAlert(
          feedback,
          'Reporte descargado correctamente (' + rowCount + (rowCount === 1 ? ' registro' : ' registros') + ' del ' + desde + ' al ' + hasta + ').',
          'success'
        );
        showToast('Reporte CSV descargado.', 'success');
      }, 'Generando reporte CSV...');
    } catch (err) {
      showInlineAlert(feedback, 'Error al exportar CSV: ' + (err && err.message ? err.message : ''), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '⬇ Exportar reporte CSV';
    }
  }

  function renderBitacoraTable() {
    var tbody = $('bitacora-table-body');
    var query = normalizeText(state.bitacoraSearch);

    var rows = state.bitacora
      .map(normalizeBitacoraRow)
      .filter(function (row) {
        if (!query) return true;
        var hay = normalizeText([row.usuario, row.accion, row.detalle, row.creado_en].join(' '));
        return hay.indexOf(query) !== -1;
      });

    if (rows.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="4" style="text-align: center; padding: 22px; color: var(--adm-muted);">No hay movimientos registrados en la bitácora para este filtro.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(function (row) {
        return (
          '<tr>' +
          '  <td style="white-space: nowrap;">' +
          escapeHTML(formatDateTimeES(row.creado_en)) +
          '</td>' +
          '  <td><strong>' +
          escapeHTML(row.usuario) +
          '</strong></td>' +
          '  <td><span class="adm-badge adm-badge-tipo">' +
          escapeHTML(row.accion) +
          '</span></td>' +
          '  <td>' +
          escapeHTML(row.detalle) +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  /* -------------------- Enlace de eventos -------------------- */

  function bindEvents() {
    // Mostrar / ocultar contraseña
    $('toggle-admin-password').addEventListener('click', function () {
      var input = $('admin-password');
      var openIcon = $('eye-icon-open');
      var closedIcon = $('eye-icon-closed');
      var isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      openIcon.hidden = isHidden;
      closedIcon.hidden = !isHidden;
      this.setAttribute('aria-pressed', isHidden ? 'true' : 'false');
      this.setAttribute('aria-label', isHidden ? 'Ocultar contraseña' : 'Mostrar contraseña');
    });

    // Formulario de login administrativo
    $('admin-login-form').addEventListener('submit', function (evt) {
      evt.preventDefault();
      handleAdminLogin($('admin-email').value, $('admin-password').value);
    });

    // Accesos rápidos demo
    document.querySelectorAll('.demo-quick-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var email = btn.getAttribute('data-demo-email');
        var pass = btn.getAttribute('data-demo-pass');
        $('admin-email').value = email;
        $('admin-password').value = pass;
        handleAdminLogin(email, pass);
      });
    });

    // Cerrar sesión
    $('btn-logout').addEventListener('click', async function () {
      await withLoader(async function () {
        if (window.TallerAuth && typeof window.TallerAuth.cerrarSesion === 'function') {
          window.TallerAuth.cerrarSesion();
        }
        showAuthGate('Has cerrado sesión correctamente.', 'info');
      }, 'Cerrando sesión...');
      showToast('Sesión cerrada.', 'info');
    });

    // Actualizar datos manualmente
    $('btn-refresh-all').addEventListener('click', async function () {
      await loadAllData({ showLoader: true, message: 'Actualizando vista...' });
      showToast('Datos actualizados.', 'info');
    });

    // Reiniciar datos demo (solo DEMO_MODE)
    $('btn-reset-demo').addEventListener('click', async function () {
      if (!window.TallerAPI || typeof window.TallerAPI.resetDemoData !== 'function') return;
      if (!window.confirm('¿Deseas restaurar todos los datos de ejemplo a su estado inicial?')) return;
      try {
        await withLoader(async function () {
          await window.TallerAPI.resetDemoData();
          await loadAllData({ showLoader: false });
        }, 'Actualizando vista...');
        showToast('Datos de ejemplo restaurados.', 'success');
      } catch (err) {
        showToast('No se pudieron restaurar los datos demo.', 'error');
      }
    });

    // KPIs clicables para saltar de pestaña
    document.querySelectorAll('[data-jump-tab]').forEach(function (card) {
      card.addEventListener('click', function () {
        switchTab(card.getAttribute('data-jump-tab'));
      });
    });

    // Botones de pestañas
    document.querySelectorAll('.admin-tab-btn[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    // Pestaña 1: acciones aprobar / rechazar (delegado)
    $('pending-requests-list').addEventListener('click', function (evt) {
      var btn = evt.target.closest('button[data-resolve-action]');
      if (!btn) return;
      var id = btn.getAttribute('data-res-id');
      var action = btn.getAttribute('data-resolve-action');
      handleResolveRequest(id, action, btn);
    });

    // Pestaña 1: filtro historial
    document.querySelectorAll('[data-status-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.historyStatusFilter = btn.getAttribute('data-status-filter');
        document.querySelectorAll('[data-status-filter]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        renderHistoryTable();
      });
    });

    $('history-search').addEventListener('input', function () {
      state.historySearch = this.value;
      renderHistoryTable();
    });

    // Pestaña 2: horarios
    $('new-schedule-form').addEventListener('submit', handleAddSchedule);

    $('schedules-by-day').addEventListener('click', function (evt) {
      var toggleBtn = evt.target.closest('button[data-toggle-sched]');
      if (toggleBtn) {
        handleToggleSchedule(
          toggleBtn.getAttribute('data-toggle-sched'),
          toggleBtn.getAttribute('data-next-active') === '1',
          toggleBtn
        );
        return;
      }

      var editBtn = evt.target.closest('button[data-start-edit-sched]');
      if (editBtn) {
        state.editingScheduleId = Number(editBtn.getAttribute('data-start-edit-sched'));
        renderSchedulesByDay();
        return;
      }

      var cancelBtn = evt.target.closest('button[data-cancel-edit-sched]');
      if (cancelBtn) {
        state.editingScheduleId = null;
        renderSchedulesByDay();
      }
    });

    $('schedules-by-day').addEventListener('submit', function (evt) {
      var form = evt.target.closest('form[data-edit-schedule-form]');
      if (!form) return;
      evt.preventDefault();
      handleSaveEditedSchedule(form);
    });

    // Pestaña 3: almacén
    document.querySelectorAll('[data-inv-type]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.invTypeFilter = btn.getAttribute('data-inv-type');
        document.querySelectorAll('[data-inv-type]').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        renderInventoryTable();
      });
    });

    $('inventory-only-out').addEventListener('change', function () {
      state.invOnlyOut = this.checked;
      renderInventoryTable();
    });

    $('inventory-search').addEventListener('input', function () {
      state.invSearch = this.value;
      renderInventoryTable();
    });

    $('btn-new-item').addEventListener('click', function () {
      openItemModal(null);
    });

    $('inventory-table-body').addEventListener('click', function (evt) {
      var stepBtn = evt.target.closest('button[data-stock-step]');
      if (stepBtn) {
        var idItem = Number(stepBtn.getAttribute('data-item-id'));
        var delta = Number(stepBtn.getAttribute('data-stock-step'));
        var item = findItemById(idItem);
        if (!item) return;
        var currentEx = toInt(item.existencia || 0);
        var nextStock = Math.max(0, currentEx + delta);
        handleAdjustStock(idItem, nextStock, stepBtn);
        return;
      }

      var saveStockBtn = evt.target.closest('button[data-stock-save]');
      if (saveStockBtn) {
        var saveId = Number(saveStockBtn.getAttribute('data-stock-save'));
        var input = document.querySelector('input[data-stock-input="' + saveId + '"]');
        if (!input) return;
        handleAdjustStock(saveId, Number(input.value), saveStockBtn);
        return;
      }

      var editItemBtn = evt.target.closest('button[data-edit-item]');
      if (editItemBtn) {
        var editItem = findItemById(Number(editItemBtn.getAttribute('data-edit-item')));
        if (editItem) openItemModal(editItem);
        return;
      }

      var toggleItemBtn = evt.target.closest('button[data-toggle-item]');
      if (toggleItemBtn) {
        handleToggleItemActive(Number(toggleItemBtn.getAttribute('data-toggle-item')), toggleItemBtn);
      }
    });

    $('inventory-table-body').addEventListener('keydown', function (evt) {
      if (evt.key !== 'Enter') return;
      var input = evt.target.closest('input[data-stock-input]');
      if (!input) return;
      evt.preventDefault();
      var idItem = Number(input.getAttribute('data-stock-input'));
      handleAdjustStock(idItem, Number(input.value), null);
    });

    // Modal ítem de almacén
    $('item-modal-form').addEventListener('submit', handleSaveItemModal);
    $('item-modal-close').addEventListener('click', closeItemModal);
    $('item-modal-cancel').addEventListener('click', closeItemModal);
    $('item-modal-backdrop').addEventListener('click', function (evt) {
      if (evt.target === this) closeItemModal();
    });
    document.addEventListener('keydown', function (evt) {
      if (evt.key === 'Escape' && !$('item-modal-backdrop').hidden) {
        closeItemModal();
      }
    });

    // Pestaña 4: asistencia
    document.querySelectorAll('[data-att-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-att-mode');
        setAttendanceMode(mode);
      });
    });

    $('attendance-date').addEventListener('change', function () {
      state.attDate = this.value || getTodayISO();
      renderAttendanceTable();
    });

    $('btn-att-today').addEventListener('click', function () {
      state.attDate = getTodayISO();
      $('attendance-date').value = state.attDate;
      setAttendanceMode('fecha');
    });

    $('attendance-table-body').addEventListener('click', function (evt) {
      var switchAllBtn = evt.target.closest('#btn-switch-att-all');
      if (switchAllBtn) {
        setAttendanceMode('todas');
        return;
      }

      var attBtn = evt.target.closest('button[data-att-action]');
      if (!attBtn) return;
      handleAttendanceAction(
        attBtn.getAttribute('data-att-action'),
        attBtn.getAttribute('data-res-id'),
        attBtn
      );
    });

    // Pestaña 4: CSV y bitácora
    $('export-csv-form').addEventListener('submit', handleExportCSV);
    $('bitacora-search').addEventListener('input', function () {
      state.bitacoraSearch = this.value;
      renderBitacoraTable();
    });
  }

  function setAttendanceMode(mode) {
    state.attMode = mode;
    document.querySelectorAll('[data-att-mode]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-att-mode') === mode);
    });
    $('att-date-controls').hidden = mode !== 'fecha';
    renderAttendanceTable();
  }

  /* -------------------- Inicio -------------------- */

  function init() {
    var demo = isDemoMode();
    $('demo-badge').hidden = !demo;
    $('admin-demo-box').hidden = !demo;
    if (demo && window.TallerAPI && typeof window.TallerAPI.resetDemoData === 'function') {
      $('btn-reset-demo').hidden = false;
    }

    var today = getTodayISO();
    state.attDate = today;
    $('attendance-date').value = today;
    $('csv-desde').value = addDaysISO(today, -30);
    $('csv-hasta').value = addDaysISO(today, 30);

    bindEvents();
    checkInitialSession();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
