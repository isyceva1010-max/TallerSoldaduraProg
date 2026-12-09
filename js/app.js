(function () {
  'use strict';

  var DIAS_SEMANA = [
    '',
    'Lunes',
    'Martes',
    'Miércoles',
    'Jueves',
    'Viernes',
    'Sábado',
    'Domingo'
  ];

  var ESTADO_LABELS = {
    pendiente: 'Pendiente',
    autorizada: 'Autorizada',
    rechazada: 'Rechazada',
    cancelada: 'Cancelada'
  };
  var REGLAMENTO_ACCEPTANCE_MESSAGE = 'Debes aceptar los términos del Reglamento del Laboratorio de Ingenierías para continuar.';
  var RANDOM_NOMBRE_PLACEHOLDERS = [
    'Illari Quispe Ruiz',
    'Elizabeth Caledonia Ashe',
    'Lúcio Correia dos Santos',
    'Gabriel Reyes',
    'Niran Pruksamanee',
    'Vaira Singhania'
  ];
  var SOFT_LOCK_HEARTBEAT_MS = 60000;
  var SOFT_LOCK_POLL_MS = 15000;
  var SOFT_LOCK_DEBOUNCE_MS = 400;

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getLocalDateISO(dateObj) {
    var d = dateObj || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function getInitialBusinessDateISO() {
    var d = new Date();
    var day = d.getDay(); // 0=Dom, 6=Sab
    if (day === 6) {
      d.setDate(d.getDate() + 2);
    } else if (day === 0) {
      d.setDate(d.getDate() + 1);
    }
    return getLocalDateISO(d);
  }

  function getDayOfWeekISO(dateISO) {
    var parts = String(dateISO || '').split('-');
    if (parts.length !== 3) {
      return 0;
    }
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var jsDay = d.getDay();
    return jsDay === 0 ? 7 : jsDay;
  }

  function normalizeTime(timeStr) {
    if (!timeStr) {
      return '';
    }
    var str = String(timeStr).trim();
    var match = /^(\d{1,2}):(\d{2})/.exec(str);
    if (!match) {
      return str;
    }
    return pad2(Number(match[1])) + ':' + match[2];
  }

  function timeToMinutes(timeStr) {
    var norm = normalizeTime(timeStr);
    var parts = norm.split(':');
    if (parts.length !== 2) {
      return 0;
    }
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  function timesOverlap(startA, endA, startB, endB) {
    var a1 = timeToMinutes(startA);
    var a2 = timeToMinutes(endA);
    var b1 = timeToMinutes(startB);
    var b2 = timeToMinutes(endB);
    return a1 < b2 && a2 > b1;
  }

  function formatDateLong(dateISO) {
    var parts = String(dateISO || '').split('-');
    if (parts.length !== 3) {
      return dateISO || '';
    }
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    try {
      return new Intl.DateTimeFormat('es-MX', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }).format(d);
    } catch (err) {
      return dateISO;
    }
  }

  function capitalize(text) {
    if (!text) {
      return '';
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function getInitials(name) {
    var clean = String(name || '').trim();
    if (!clean) {
      return 'U';
    }
    var parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toInt(value) {
    var num = Number(value);
    if (!isFinite(num) || isNaN(num)) {
      return 0;
    }
    if (num <= 0) {
      return 0;
    }
    if (num < 1) {
      return 1;
    }
    return Math.floor(num);
  }

  function formatQty(value) {
    return String(toInt(value));
  }

  function getTypeMeta(tipo) {
    var normalized = String(tipo || '').toLowerCase();
    if (normalized === 'consumible') {
      return { label: 'Consumible', badgeClass: 'badge-consumible' };
    }
    if (normalized === 'epp') {
      return { label: 'EPP', badgeClass: 'badge-epp' };
    }
    return { label: 'Herramienta', badgeClass: 'badge-herramienta' };
  }

  function normalizeBadgeText(value) {
    return String(value || '').trim().toLowerCase();
  }

  function getItemDescription(item) {
    var raw = item && typeof item.descripcion === 'string' ? item.descripcion.trim() : '';
    if (raw) {
      return raw;
    }
    if (window.TallerDataUtils && typeof window.TallerDataUtils.getDescripcionItem === 'function') {
      return window.TallerDataUtils.getDescripcionItem(item && item.id_item, '');
    }
    return '';
  }

  function isLowStockItem(item, effectiveStock, maxStock) {
    if (effectiveStock <= 0) {
      return false;
    }
    var obs = String((item && item.observaciones) || '').trim();
    if (/^\[STOCK BAJO\]/i.test(obs)) {
      return true;
    }
    if (effectiveStock <= 2) {
      return true;
    }
    if (maxStock && maxStock > 0 && (effectiveStock / maxStock) <= 0.25) {
      return true;
    }
    return false;
  }

  function generateRandomMatriculaPlaceholder() {
    var num;
    do {
      num = 100000 + Math.floor(Math.random() * 900000);
    } while (num === 188768);
    return 'Ej. ' + String(num);
  }

  function generateRandomNombrePlaceholder() {
    var idx = Math.floor(Math.random() * RANDOM_NOMBRE_PLACEHOLDERS.length);
    return 'Ej. ' + RANDOM_NOMBRE_PLACEHOLDERS[idx];
  }

  function normalizeMaterialInfo(item) {
    var nested = item && (item.almacen || item.item || {});
    return {
      id_item: item.id_item || nested.id_item,
      nombre: item.nombre || nested.nombre || ('Ítem #' + (item.id_item || '')),
      tipo: item.tipo || nested.tipo || '',
      subcategoria: item.subcategoria || nested.subcategoria || '',
      unidad: item.unidad || nested.unidad || 'pza',
      cantidad: toInt(item.cantidad || 0)
    };
  }

  document.addEventListener('DOMContentLoaded', function () {
    var config = window.APP_CONFIG || {};
    var auth = window.TallerAuth;
    var api = window.TallerAPI;

    if (!auth || !api) {
      var fallbackAlert = document.getElementById('global-alert');
      var fallbackText = document.getElementById('global-alert-text');
      if (fallbackAlert && fallbackText) {
        fallbackText.textContent = 'No se pudieron cargar los módulos del sistema (auth/api). Recarga la página.';
        fallbackAlert.hidden = false;
      }
      return;
    }

    var state = {
      currentStep: 1,
      session: null,
      monitorStarted: false,
      date: getInitialBusinessDateISO(),
      selectedSlot: null, // { id_horario, hora_apertura, hora_cierre, label }
      horariosCache: [],
      reservacionesDia: [],
      bloqueosFecha: [],
      bloqueosGlobales: [],
      lockToken: typeof api.getSessionLockToken === 'function' ? api.getSessionLockToken() : '',
      activeLock: false,
      heartbeatTimer: null,
      pollLocksTimer: null,
      materialsSyncTimer: null,
      almacen: [],
      categoryFilter: 'todos',
      materialsExpanded: false,
      quantities: {}, // { [id_item]: number }
      confirmed: false,
      submitting: false,
      loggingIn: false
    };

    var el = {
      demoBadge: document.getElementById('demo-badge'),
      demoPanel: document.getElementById('demo-panel'),
      userNav: document.getElementById('user-nav'),
      navUserAvatar: document.getElementById('nav-user-avatar'),
      navUserName: document.getElementById('nav-user-name'),
      navAdminLink: document.getElementById('nav-admin-link'),
      btnMyRequests: document.getElementById('btn-my-requests'),
      btnLogout: document.getElementById('btn-logout'),

      globalAlert: document.getElementById('global-alert'),
      globalAlertText: document.getElementById('global-alert-text'),
      globalAlertClose: document.getElementById('global-alert-close'),
      adminShortcutBanner: document.getElementById('admin-shortcut-banner'),

      panels: document.querySelectorAll('[data-step]'),
      progressSteps: document.querySelectorAll('[data-progress-step]'),

      loginForm: document.getElementById('login-form'),
      nombre: document.getElementById('login-nombre'),
      email: document.getElementById('email'),
      matricula: document.getElementById('login-matricula'),
      loginMessage: document.getElementById('login-message'),
      loginSubmit: document.getElementById('login-submit'),
      reglamentoAcceptance: document.getElementById('reglamento-acceptance'),
      reglamentoAcceptanceLabel: document.getElementById('reglamento-acceptance-label'),
      openReglamentoBtn: document.getElementById('open-reglamento-btn'),
      reglamentoModal: document.getElementById('reglamento-modal'),
      closeReglamentoModal: document.getElementById('close-reglamento-modal'),
      closeReglamentoFooter: document.getElementById('close-reglamento-footer'),
      acceptReglamentoBtn: document.getElementById('accept-reglamento-btn'),
      softLockBanner: document.getElementById('soft-lock-banner'),
      softLockBannerText: document.getElementById('soft-lock-banner-text'),

      requestDate: document.getElementById('request-date'),
      scheduleDayLabel: document.getElementById('schedule-day-label'),
      selectedSlot: document.getElementById('selected-slot'),
      slotsList: document.getElementById('slots-list'),
      scheduleMessage: document.getElementById('schedule-message'),
      btnStep2Requests: document.getElementById('btn-step2-requests'),
      scheduleNext: document.getElementById('schedule-next'),

      materialSearch: document.getElementById('material-search'),
      categoryPills: document.querySelectorAll('[data-category]'),
      eppFilterCapsule: document.querySelector('.epp-filter-capsule'),
      eppInfoButton: document.getElementById('epp-info-btn'),
      eppInfoPopover: document.getElementById('epp-info-popover'),
      materialsCount: document.getElementById('materials-count'),
      btnClearMaterials: document.getElementById('btn-clear-materials'),
      materialsList: document.getElementById('materials-list'),
      materialsExpandWrap: document.getElementById('materials-expand-wrap'),
      btnToggleMaterials: document.getElementById('btn-toggle-materials'),
      materialsExpandLabel: document.getElementById('materials-expand-label'),
      materialsNext: document.getElementById('materials-next'),

      requestSummary: document.getElementById('request-summary'),
      confirmError: document.getElementById('confirm-error'),
      confirmationActions: document.getElementById('confirmation-actions'),
      confirmRequest: document.getElementById('confirm-request'),
      confirmationSuccess: document.getElementById('confirmation-success'),
      successFolio: document.getElementById('success-folio'),
      successExtraNote: document.getElementById('success-extra-note'),
      btnNewRequest: document.getElementById('btn-new-request'),
      btnGoMyRequests: document.getElementById('btn-go-my-requests'),

      myRequestsModal: document.getElementById('my-requests-modal'),
      myRequestsList: document.getElementById('my-requests-list'),
      closeMyRequests: document.getElementById('close-my-requests'),
      closeMyRequestsFooter: document.getElementById('close-my-requests-footer'),
      refreshMyRequests: document.getElementById('refresh-my-requests'),

      printReceipt: document.getElementById('print-receipt'),
      toastContainer: document.getElementById('toast-container')
    };

    /* ----------------------------------------------------------
       UTILIDADES DE UI (TOASTS, MENSAJES, ALERTAS)
       ---------------------------------------------------------- */

    function showToast(message, type) {
      if (!el.toastContainer) {
        return;
      }
      var toast = document.createElement('div');
      toast.className = 'toast toast-' + (type || 'info');
      toast.textContent = message;
      el.toastContainer.appendChild(toast);

      window.setTimeout(function () {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      }, 4200);
    }

    function showGlobalAlert(message, type) {
      if (!el.globalAlert || !el.globalAlertText) {
        return;
      }
      el.globalAlert.className = 'alert alert-' + (type || 'warning');
      el.globalAlertText.textContent = message;
      el.globalAlert.hidden = false;
    }

    function hideGlobalAlert() {
      if (el.globalAlert) {
        el.globalAlert.hidden = true;
      }
    }

    function setMessage(element, message, isError) {
      if (!element) {
        return;
      }
      element.textContent = message || '';
      element.classList.toggle('is-error', Boolean(isError));
    }

    function setButtonLoading(button, isLoading, loadingText, defaultText) {
      if (!button) {
        return;
      }
      button.disabled = Boolean(isLoading);
      var labelSpan = button.querySelector('.uiv-next-label');
      if (labelSpan) {
        labelSpan.textContent = isLoading ? loadingText : defaultText;
        return;
      }
      if (isLoading) {
        button.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>' + escapeHtml(loadingText) + '</span>';
      } else {
        button.textContent = defaultText;
      }
    }

    function hasAcceptedReglamento() {
      return Boolean(el.reglamentoAcceptance && el.reglamentoAcceptance.checked);
    }

    function syncLoginSubmitState() {
      if (el.loginSubmit) {
        el.loginSubmit.disabled = state.loggingIn || !hasAcceptedReglamento();
      }
    }

    function validateReglamentoAcceptance() {
      if (hasAcceptedReglamento()) {
        if (el.reglamentoAcceptanceLabel) {
          el.reglamentoAcceptanceLabel.classList.remove('is-invalid');
        }
        if (el.reglamentoAcceptance) {
          el.reglamentoAcceptance.removeAttribute('aria-invalid');
        }
        return true;
      }

      setMessage(el.loginMessage, REGLAMENTO_ACCEPTANCE_MESSAGE, true);
      if (el.reglamentoAcceptanceLabel) {
        el.reglamentoAcceptanceLabel.classList.add('is-invalid');
      }
      if (el.reglamentoAcceptance) {
        el.reglamentoAcceptance.setAttribute('aria-invalid', 'true');
        el.reglamentoAcceptance.focus();
      }
      syncLoginSubmitState();
      return false;
    }

    function resetReglamentoAcceptance() {
      if (el.reglamentoAcceptance) {
        el.reglamentoAcceptance.checked = false;
        el.reglamentoAcceptance.removeAttribute('aria-invalid');
      }
      if (el.reglamentoAcceptanceLabel) {
        el.reglamentoAcceptanceLabel.classList.remove('is-invalid');
      }
      syncLoginSubmitState();
    }

    function applyRandomLoginPlaceholders() {
      if (el.nombre) {
        el.nombre.placeholder = generateRandomNombrePlaceholder();
      }
      if (el.matricula) {
        el.matricula.placeholder = generateRandomMatriculaPlaceholder();
      }
    }

    function openReglamentoModal() {
      if (!el.reglamentoModal) {
        return;
      }
      el.reglamentoModal.classList.add('is-open');
    }

    function closeReglamentoModal() {
      if (!el.reglamentoModal) {
        return;
      }
      el.reglamentoModal.classList.remove('is-open');
    }

    function updateSoftLockBanner() {
      if (!el.softLockBanner || !el.softLockBannerText) {
        return;
      }
      var visible = Boolean(
        state.activeLock &&
        state.selectedSlot &&
        state.date &&
        state.currentStep >= 2 &&
        state.currentStep <= 4 &&
        !state.confirmed
      );
      el.softLockBanner.hidden = !visible;
      if (visible) {
        el.softLockBannerText.textContent =
          'Apartado temporal activo para el ' + formatDateLong(state.date) +
          ' (' + state.selectedSlot.label + ') mientras completas tu solicitud.';
      }
    }

    function stopHeartbeatTimer() {
      if (state.heartbeatTimer) {
        window.clearInterval(state.heartbeatTimer);
        state.heartbeatTimer = null;
      }
    }

    function stopPollLocksTimer() {
      if (state.pollLocksTimer) {
        window.clearInterval(state.pollLocksTimer);
        state.pollLocksTimer = null;
      }
    }

    function clearMaterialsSyncTimer() {
      if (state.materialsSyncTimer) {
        window.clearTimeout(state.materialsSyncTimer);
        state.materialsSyncTimer = null;
      }
    }

    function buildSelectedMaterialsLockPayload() {
      var list = [];
      Object.keys(state.quantities).forEach(function (idKey) {
        var qty = toInt(state.quantities[idKey] || 0);
        if (qty > 0) {
          list.push({ id_item: Number(idKey), cantidad: qty });
        }
      });
      return list;
    }

    function ensureHeartbeatTimer() {
      if (state.heartbeatTimer || !state.activeLock || state.confirmed) {
        return;
      }
      state.heartbeatTimer = window.setInterval(function () {
        if (!state.session || !state.selectedSlot || state.confirmed || state.currentStep < 2) {
          stopHeartbeatTimer();
          return;
        }
        syncSoftLock({ showConflictToast: false });
      }, SOFT_LOCK_HEARTBEAT_MS);
    }

    function ensurePollLocksTimer() {
      if (state.pollLocksTimer) {
        return;
      }
      state.pollLocksTimer = window.setInterval(function () {
        if (!state.session || state.confirmed) {
          return;
        }
        if (state.currentStep === 2) {
          loadAndRenderSlots(true);
        } else if (state.currentStep === 3) {
          loadAndRenderMaterials(true);
        }
      }, SOFT_LOCK_POLL_MS);
    }

    async function syncSoftLock(options) {
      var opts = options || {};
      if (!state.session || !state.session.usuario || !state.selectedSlot || !state.date || state.confirmed) {
        return { ok: false, skipped: true };
      }
      if (typeof api.adquirirORenovarBloqueo !== 'function') {
        return { ok: true, degradado: true };
      }

      var res = await api.adquirirORenovarBloqueo({
        token_sesion: state.lockToken,
        id_usuario: state.session.usuario.id_usuario,
        fecha_uso: state.date,
        hora_entrada: state.selectedSlot.hora_apertura,
        hora_salida: state.selectedSlot.hora_cierre,
        materiales: buildSelectedMaterialsLockPayload()
      });

      if (res && res.conflictoHorario) {
        state.activeLock = false;
        state.selectedSlot = null;
        stopHeartbeatTimer();
        updateSoftLockBanner();
        if (opts.showConflictToast !== false) {
          showToast(res.mensaje || 'Este horario está en proceso de reserva por otro alumno.', 'warning');
          setMessage(el.scheduleMessage, res.mensaje || 'Este horario está en proceso de reserva por otro alumno.', true);
        }
        if (state.currentStep === 2) {
          await loadAndRenderSlots(true);
        } else if (state.currentStep >= 3) {
          showStep(2);
        }
        return res;
      }

      state.activeLock = !(res && res.degradado);
      updateSoftLockBanner();
      if (state.activeLock) {
        ensureHeartbeatTimer();
      }
      return res || { ok: true };
    }

    function scheduleMaterialsSync() {
      clearMaterialsSyncTimer();
      if (!state.session || !state.selectedSlot || state.confirmed) {
        return;
      }
      state.materialsSyncTimer = window.setTimeout(function () {
        state.materialsSyncTimer = null;
        syncSoftLock({ showConflictToast: false });
      }, SOFT_LOCK_DEBOUNCE_MS);
    }

    function releaseCurrentLock() {
      clearMaterialsSyncTimer();
      stopHeartbeatTimer();
      var hadLock = Boolean(state.activeLock);
      state.activeLock = false;
      updateSoftLockBanner();
      if (hadLock && typeof api.liberarBloqueo === 'function') {
        api.liberarBloqueo(state.lockToken);
      }
    }

    function setEppInfoPopover(isOpen) {
      if (!el.eppInfoButton || !el.eppInfoPopover) {
        return;
      }
      el.eppInfoPopover.hidden = !isOpen;
      el.eppInfoButton.setAttribute('aria-expanded', String(isOpen));
      if (!isOpen) {
        el.eppInfoPopover.style.transform = '';
        return;
      }
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(positionEppInfoPopover);
      } else {
        positionEppInfoPopover();
      }
    }

    function positionEppInfoPopover() {
      if (!el.eppInfoPopover || el.eppInfoPopover.hidden) {
        return;
      }
      el.eppInfoPopover.style.transform = '';
      var rect = el.eppInfoPopover.getBoundingClientRect();
      var viewportWidth = window.innerWidth || document.documentElement.clientWidth;
      var viewportPadding = 12;
      var shift = 0;

      if (rect.left < viewportPadding) {
        shift = viewportPadding - rect.left;
      } else if (rect.right > viewportWidth - viewportPadding) {
        shift = viewportWidth - viewportPadding - rect.right;
      }

      if (shift) {
        el.eppInfoPopover.style.transform = 'translateX(' + shift + 'px)';
      }
    }

    async function withLoader(asyncFn, message) {
      if (window.TallerLoader && typeof window.TallerLoader.wrap === 'function') {
        return window.TallerLoader.wrap(asyncFn, { message: message || 'Cargando...' });
      }
      return asyncFn();
    }

    /* ----------------------------------------------------------
       SESIÓN, NAVEGACIÓN E INACTIVIDAD (30 MIN)
       ---------------------------------------------------------- */

    function isStaffSession() {
      if (!state.session) {
        return false;
      }
      if (typeof auth.tieneRol === 'function') {
        return auth.tieneRol(['maestro', 'administrador']);
      }
      var roles = state.session.roles || [];
      return roles.indexOf('maestro') !== -1 || roles.indexOf('administrador') !== -1;
    }

    function updateHeaderSession() {
      var loggedIn = Boolean(state.session && state.session.usuario);
      el.userNav.hidden = !loggedIn;

      if (loggedIn) {
        var user = state.session.usuario;
        el.navUserName.textContent = user.nombre || user.correo;
        el.navUserAvatar.textContent = getInitials(user.nombre || user.correo);

        var staff = isStaffSession();
        el.navAdminLink.hidden = !staff;
        el.adminShortcutBanner.hidden = !staff;
      } else {
        el.navAdminLink.hidden = true;
        el.adminShortcutBanner.hidden = true;
      }
    }

    function resetDraftState() {
      releaseCurrentLock();
      state.selectedSlot = null;
      state.quantities = {};
      state.confirmed = false;
      state.submitting = false;
      state.categoryFilter = 'todos';
      state.materialsExpanded = false;
      if (el.materialSearch) {
        el.materialSearch.value = '';
      }
      el.categoryPills.forEach(function (pill) {
        pill.classList.toggle('is-active', pill.getAttribute('data-category') === 'todos');
      });
      setMessage(el.scheduleMessage, '', false);
      setMessage(el.confirmError, '', false);
      el.confirmationSuccess.hidden = true;
      el.confirmationActions.hidden = false;
      setButtonLoading(el.confirmRequest, false, '', 'Confirmar y enviar solicitud');
      updateSoftLockBanner();
    }

    function handleLogout(reasonMessage, isExpired) {
      releaseCurrentLock();
      stopPollLocksTimer();
      auth.cerrarSesion();
      state.session = null;
      closeMyRequestsModal();
      closeReglamentoModal();
      resetDraftState();
      if (el.nombre) {
        el.nombre.value = '';
      }
      if (el.email) {
        el.email.value = '';
      }
      if (el.matricula) {
        el.matricula.value = '';
      }
      applyRandomLoginPlaceholders();
      resetReglamentoAcceptance();
      updateHeaderSession();
      showStep(1);

      if (isExpired) {
        showGlobalAlert(
          reasonMessage || 'Tu sesión se cerró automáticamente por inactividad (30 minutos). Inicia sesión nuevamente.',
          'warning'
        );
        showToast('Sesión cerrada por inactividad.', 'warning');
      } else if (reasonMessage) {
        showToast(reasonMessage, 'info');
      }
    }

    function ensureInactivityMonitor() {
      if (state.monitorStarted || typeof auth.iniciarMonitorInactividad !== 'function') {
        return;
      }
      state.monitorStarted = true;
      var timeoutMin = Number(config.SESSION_TIMEOUT_MIN) || 30;
      auth.iniciarMonitorInactividad(function () {
        if (state.session) {
          handleLogout(
            'Tu sesión se cerró automáticamente tras ' + timeoutMin + ' minutos de inactividad. Inicia sesión nuevamente para continuar.',
            true
          );
        }
      });
    }

    function isDemoMode() {
      if (window.TallerDataUtils && typeof window.TallerDataUtils.isDemoMode === 'function') {
        return window.TallerDataUtils.isDemoMode();
      }
      return !(window.APP_CONFIG && window.APP_CONFIG.DEMO_MODE === false);
    }

    function applyDemoVisibility() {
      var isDemo = isDemoMode();
      if (el.demoBadge) {
        el.demoBadge.hidden = !isDemo;
      }
      if (el.demoPanel) {
        el.demoPanel.hidden = !isDemo;
      }
    }

    /* ----------------------------------------------------------
       CONTROL DE PASOS (1 -> 2 -> 3 -> 4)
       ---------------------------------------------------------- */

    function showStep(step) {
      if (step > 1 && !state.session) {
        step = 1;
      }
      if (step === 1) {
        releaseCurrentLock();
        stopPollLocksTimer();
      }
      if (step !== 3) {
        setEppInfoPopover(false);
      }
      state.currentStep = step;

      el.panels.forEach(function (panel) {
        var panelStep = Number(panel.getAttribute('data-step'));
        var isCurrent = panelStep === step;
        panel.hidden = !isCurrent;
        panel.classList.toggle('is-active', isCurrent);
      });

      el.progressSteps.forEach(function (progressStep) {
        var num = Number(progressStep.getAttribute('data-progress-step'));
        progressStep.classList.toggle('is-active', num === step);
        progressStep.classList.toggle('is-complete', num < step);
        var numBadge = progressStep.querySelector('.progress-number');
        if (numBadge) {
          numBadge.textContent = num < step ? '✓' : String(num);
        }
      });

      updateSoftLockBanner();

      if (step === 2) {
        ensurePollLocksTimer();
        loadAndRenderSlots(false);
      } else if (step === 3) {
        ensurePollLocksTimer();
        loadAndRenderMaterials(false);
      } else if (step === 4) {
        renderSummary();
      }

      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /* ----------------------------------------------------------
       PASO 1: LOGIN INSTITUCIONAL (CORREO @une.edu.mx + MATRÍCULA 6 DÍGITOS)
       ---------------------------------------------------------- */

    function sanitizeMatriculaInput(rawValue) {
      if (typeof auth.normalizarMatricula === 'function') {
        return auth.normalizarMatricula(rawValue);
      }
      return String(rawValue || '').replace(/\D/g, '').slice(0, 6);
    }

    function normalizeFullName(rawValue) {
      if (typeof auth.normalizarNombre === 'function') {
        return auth.normalizarNombre(rawValue);
      }
      return String(rawValue === undefined || rawValue === null ? '' : rawValue)
        .trim()
        .replace(/\s+/g, ' ');
    }

    function isValidFullName(nombre) {
      if (typeof auth.validarNombre === 'function') {
        return auth.validarNombre(nombre);
      }
      var limpio = normalizeFullName(nombre);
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

    async function performLogin(emailRaw, matriculaRaw, nombreRaw) {
      if (state.loggingIn || !validateReglamentoAcceptance()) {
        return;
      }
      var nombre = normalizeFullName(nombreRaw);
      var email = String(emailRaw || '').trim().toLowerCase();
      var matricula = String(matriculaRaw || '').trim();

      hideGlobalAlert();
      setMessage(el.loginMessage, '', false);

      if (!isValidFullName(nombre)) {
        setMessage(el.loginMessage, 'Ingresa tu nombre completo (nombre y apellido).', true);
        if (el.nombre) {
          el.nombre.focus();
        }
        return;
      }

      var domainValid = typeof auth.validarCorreoInstitucional === 'function'
        ? auth.validarCorreoInstitucional(email)
        : /^[^\s@]+@une\.edu\.mx$/i.test(email);

      if (!domainValid) {
        setMessage(el.loginMessage, 'Ingresa un correo institucional válido con el dominio @une.edu.mx.', true);
        el.email.focus();
        return;
      }

      var matriculaValid = typeof auth.validarMatricula === 'function'
        ? auth.validarMatricula(matricula)
        : /^\d{6}$/.test(matricula);

      if (!matriculaValid) {
        setMessage(el.loginMessage, 'Ingresa tu clave de exactamente 6 dígitos numéricos.', true);
        if (el.matricula) {
          el.matricula.focus();
        }
        return;
      }

      state.loggingIn = true;
      setButtonLoading(el.loginSubmit, true, 'Verificando acceso...', 'Iniciar sesión y continuar');

      try {
        var res = await withLoader(function () {
          return api.loginAlumno(email, matricula, nombre);
        }, 'Iniciando sesión...');
        if (!res || !res.ok || !res.usuario) {
          setMessage(
            el.loginMessage,
            (res && res.mensaje) || 'No se pudo validar tu correo o clave.',
            true
          );
          return;
        }

        if (!hasAcceptedReglamento()) {
          validateReglamentoAcceptance();
          return;
        }

        auth.guardarSesion({ usuario: res.usuario, roles: res.roles || [] });
        state.session = auth.getSesion() || { usuario: res.usuario, roles: res.roles || [] };
        if (el.nombre) {
          el.nombre.value = '';
        }
        if (el.matricula) {
          el.matricula.value = '';
        }
        updateHeaderSession();
        ensureInactivityMonitor();
        resetDraftState();

        var todayISO = getLocalDateISO();
        el.requestDate.min = todayISO;
        state.date = getInitialBusinessDateISO();
        el.requestDate.value = state.date;

        if (res.creado) {
          showToast('¡Bienvenido(a), ' + (res.usuario.nombre || res.usuario.correo) + '! Tu registro de alumno se creó automáticamente.', 'success');
        } else if (isStaffSession()) {
          showToast('Sesión iniciada como personal autorizado. Puedes ir al Panel Admin / Maestro o revisar la vista de alumno.', 'info');
        } else {
          showToast('Bienvenido(a), ' + (res.usuario.nombre || res.usuario.correo) + '.', 'success');
        }

        showStep(2);
      } catch (err) {
        setMessage(el.loginMessage, 'Ocurrió un error al iniciar sesión: ' + (err.message || err), true);
      } finally {
        state.loggingIn = false;
        setButtonLoading(el.loginSubmit, false, '', 'Iniciar sesión y continuar');
        syncLoginSubmitState();
      }
    }

    /* ----------------------------------------------------------
       PASO 2: FECHA Y HORARIOS EN VIVO
       ---------------------------------------------------------- */

    function isValidFutureOrTodayDate(dateISO) {
      return /^\d{4}-\d{2}-\d{2}$/.test(dateISO) && dateISO >= getLocalDateISO();
    }

    async function loadAndRenderSlots(silent) {
      var todayISO = getLocalDateISO();
      el.requestDate.min = todayISO;

      if (!isValidFutureOrTodayDate(state.date)) {
        el.slotsList.innerHTML = '<div class="closed-day-box"><strong>Fecha no válida</strong>Selecciona una fecha a partir de hoy (' + escapeHtml(todayISO) + ') para consultar horarios.</div>';
        el.selectedSlot.textContent = 'Selecciona una fecha válida';
        el.selectedSlot.classList.remove('is-selected');
        return;
      }

      var dayNum = getDayOfWeekISO(state.date);
      el.scheduleDayLabel.textContent = 'Horarios para ' + (DIAS_SEMANA[dayNum] || '') + ' (' + formatDateLong(state.date) + ')';
      if (!silent) {
        el.slotsList.innerHTML = '<p class="empty-results">Consultando disponibilidad de horarios...</p>';
      }

      try {
        var task = function () {
          var promises = [
            api.getHorariosApertura(),
            api.getReservacionesPorFecha(state.date)
          ];
          if (typeof api.getBloqueosActivos === 'function') {
            promises.push(api.getBloqueosActivos(state.date));
          }
          return Promise.all(promises);
        };
        var results = silent ? await task() : await withLoader(task, 'Consultando horarios...');
        state.horariosCache = Array.isArray(results[0]) ? results[0] : [];
        state.reservacionesDia = Array.isArray(results[1]) ? results[1] : [];
        state.bloqueosFecha = Array.isArray(results[2]) ? results[2] : [];
        renderSlots();
      } catch (err) {
        if (!silent) {
          el.slotsList.innerHTML = '<div class="closed-day-box"><strong>Error al cargar horarios</strong>' + escapeHtml(err.message || 'Intenta nuevamente en unos segundos.') + '</div>';
        }
      }
    }

    function renderSlots() {
      var dayNum = getDayOfWeekISO(state.date);
      var activeSlots = state.horariosCache
        .filter(function (h) {
          return Number(h.dia_semana) === dayNum && h.activo === true;
        })
        .sort(function (a, b) {
          return timeToMinutes(a.hora_apertura) - timeToMinutes(b.hora_apertura);
        });

      el.slotsList.innerHTML = '';

      if (!activeSlots.length) {
        state.selectedSlot = null;
        el.selectedSlot.textContent = 'Taller cerrado en esta fecha';
        el.selectedSlot.classList.remove('is-selected');
        var closedBox = document.createElement('div');
        closedBox.className = 'closed-day-box';
        closedBox.innerHTML =
          '<strong>El taller permanece cerrado el ' + escapeHtml(DIAS_SEMANA[dayNum] || 'día seleccionado') + '</strong>' +
          'No existen franjas activas configuradas para esta fecha. Selecciona otro día hábil (por ejemplo, de lunes a viernes).';
        el.slotsList.appendChild(closedBox);
        return;
      }

      var currentUserId = state.session && state.session.usuario ? Number(state.session.usuario.id_usuario) : null;
      var selectedStillValid = false;

      activeSlots.forEach(function (slot) {
        var start = normalizeTime(slot.hora_apertura);
        var end = normalizeTime(slot.hora_cierre);
        var label = start + ' - ' + end;

        var overlapping = state.reservacionesDia.filter(function (res) {
          return timesOverlap(start, end, res.hora_entrada, res.hora_salida);
        });

        var isOccupied = overlapping.some(function (res) {
          return res.estado === 'autorizada';
        });

        var lockedByOther = !isOccupied && state.bloqueosFecha.some(function (lock) {
          return lock &&
            lock.token_sesion !== state.lockToken &&
            timesOverlap(start, end, lock.hora_entrada, lock.hora_salida);
        });

        var ownPending = !isOccupied && !lockedByOther && overlapping.some(function (res) {
          return res.estado === 'pendiente' && currentUserId && Number(res.id_alumno) === currentUserId;
        });

        var otherPending = !isOccupied && !lockedByOther && !ownPending && overlapping.some(function (res) {
          return res.estado === 'pendiente';
        });

        var isSelected = Boolean(
          !isOccupied &&
          !lockedByOther &&
          state.selectedSlot &&
          state.selectedSlot.hora_apertura === start &&
          state.selectedSlot.hora_cierre === end
        );

        if (isSelected) {
          selectedStillValid = true;
        }

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot-button';

        var timeSpan = document.createElement('span');
        timeSpan.className = 'slot-time';
        timeSpan.textContent = label;

        var statusSpan = document.createElement('span');
        statusSpan.className = 'slot-status';

        if (isOccupied) {
          btn.disabled = true;
          btn.classList.add('is-occupied');
          btn.setAttribute('aria-label', label + ', ocupado');
          statusSpan.textContent = 'Ocupado';
        } else if (lockedByOther) {
          btn.disabled = true;
          btn.classList.add('is-locked');
          btn.setAttribute('aria-label', label + ', en proceso de reserva');
          statusSpan.textContent = 'En proceso de reserva';
        } else {
          if (ownPending) {
            btn.classList.add('is-pending');
            statusSpan.textContent = 'Tu solicitud pendiente';
          } else if (otherPending) {
            btn.classList.add('is-pending');
            statusSpan.textContent = 'En revisión';
          } else {
            statusSpan.textContent = 'Disponible';
          }

          btn.classList.toggle('is-selected', isSelected);
          btn.setAttribute('aria-pressed', String(isSelected));
          btn.addEventListener('click', function () {
            state.selectedSlot = {
              id_horario: slot.id_horario,
              hora_apertura: start,
              hora_cierre: end,
              label: label
            };
            setMessage(el.scheduleMessage, '', false);
            renderSlots();
            syncSoftLock({ showConflictToast: true });
          });
        }

        btn.appendChild(timeSpan);
        btn.appendChild(statusSpan);
        el.slotsList.appendChild(btn);
      });

      if (!selectedStillValid) {
        if (state.selectedSlot) {
          releaseCurrentLock();
        }
        state.selectedSlot = null;
      }

      el.selectedSlot.textContent = state.selectedSlot
        ? 'Horario seleccionado: ' + state.selectedSlot.label
        : 'Selecciona un horario disponible';
      el.selectedSlot.classList.toggle('is-selected', Boolean(state.selectedSlot));
      updateSoftLockBanner();
    }

    /* ----------------------------------------------------------
       PASO 3: HERRAMIENTAS Y CONSUMIBLES (ALMACÉN EN VIVO)
       ---------------------------------------------------------- */

    function getLockedByOthersMap() {
      var lockedMap = {};
      (state.bloqueosGlobales || []).forEach(function (lock) {
        if (!lock || lock.token_sesion === state.lockToken) {
          return;
        }
        (lock.materiales || []).forEach(function (mat) {
          var idItem = Number(mat && mat.id_item);
          var qty = toInt(mat && mat.cantidad);
          if (!isNaN(idItem) && idItem > 0 && qty > 0) {
            lockedMap[idItem] = (lockedMap[idItem] || 0) + qty;
          }
        });
      });
      return lockedMap;
    }

    async function loadAndRenderMaterials(silent) {
      if (!silent) {
        el.materialsList.innerHTML = '<p class="empty-results">Cargando existencia actual del almacén...</p>';
      }

      try {
        var task = function () {
          var promises = [api.getAlmacen(false)];
          if (typeof api.getBloqueosActivos === 'function') {
            promises.push(api.getBloqueosActivos());
          }
          return Promise.all(promises);
        };
        var results = silent ? await task() : await withLoader(task, 'Cargando almacén...');
        var items = Array.isArray(results[0]) ? results[0] : [];
        state.almacen = items;
        state.bloqueosGlobales = Array.isArray(results[1]) ? results[1] : [];

        // Ajustar cantidades ya seleccionadas a la existencia efectiva real (stock entero - apartados de otros)
        var lockedMap = getLockedByOthersMap();
        var validIds = {};
        state.almacen.forEach(function (item) {
          var baseStock = toInt(item.existencia);
          var locked = lockedMap[item.id_item] || 0;
          validIds[item.id_item] = Math.max(0, baseStock - locked);
        });

        var clamped = false;
        Object.keys(state.quantities).forEach(function (idKey) {
          var maxStock = validIds[idKey];
          var curQty = toInt(state.quantities[idKey]);
          if (typeof maxStock !== 'number' || maxStock <= 0) {
            delete state.quantities[idKey];
            clamped = true;
          } else if (curQty > maxStock) {
            state.quantities[idKey] = maxStock;
            clamped = true;
          } else {
            state.quantities[idKey] = curQty;
          }
        });

        if (clamped && state.activeLock) {
          scheduleMaterialsSync();
        }

        renderMaterials();
      } catch (err) {
        if (!silent) {
          el.materialsList.innerHTML = '<p class="empty-results">Error al cargar el almacén: ' + escapeHtml(err.message || err) + '</p>';
        }
      }
    }

    function getSelectedMaterials() {
      return state.almacen
        .filter(function (item) {
          return toInt(state.quantities[item.id_item] || 0) > 0;
        })
        .map(function (item) {
          return {
            id_item: item.id_item,
            nombre: item.nombre,
            tipo: item.tipo,
            subcategoria: item.subcategoria || '',
            unidad: item.unidad || 'pza',
            cantidad: toInt(state.quantities[item.id_item])
          };
        });
    }

    function updateMaterialsCount() {
      var selected = getSelectedMaterials();
      var totalUnits = selected.reduce(function (acc, item) {
        return acc + toInt(item.cantidad);
      }, 0);

      if (!selected.length) {
        el.materialsCount.textContent = 'Sin herramientas ni consumibles seleccionados';
        el.materialsCount.classList.remove('is-selected');
        el.btnClearMaterials.hidden = false;
        el.btnClearMaterials.disabled = true;
      } else {
        el.materialsCount.textContent =
          selected.length + (selected.length === 1 ? ' ítem seleccionado' : ' ítems seleccionados') +
          ' (' + formatQty(totalUnits) + (totalUnits === 1 ? ' unidad en total)' : ' unidades en total)');
        el.materialsCount.classList.add('is-selected');
        el.btnClearMaterials.hidden = false;
        el.btnClearMaterials.disabled = false;
      }
    }

    function changeQuantity(item, direction, effectiveStock) {
      var maxStock = toInt(effectiveStock);
      var current = toInt(state.quantities[item.id_item] || 0);
      var next = direction > 0
        ? Math.min(maxStock, current + 1)
        : Math.max(0, current - 1);

      if (next <= 0) {
        delete state.quantities[item.id_item];
      } else {
        state.quantities[item.id_item] = next;
      }
      renderMaterials();
      scheduleMaterialsSync();
    }

    var mobileMaterialsMQ = typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)')
      : null;

    function getMaterialsVisibleLimit() {
      if (mobileMaterialsMQ) {
        return mobileMaterialsMQ.matches ? 5 : 8;
      }
      return window.innerWidth <= 768 ? 5 : 8;
    }

    function updateMaterialsExpandControl(totalFiltered, limit) {
      if (!el.materialsExpandWrap || !el.btnToggleMaterials || !el.materialsExpandLabel) {
        return;
      }
      if (totalFiltered <= limit) {
        el.materialsExpandWrap.hidden = true;
        el.btnToggleMaterials.setAttribute('aria-expanded', 'false');
        return;
      }
      var hiddenCount = totalFiltered - limit;
      el.materialsExpandWrap.hidden = false;
      el.btnToggleMaterials.setAttribute('aria-expanded', String(state.materialsExpanded));
      el.materialsExpandLabel.textContent = state.materialsExpanded
        ? 'Mostrar menos'
        : 'Mostrar todos (+' + hiddenCount + ' más)';
    }

    function renderMaterials() {
      var query = (el.materialSearch.value || '').trim().toLowerCase();
      var lockedMap = getLockedByOthersMap();
      var filtered = state.almacen.filter(function (item) {
        var matchesCategory = state.categoryFilter === 'todos' || item.tipo === state.categoryFilter;
        var shortDesc = getItemDescription(item);
        var matchesQuery = !query ||
          String(item.nombre || '').toLowerCase().indexOf(query) !== -1 ||
          String(item.subcategoria || '').toLowerCase().indexOf(query) !== -1 ||
          String(shortDesc || '').toLowerCase().indexOf(query) !== -1;
        return matchesCategory && matchesQuery;
      });

      el.materialsList.innerHTML = '';
      updateMaterialsCount();

      if (!filtered.length) {
        updateMaterialsExpandControl(0, getMaterialsVisibleLimit());
        var empty = document.createElement('p');
        empty.className = 'empty-results';
        empty.textContent = 'No se encontraron herramientas, consumibles o EPP con ese filtro o búsqueda.';
        el.materialsList.appendChild(empty);
        return;
      }

      var limit = getMaterialsVisibleLimit();
      var visibleItems = state.materialsExpanded ? filtered : filtered.slice(0, limit);
      updateMaterialsExpandControl(filtered.length, limit);

      visibleItems.forEach(function (item) {
        var baseStock = toInt(item.existencia);
        var lockedByOthers = lockedMap[item.id_item] || 0;
        var effectiveStock = Math.max(0, baseStock - lockedByOthers);
        var maxStock = item.stock_maximo != null && Number(item.stock_maximo) > 0 ? toInt(item.stock_maximo) : null;
        var isOut = baseStock <= 0;
        var isTempLocked = !isOut && effectiveStock <= 0;
        var isLowStock = !isOut && !isTempLocked && isLowStockItem(item, effectiveStock, maxStock);
        var qty = Math.min(toInt(state.quantities[item.id_item] || 0), effectiveStock);
        var typeMeta = getTypeMeta(item.tipo);
        var shortDesc = getItemDescription(item);
        var unit = item.unidad || 'pza';
        var subcategory = String(item.subcategoria || '').trim();

        var card = document.createElement('article');
        card.className = 'material-card';
        if (isOut || isTempLocked) {
          card.classList.add('is-agotado');
        }
        if (qty > 0) {
          card.classList.add('has-qty');
        }

        var details = document.createElement('div');
        details.className = 'material-details';

        var meta = document.createElement('div');
        meta.className = 'material-meta';

        var typeBadge = document.createElement('span');
        typeBadge.className = 'badge ' + typeMeta.badgeClass;
        typeBadge.textContent = typeMeta.label;
        meta.appendChild(typeBadge);

        if (subcategory && normalizeBadgeText(typeMeta.label) !== normalizeBadgeText(subcategory)) {
          var subBadge = document.createElement('span');
          subBadge.className = 'badge badge-subcat';
          subBadge.textContent = subcategory;
          meta.appendChild(subBadge);
        }

        if (isOut) {
          var outBadge = document.createElement('span');
          outBadge.className = 'badge badge-agotado';
          outBadge.textContent = 'Agotado';
          meta.appendChild(outBadge);
        } else if (isTempLocked) {
          var lockBadge = document.createElement('span');
          lockBadge.className = 'badge badge-temp-lock';
          lockBadge.textContent = 'Apartado temporalmente';
          meta.appendChild(lockBadge);
        } else if (isLowStock) {
          var lowBadge = document.createElement('span');
          lowBadge.className = 'badge badge-bajo-stock';
          lowBadge.textContent = 'Bajo stock';
          meta.appendChild(lowBadge);
        }

        var title = document.createElement('h3');
        title.textContent = item.nombre;

        var stockText = document.createElement('p');
        stockText.className = 'material-stock' + (isOut ? ' stock-empty' : isTempLocked ? ' stock-temp-locked' : '');
        if (isOut) {
          stockText.textContent = maxStock
            ? 'Sin existencia disponible (0 / ' + formatQty(maxStock) + ' ' + unit + ')'
            : 'Sin existencia disponible (0 ' + unit + ')';
        } else if (isTempLocked) {
          stockText.textContent = 'Apartado temporalmente por otro alumno';
        } else if (lockedByOthers > 0) {
          stockText.textContent =
            'Existencia disponible: ' + formatQty(effectiveStock) + ' ' + unit +
            ' (' + formatQty(lockedByOthers) + ' en proceso por otro alumno)';
        } else if (maxStock) {
          stockText.textContent = 'Existencia: ' + formatQty(effectiveStock) + ' / ' + formatQty(maxStock) + ' ' + unit;
        } else {
          stockText.textContent = 'Existencia disponible: ' + formatQty(effectiveStock) + ' ' + unit;
        }

        details.appendChild(meta);
        details.appendChild(title);
        details.appendChild(stockText);

        if (shortDesc) {
          var descEl = document.createElement('p');
          descEl.className = 'material-desc';
          descEl.textContent = shortDesc;
          details.appendChild(descEl);
        }

        var control = document.createElement('div');
        control.className = 'quantity-control';
        control.setAttribute('aria-label', 'Cantidad de ' + item.nombre);

        var minusBtn = document.createElement('button');
        minusBtn.type = 'button';
        minusBtn.textContent = '−';
        minusBtn.setAttribute('aria-label', 'Disminuir cantidad de ' + item.nombre);
        minusBtn.disabled = isOut || isTempLocked || qty <= 0;
        minusBtn.addEventListener('click', function () {
          changeQuantity(item, -1, effectiveStock);
        });

        var qtySpan = document.createElement('span');
        qtySpan.textContent = formatQty(qty);
        qtySpan.setAttribute('aria-label', 'Cantidad seleccionada: ' + formatQty(qty));

        var plusBtn = document.createElement('button');
        plusBtn.type = 'button';
        plusBtn.textContent = '+';
        plusBtn.setAttribute(
          'aria-label',
          isOut
            ? item.nombre + ', agotado'
            : isTempLocked
              ? item.nombre + ', apartado temporalmente por otro alumno'
              : 'Aumentar cantidad de ' + item.nombre
        );
        plusBtn.disabled = isOut || isTempLocked || qty >= effectiveStock;
        plusBtn.addEventListener('click', function () {
          changeQuantity(item, 1, effectiveStock);
        });

        control.appendChild(minusBtn);
        control.appendChild(qtySpan);
        control.appendChild(plusBtn);

        card.appendChild(details);
        card.appendChild(control);
        el.materialsList.appendChild(card);
      });
    }

    /* ----------------------------------------------------------
       PASO 4: RESUMEN Y ENVÍO DE SOLICITUD
       ---------------------------------------------------------- */

    function renderSummary() {
      var user = state.session && state.session.usuario ? state.session.usuario : {};
      var selectedMaterials = getSelectedMaterials();

      var materialsHtml;
      if (selectedMaterials.length) {
        materialsHtml = '<ul class="summary-list">' + selectedMaterials.map(function (m) {
          var typeMeta = getTypeMeta(m.tipo);
          return (
            '<li>' +
              '<span><strong>' + escapeHtml(m.nombre) + '</strong> <span class="badge ' + typeMeta.badgeClass + '">' + escapeHtml(typeMeta.label) + '</span></span>' +
              '<strong>' + escapeHtml(formatQty(m.cantidad)) + ' ' + escapeHtml(m.unidad) + '</strong>' +
            '</li>'
          );
        }).join('') + '</ul>';
      } else {
        materialsHtml = '<p>Sin herramientas ni consumibles seleccionados (solo uso de espacio del taller).</p>';
      }

      el.requestSummary.innerHTML =
        '<section class="summary-block">' +
          '<h3>Datos del solicitante</h3>' +
          '<p><strong>Nombre:</strong> ' + escapeHtml(user.nombre || '—') + '</p>' +
          '<p><strong>Clave:</strong> ' + escapeHtml(user.matricula || 'No aplica / Personal UNE') + '</p>' +
          '<p><strong>Correo:</strong> ' + escapeHtml(user.correo || '—') + '</p>' +
        '</section>' +
        '<section class="summary-block">' +
          '<h3>Fecha y horario del taller</h3>' +
          '<p><strong>Fecha:</strong> ' + escapeHtml(capitalize(formatDateLong(state.date))) + '</p>' +
          '<p><strong>Horario:</strong> ' + escapeHtml(state.selectedSlot ? state.selectedSlot.label : '—') + '</p>' +
          '<p><strong>Estado inicial:</strong> <span class="badge badge-pendiente">Pendiente de aprobación</span></p>' +
        '</section>' +
        '<section class="summary-block summary-block--full">' +
          '<h3>Herramientas y consumibles solicitados</h3>' +
          materialsHtml +
        '</section>';

      setMessage(el.confirmError, '', false);
      el.confirmationSuccess.hidden = !state.confirmed;
      el.confirmationActions.hidden = state.confirmed;
    }

    async function submitRequest() {
      if (state.confirmed || state.submitting) {
        return;
      }
      if (!state.session || !state.session.usuario || !state.selectedSlot) {
        setMessage(el.confirmError, 'Faltan datos de sesión o de horario. Verifica los pasos anteriores.', true);
        return;
      }

      state.submitting = true;
      setMessage(el.confirmError, '', false);
      setButtonLoading(el.confirmRequest, true, 'Enviando solicitud...', 'Confirmar y enviar solicitud');

      var payload = {
        id_alumno: state.session.usuario.id_usuario,
        fecha_uso: state.date,
        hora_entrada: state.selectedSlot.hora_apertura,
        hora_salida: state.selectedSlot.hora_cierre,
        token_sesion: state.lockToken,
        materiales: getSelectedMaterials().map(function (m) {
          return {
            id_item: m.id_item,
            cantidad: toInt(m.cantidad)
          };
        })
      };

      try {
        var res = await withLoader(function () {
          return api.crearSolicitud(payload);
        }, 'Enviando solicitud...');
        if (!res || !res.ok || !res.reservacion) {
          setMessage(
            el.confirmError,
            (res && res.mensaje) || 'No fue posible registrar la solicitud. Verifica disponibilidad y existencia.',
            true
          );
          showToast((res && res.mensaje) || 'No se pudo enviar la solicitud.', 'error');
          return;
        }

        clearMaterialsSyncTimer();
        stopHeartbeatTimer();
        stopPollLocksTimer();
        state.activeLock = false;
        state.confirmed = true;
        updateSoftLockBanner();
        el.successFolio.textContent = res.reservacion.folio || 'SIN FOLIO';
        el.successExtraNote.textContent =
          'Fecha solicitada: ' + capitalize(formatDateLong(state.date)) +
          ' de ' + state.selectedSlot.label + '.';
        el.confirmationActions.hidden = true;
        el.confirmationSuccess.hidden = false;
        showToast('Solicitud ' + (res.reservacion.folio || '') + ' enviada correctamente.', 'success');
      } catch (err) {
        setMessage(el.confirmError, 'Error al enviar la solicitud: ' + (err.message || err), true);
        showToast('Error al enviar la solicitud.', 'error');
      } finally {
        state.submitting = false;
        if (!state.confirmed) {
          setButtonLoading(el.confirmRequest, false, '', 'Confirmar y enviar solicitud');
        }
      }
    }

    /* ----------------------------------------------------------
       MODAL: MIS SOLICITUDES, CANCELACIÓN Y COMPROBANTE PRINT
       ---------------------------------------------------------- */

    function openMyRequestsModal() {
      if (!state.session || !state.session.usuario) {
        return;
      }
      el.myRequestsModal.classList.add('is-open');
      loadMyRequests();
    }

    function closeMyRequestsModal() {
      el.myRequestsModal.classList.remove('is-open');
    }

    async function loadMyRequests() {
      if (!state.session || !state.session.usuario) {
        return;
      }

      el.myRequestsList.innerHTML = '<p class="empty-results">Cargando tus solicitudes...</p>';

      try {
        var list = await withLoader(function () {
          return api.getMisSolicitudes(state.session.usuario.id_usuario);
        }, 'Consultando tus solicitudes...');
        var requests = Array.isArray(list) ? list : [];

        if (!requests.length) {
          el.myRequestsList.innerHTML = '<p class="empty-results">Aún no tienes solicitudes registradas. Completa los pasos para reservar tu práctica.</p>';
          return;
        }

        var todayISO = getLocalDateISO();
        el.myRequestsList.innerHTML = '';

        requests.forEach(function (req) {
          var card = document.createElement('article');
          card.className = 'request-item-card';

          var estado = req.estado || 'pendiente';
          var estadoLabel = ESTADO_LABELS[estado] || estado;
          var start = normalizeTime(req.hora_entrada);
          var end = normalizeTime(req.hora_salida);
          var mats = Array.isArray(req.materiales) ? req.materiales.map(normalizeMaterialInfo) : [];

          var matsHtml = mats.length
            ? '<div class="request-item-materials"><strong>Materiales solicitados:</strong><ul>' +
              mats.map(function (m) {
                return '<li>' + escapeHtml(m.nombre) + ' — <strong>' + escapeHtml(formatQty(m.cantidad)) + ' ' + escapeHtml(m.unidad) + '</strong></li>';
              }).join('') +
              '</ul></div>'
            : '<div class="request-item-materials"><strong>Materiales:</strong> Sin herramientas ni consumibles solicitados.</div>';

          var commentHtml = req.comentario_resolucion
            ? '<div class="request-item-comment"><strong>Comentario del encargado:</strong> ' + escapeHtml(req.comentario_resolucion) + '</div>'
            : '';

          card.innerHTML =
            '<div class="request-item-header">' +
              '<span class="request-item-folio">Folio: ' + escapeHtml(req.folio || ('#' + req.id_reservacion)) + '</span>' +
              '<span class="badge badge-' + escapeHtml(estado) + '">' + escapeHtml(estadoLabel) + '</span>' +
            '</div>' +
            '<div class="request-item-meta">' +
              '<span><strong>Fecha:</strong> ' + escapeHtml(capitalize(formatDateLong(req.fecha_uso))) + '</span>' +
              '<span><strong>Horario:</strong> ' + escapeHtml(start + ' - ' + end) + '</span>' +
            '</div>' +
            matsHtml +
            commentHtml;

          var actions = document.createElement('div');
          actions.className = 'request-item-actions';

          // Botón Imprimir comprobante solo si está autorizada
          if (estado === 'autorizada') {
            var printBtn = document.createElement('button');
            printBtn.type = 'button';
            printBtn.className = 'btn btn-secondary btn-sm';
            printBtn.textContent = 'Imprimir comprobante';
            printBtn.addEventListener('click', function () {
              printAuthorizedReceipt(req);
            });
            actions.appendChild(printBtn);
          }

          // Botón Cancelar habilitado únicamente si fecha_actual < fecha_uso y estado es pendiente o autorizada
          if (estado === 'pendiente' || estado === 'autorizada') {
            var canCancel = todayISO < String(req.fecha_uso || '');
            var cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'btn btn-danger-outline btn-sm';
            cancelBtn.textContent = canCancel ? 'Cancelar solicitud' : 'Cancelación no disponible';
            cancelBtn.disabled = !canCancel;
            if (!canCancel) {
              cancelBtn.title = 'Solo puedes cancelar solicitudes antes de la fecha de uso.';
            } else {
              cancelBtn.addEventListener('click', function () {
                handleCancelRequest(req, cancelBtn);
              });
            }
            actions.appendChild(cancelBtn);
          }

          if (actions.children.length > 0) {
            card.appendChild(actions);
          }

          el.myRequestsList.appendChild(card);
        });
      } catch (err) {
        el.myRequestsList.innerHTML = '<p class="empty-results">Error al cargar tus solicitudes: ' + escapeHtml(err.message || err) + '</p>';
      }
    }

    async function handleCancelRequest(req, button) {
      var confirmCancel = window.confirm(
        '¿Seguro que deseas cancelar la solicitud ' + (req.folio || '') +
        ' para el ' + req.fecha_uso + '?'
      );
      if (!confirmCancel) {
        return;
      }

      setButtonLoading(button, true, 'Cancelando...', 'Cancelar solicitud');

      try {
        var res = await withLoader(function () {
          return api.cancelarSolicitud(req.id_reservacion, state.session.usuario.id_usuario);
        }, 'Cancelando solicitud...');
        if (!res || !res.ok) {
          showToast((res && res.mensaje) || 'No se pudo cancelar la solicitud.', 'error');
          setButtonLoading(button, false, '', 'Cancelar solicitud');
          return;
        }

        showToast('Solicitud ' + (req.folio || '') + ' cancelada correctamente.', 'success');
        await loadMyRequests();
        if (state.currentStep === 2) {
          loadAndRenderSlots();
        } else if (state.currentStep === 3) {
          loadAndRenderMaterials();
        }
      } catch (err) {
        showToast('Error al cancelar: ' + (err.message || err), 'error');
        setButtonLoading(button, false, '', 'Cancelar solicitud');
      }
    }

    function printAuthorizedReceipt(req) {
      var user = state.session && state.session.usuario ? state.session.usuario : {};
      var start = normalizeTime(req.hora_entrada);
      var end = normalizeTime(req.hora_salida);
      var mats = Array.isArray(req.materiales) ? req.materiales.map(normalizeMaterialInfo) : [];

      var matsRows = mats.length
        ? mats.map(function (m) {
            var typeMeta = getTypeMeta(m.tipo);
            return (
              '<tr>' +
                '<td>' + escapeHtml(m.nombre) + '</td>' +
                '<td>' + escapeHtml(typeMeta.label) + '</td>' +
                '<td>' + escapeHtml(formatQty(m.cantidad)) + ' ' + escapeHtml(m.unidad) + '</td>' +
              '</tr>'
            );
          }).join('')
        : '<tr><td colspan="3">Sin herramientas ni consumibles solicitados (solo uso del espacio).</td></tr>';

      var printedAt = new Date().toLocaleString('es-MX');

      el.printReceipt.innerHTML =
        '<div class="receipt-header">' +
          '<div class="receipt-brand">' +
            '<h1>Universidad del Noreste (UNE)</h1>' +
            '<p>Comprobante de Reservación Autorizada · Taller de Soldadura</p>' +
          '</div>' +
          '<div class="receipt-folio">' +
            '<span>Folio oficial</span>' +
            '<strong>' + escapeHtml(req.folio || ('#' + req.id_reservacion)) + '</strong>' +
          '</div>' +
        '</div>' +
        '<div class="receipt-grid">' +
          '<div class="receipt-box">' +
            '<h2>Datos del alumno</h2>' +
            '<p><strong>Nombre:</strong> ' + escapeHtml(user.nombre || '—') + '</p>' +
            '<p><strong>Clave:</strong> ' + escapeHtml(user.matricula || 'No aplica') + '</p>' +
            '<p><strong>Correo:</strong> ' + escapeHtml(user.correo || '—') + '</p>' +
          '</div>' +
          '<div class="receipt-box">' +
            '<h2>Datos de la reservación</h2>' +
            '<p><strong>Fecha de uso:</strong> ' + escapeHtml(capitalize(formatDateLong(req.fecha_uso))) + '</p>' +
            '<p><strong>Horario:</strong> ' + escapeHtml(start + ' - ' + end) + '</p>' +
            '<p><strong>Estado:</strong> AUTORIZADA</p>' +
            (req.comentario_resolucion ? '<p><strong>Observaciones:</strong> ' + escapeHtml(req.comentario_resolucion) + '</p>' : '') +
          '</div>' +
        '</div>' +
        '<h2 style="font-size:11pt;color:#1B2A59;margin:0 0 6px;">Herramientas y consumibles asignados</h2>' +
        '<table class="receipt-table">' +
          '<thead>' +
            '<tr><th>Descripción</th><th>Tipo</th><th>Cantidad</th></tr>' +
          '</thead>' +
          '<tbody>' + matsRows + '</tbody>' +
        '</table>' +
        '<div class="receipt-signatures">' +
          '<div class="receipt-sign-line">Firma del alumno solicitante</div>' +
          '<div class="receipt-sign-line">Firma y sello del encargado del taller</div>' +
        '</div>' +
        '<p class="receipt-footer-note">Presenta este comprobante al ingresar al Taller de Soldadura UNE. Comprobante generado el ' + escapeHtml(printedAt) + '.</p>';

      window.print();
    }

    /* ----------------------------------------------------------
       EVENTOS DEL DOM
       ---------------------------------------------------------- */

    if (el.globalAlertClose) {
      el.globalAlertClose.addEventListener('click', hideGlobalAlert);
    }

    if (el.matricula) {
      el.matricula.addEventListener('input', function () {
        var limpio = sanitizeMatriculaInput(el.matricula.value);
        if (el.matricula.value !== limpio) {
          el.matricula.value = limpio;
        }
      });
      el.matricula.addEventListener('paste', function (event) {
        var pasted = (event.clipboardData || window.clipboardData)
          ? (event.clipboardData || window.clipboardData).getData('text')
          : '';
        if (pasted) {
          event.preventDefault();
          el.matricula.value = sanitizeMatriculaInput(pasted);
        }
      });
    }

    if (el.reglamentoAcceptance) {
      el.reglamentoAcceptance.addEventListener('change', function () {
        if (hasAcceptedReglamento()) {
          if (el.reglamentoAcceptanceLabel) {
            el.reglamentoAcceptanceLabel.classList.remove('is-invalid');
          }
          el.reglamentoAcceptance.removeAttribute('aria-invalid');
          if (el.loginMessage.textContent === REGLAMENTO_ACCEPTANCE_MESSAGE) {
            setMessage(el.loginMessage, '', false);
          }
        }
        syncLoginSubmitState();
      });
    }

    [el.nombre, el.email, el.matricula].forEach(function (input) {
      if (!input) {
        return;
      }
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && !hasAcceptedReglamento()) {
          event.preventDefault();
          validateReglamentoAcceptance();
        }
      });
    });

    el.loginForm.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!validateReglamentoAcceptance()) {
        return;
      }
      performLogin(
        el.email.value,
        el.matricula ? el.matricula.value : '',
        el.nombre ? el.nombre.value : ''
      );
    });

    document.querySelectorAll('[data-demo-email]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var demoNombre = btn.getAttribute('data-demo-nombre') || '';
        var demoEmail = btn.getAttribute('data-demo-email');
        var demoMatricula = btn.getAttribute('data-demo-matricula');
        if (el.nombre) {
          el.nombre.value = demoNombre;
        }
        el.email.value = demoEmail;
        if (el.matricula) {
          el.matricula.value = demoMatricula || '';
        }
        performLogin(demoEmail, demoMatricula || '', demoNombre);
      });
    });

    if (el.openReglamentoBtn) {
      el.openReglamentoBtn.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openReglamentoModal();
      });
    }

    if (el.closeReglamentoModal) {
      el.closeReglamentoModal.addEventListener('click', closeReglamentoModal);
    }
    if (el.closeReglamentoFooter) {
      el.closeReglamentoFooter.addEventListener('click', closeReglamentoModal);
    }
    if (el.reglamentoModal) {
      el.reglamentoModal.addEventListener('click', function (event) {
        if (event.target === el.reglamentoModal) {
          closeReglamentoModal();
        }
      });
    }
    if (el.acceptReglamentoBtn) {
      el.acceptReglamentoBtn.addEventListener('click', function () {
        if (el.reglamentoAcceptance) {
          el.reglamentoAcceptance.checked = true;
          try {
            el.reglamentoAcceptance.dispatchEvent(new Event('change', { bubbles: true }));
          } catch (e) {
            syncLoginSubmitState();
          }
        }
        closeReglamentoModal();
      });
    }

    if (el.eppInfoButton && el.eppInfoPopover && el.eppFilterCapsule) {
      el.eppInfoButton.addEventListener('click', function (event) {
        event.stopPropagation();
        setEppInfoPopover(el.eppInfoPopover.hidden);
      });

      document.addEventListener('click', function (event) {
        if (!el.eppFilterCapsule.contains(event.target)) {
          setEppInfoPopover(false);
        }
      });

      window.addEventListener('resize', function () {
        positionEppInfoPopover();
      });
    }

    el.btnLogout.addEventListener('click', function () {
      withLoader(async function () {
        handleLogout('Sesión cerrada correctamente.', false);
      }, 'Cerrando sesión...');
    });

    el.btnMyRequests.addEventListener('click', openMyRequestsModal);
    el.btnStep2Requests.addEventListener('click', openMyRequestsModal);
    el.btnGoMyRequests.addEventListener('click', openMyRequestsModal);
    el.closeMyRequests.addEventListener('click', closeMyRequestsModal);
    el.closeMyRequestsFooter.addEventListener('click', closeMyRequestsModal);
    el.refreshMyRequests.addEventListener('click', loadMyRequests);

    el.myRequestsModal.addEventListener('click', function (event) {
      if (event.target === el.myRequestsModal) {
        closeMyRequestsModal();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        setEppInfoPopover(false);
        if (el.reglamentoModal && el.reglamentoModal.classList.contains('is-open')) {
          closeReglamentoModal();
        }
        if (el.myRequestsModal.classList.contains('is-open')) {
          closeMyRequestsModal();
        }
      }
    });

    el.requestDate.addEventListener('change', function () {
      var val = el.requestDate.value;
      releaseCurrentLock();
      state.selectedSlot = null;
      if (!isValidFutureOrTodayDate(val)) {
        state.date = '';
        setMessage(el.scheduleMessage, 'No puedes seleccionar fechas pasadas. Elige hoy o una fecha posterior.', true);
        el.slotsList.innerHTML = '<div class="closed-day-box"><strong>Fecha pasada no permitida</strong>Selecciona hoy o una fecha futura para ver la disponibilidad.</div>';
        el.selectedSlot.textContent = 'Selecciona una fecha válida';
        el.selectedSlot.classList.remove('is-selected');
        return;
      }
      state.date = val;
      setMessage(el.scheduleMessage, '', false);
      loadAndRenderSlots(false);
    });

    el.scheduleNext.addEventListener('click', async function () {
      if (!isValidFutureOrTodayDate(state.date)) {
        setMessage(el.scheduleMessage, 'Selecciona una fecha válida a partir de hoy.', true);
        return;
      }
      if (!state.selectedSlot) {
        setMessage(el.scheduleMessage, 'Selecciona un horario disponible antes de continuar.', true);
        return;
      }
      setMessage(el.scheduleMessage, '', false);
      var lockRes = await syncSoftLock({ showConflictToast: true });
      if (lockRes && lockRes.conflictoHorario) {
        return;
      }
      showStep(3);
    });

    el.materialSearch.addEventListener('input', function () {
      state.materialsExpanded = false;
      renderMaterials();
    });

    el.categoryPills.forEach(function (pill) {
      pill.addEventListener('click', function () {
        state.categoryFilter = pill.getAttribute('data-category') || 'todos';
        state.materialsExpanded = false;
        el.categoryPills.forEach(function (p) {
          p.classList.toggle('is-active', p === pill);
        });
        renderMaterials();
      });
    });

    if (el.btnToggleMaterials) {
      el.btnToggleMaterials.addEventListener('click', function () {
        state.materialsExpanded = !state.materialsExpanded;
        renderMaterials();
      });
    }

    if (mobileMaterialsMQ) {
      var onViewportChange = function () {
        if (!state.materialsExpanded && state.currentStep === 3) {
          renderMaterials();
        }
      };
      if (typeof mobileMaterialsMQ.addEventListener === 'function') {
        mobileMaterialsMQ.addEventListener('change', onViewportChange);
      } else if (typeof mobileMaterialsMQ.addListener === 'function') {
        mobileMaterialsMQ.addListener(onViewportChange);
      }
    }

    el.btnClearMaterials.addEventListener('click', function () {
      state.quantities = {};
      renderMaterials();
      scheduleMaterialsSync();
    });

    el.materialsNext.addEventListener('click', function () {
      clearMaterialsSyncTimer();
      syncSoftLock({ showConflictToast: true }).then(function (lockRes) {
        if (lockRes && lockRes.conflictoHorario) {
          return;
        }
        showStep(4);
      });
    });

    document.querySelectorAll('[data-back-step]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!state.confirmed) {
          showStep(Number(btn.getAttribute('data-back-step')));
        }
      });
    });

    el.confirmRequest.addEventListener('click', submitRequest);

    el.btnNewRequest.addEventListener('click', function () {
      resetDraftState();
      state.date = getInitialBusinessDateISO();
      el.requestDate.value = state.date;
      showStep(2);
    });

    window.addEventListener('storage', function (event) {
      if (!state.session || state.confirmed) {
        return;
      }
      if (event.key === 'une_taller_bloqueos_v1' || event.key === 'une_taller_db_v1') {
        if (state.currentStep === 2) {
          loadAndRenderSlots(true);
        } else if (state.currentStep === 3) {
          loadAndRenderMaterials(true);
        }
      }
    });

    var handlePageUnloadLockRelease = function () {
      if (state.activeLock && typeof api.liberarBloqueoSync === 'function') {
        api.liberarBloqueoSync(state.lockToken);
      }
    };
    window.addEventListener('pagehide', handlePageUnloadLockRelease);
    window.addEventListener('beforeunload', handlePageUnloadLockRelease);

    /* ----------------------------------------------------------
       INICIO DE LA APLICACIÓN
       ---------------------------------------------------------- */

    applyDemoVisibility();
    applyRandomLoginPlaceholders();
    el.requestDate.min = getLocalDateISO();
    el.requestDate.value = state.date;
    syncLoginSubmitState();

    var existingSession = auth.getSesion();
    if (existingSession && existingSession.usuario) {
      state.session = existingSession;
      updateHeaderSession();
      ensureInactivityMonitor();
      showStep(2);
    } else {
      updateHeaderSession();
      showStep(1);
    }
  });
}());
