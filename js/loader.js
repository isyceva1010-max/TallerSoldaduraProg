/**
 * Estado de carga global (Overlay Glassmorphism + aviso de conexión lenta a los 5s)
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * Expone `window.TallerLoader = { show, setMessage, hide, wrap, isVisible }`.
 * - Contador interno seguro (`activeCount`) para múltiples llamadas concurrentes.
 * - Aviso automático tras 5000 ms si la operación continúa en curso.
 * - Protección `try / finally` en `wrap()` para evitar quedarse trabado ante errores.
 * - Intercepta navegación interna hacia `index.html` / `admin.html` y limpia en `pageshow`.
 */
(function () {
  'use strict';

  var SLOW_NOTICE_MS = 5000;
  var SLOW_NOTICE_TEXT = 'Tu conexión parece lenta, seguimos procesando… por favor no cierres esta ventana.';
  var DEMO_MIN_DURATION_MS = 220;

  var activeCount = 0;
  var slowTimerId = null;
  var currentMessage = 'Cargando...';

  function getElements() {
    if (!document || typeof document.getElementById !== 'function') {
      return { overlay: null, message: null, subtext: null };
    }
    return {
      overlay: document.getElementById('taller-loader-overlay'),
      message: document.getElementById('taller-loader-message'),
      subtext: document.getElementById('taller-loader-subtext')
    };
  }

  function clearSlowTimer() {
    if (slowTimerId !== null) {
      window.clearTimeout(slowTimerId);
      slowTimerId = null;
    }
  }

  function clearSubtext(subtextEl) {
    if (!subtextEl) {
      return;
    }
    subtextEl.textContent = '';
    subtextEl.classList.remove('is-visible');
  }

  function startSlowTimer() {
    clearSlowTimer();
    slowTimerId = window.setTimeout(function () {
      if (activeCount <= 0) {
        return;
      }
      var els = getElements();
      if (els.subtext) {
        els.subtext.textContent = SLOW_NOTICE_TEXT;
        els.subtext.classList.add('is-visible');
      }
    }, SLOW_NOTICE_MS);
  }

  function applyVisibleState() {
    var els = getElements();
    if (els.message) {
      els.message.textContent = currentMessage;
    }
    if (els.overlay) {
      if (typeof els.overlay.removeAttribute === 'function') {
        els.overlay.removeAttribute('hidden');
      }
      els.overlay.classList.add('is-visible');
      els.overlay.setAttribute('aria-hidden', 'false');
    }
  }

  /**
   * Muestra el overlay de carga e incrementa el contador activo.
   * @param {string} [message='Cargando...']
   */
  function show(message) {
    var isFresh = activeCount === 0;
    activeCount += 1;
    currentMessage = (typeof message === 'string' && message.trim()) ? message.trim() : 'Cargando...';

    var els = getElements();
    if (isFresh) {
      clearSubtext(els.subtext);
      startSlowTimer();
    }
    applyVisibleState();
  }

  /**
   * Actualiza el mensaje visible del overlay mientras sigue activo.
   * @param {string} message
   */
  function setMessage(message) {
    if (typeof message !== 'string' || !message.trim()) {
      return;
    }
    currentMessage = message.trim();
    var els = getElements();
    if (els.message) {
      els.message.textContent = currentMessage;
    }
  }

  /**
   * Decrementa el contador activo y oculta el overlay al llegar a 0 (o de inmediato si force=true).
   * @param {boolean} [force=false]
   */
  function hide(force) {
    if (force === true) {
      activeCount = 0;
    } else {
      activeCount = Math.max(0, activeCount - 1);
    }

    if (activeCount > 0) {
      return;
    }

    clearSlowTimer();
    var els = getElements();
    clearSubtext(els.subtext);
    if (els.overlay) {
      els.overlay.classList.remove('is-visible');
      els.overlay.setAttribute('aria-hidden', 'true');
    }
  }

  /**
   * Envuelve una función asíncrona mostrando el loader y garantizando su cierre en `finally`.
   * En DEMO_MODE aplica `minDuration` breve (220ms por defecto); en producción usa 0ms.
   * @param {Function} asyncFn
   * @param {{ message?: string, minDuration?: number } | string} [options]
   */
  async function wrap(asyncFn, options) {
    var opts = typeof options === 'string' ? { message: options } : (options || {});
    var message = opts.message || 'Cargando...';
    var isDemo = Boolean(window.APP_CONFIG && window.APP_CONFIG.DEMO_MODE === true);
    var minDuration = typeof opts.minDuration === 'number' && opts.minDuration >= 0
      ? opts.minDuration
      : (isDemo ? DEMO_MIN_DURATION_MS : 0);

    var startedAt = Date.now();
    show(message);

    try {
      var result = await asyncFn();
      if (minDuration > 0) {
        var elapsed = Date.now() - startedAt;
        if (elapsed < minDuration) {
          await new Promise(function (resolve) {
            window.setTimeout(resolve, minDuration - elapsed);
          });
        }
      }
      return result;
    } finally {
      hide();
    }
  }

  function isVisible() {
    return activeCount > 0;
  }

  function isInternalPageNavigation(anchor) {
    if (!anchor || typeof anchor.getAttribute !== 'function') {
      return false;
    }
    if (anchor.hasAttribute('download')) {
      return false;
    }
    var targetAttr = (anchor.getAttribute('target') || '').trim().toLowerCase();
    if (targetAttr && targetAttr !== '_self') {
      return false;
    }
    var href = (anchor.getAttribute('href') || '').trim();
    if (!href || href.charAt(0) === '#' || /^(javascript|mailto|tel):/i.test(href)) {
      return false;
    }
    return /(^|\/)(index|admin)\.html([?#].*)?$/i.test(href);
  }

  if (document && typeof document.addEventListener === 'function') {
    document.addEventListener('click', function (event) {
      if (!event || event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      var rawTarget = event.target;
      var target = rawTarget && typeof rawTarget.closest === 'function'
        ? rawTarget
        : (rawTarget && rawTarget.parentElement);
      if (!target || typeof target.closest !== 'function') {
        return;
      }
      var anchor = target.closest('a[href]');
      if (!isInternalPageNavigation(anchor)) {
        return;
      }
      show('Cambiando de vista...');
    });

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        if (activeCount > 0) {
          applyVisibleState();
        }
      });
    }
  }

  window.addEventListener('pageshow', function () {
    hide(true);
  });

  window.TallerLoader = {
    show: show,
    setMessage: setMessage,
    hide: hide,
    wrap: wrap,
    isVisible: isVisible
  };
}());
