/**
 * Controlador de tema Claro / Oscuro y menú desplegable flotante (Liquid Glass UNE)
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * Se ejecuta de forma síncrona en <head> para aplicar `data-theme` antes del primer
 * renderizado (sin FOUC) y sincroniza botones, menú flotante, Granim.js, pestañas y tema del SO.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'taller_une_theme';
  var VALID_THEMES = { dark: true, light: true };
  var globalListenersBound = false;

  var ICON_SUN =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4"></circle>' +
    '<path d="M12 2v2"></path>' +
    '<path d="M12 20v2"></path>' +
    '<path d="m4.93 4.93 1.41 1.41"></path>' +
    '<path d="m17.66 17.66 1.41 1.41"></path>' +
    '<path d="M2 12h2"></path>' +
    '<path d="M20 12h2"></path>' +
    '<path d="m6.34 17.66-1.41 1.41"></path>' +
    '<path d="m19.07 4.93-1.41 1.41"></path>' +
    '</svg>';

  var ICON_MOON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>' +
    '</svg>';

  function getStoredTheme() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved && VALID_THEMES[saved]) {
        return saved;
      }
    } catch (error) {
      // Ignorar si el navegador bloquea localStorage.
    }
    return null;
  }

  function getSystemTheme() {
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  }

  function normalizeTheme(theme) {
    return theme === 'dark' ? 'dark' : 'light';
  }

  function applyThemeToDocument(theme) {
    var root = document.documentElement;
    if (root) {
      root.setAttribute('data-theme', theme);
      root.style.colorScheme = theme;
    }
    if (document.body && typeof document.body.removeAttribute === 'function' &&
        typeof document.body.hasAttribute === 'function' && document.body.hasAttribute('data-theme')) {
      document.body.removeAttribute('data-theme');
    }
  }

  var currentTheme = getStoredTheme() || getSystemTheme();
  applyThemeToDocument(currentTheme);

  function getTheme() {
    var attr = document.documentElement && document.documentElement.getAttribute('data-theme');
    if (attr && VALID_THEMES[attr]) {
      return attr;
    }
    return currentTheme;
  }

  function syncButtons() {
    if (!document || typeof document.querySelectorAll !== 'function') {
      return;
    }
    var theme = getTheme();
    var isDark = theme === 'dark';
    var ariaLabel = isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    var visibleLabel = isDark ? 'Modo oscuro' : 'Modo claro';
    var stateText = isDark ? 'Activo: Oscuro' : 'Activo: Claro';
    var icon = isDark ? ICON_SUN : ICON_MOON;
    var buttons = document.querySelectorAll('[data-theme-toggle]');

    for (var i = 0; i < buttons.length; i += 1) {
      var btn = buttons[i];
      btn.setAttribute('aria-label', ariaLabel);
      btn.setAttribute('title', ariaLabel);
      btn.setAttribute('aria-pressed', String(isDark));
      btn.setAttribute('data-theme-active', theme);

      var iconEl = typeof btn.querySelector === 'function' ? btn.querySelector('[data-theme-icon]') : null;
      var labelEl = typeof btn.querySelector === 'function' ? btn.querySelector('[data-theme-label]') : null;
      var stateEl = typeof btn.querySelector === 'function' ? btn.querySelector('[data-theme-state]') : null;

      if (iconEl || labelEl || stateEl) {
        if (iconEl) {
          iconEl.innerHTML = icon;
        }
        if (labelEl) {
          labelEl.textContent = visibleLabel;
        }
        if (stateEl) {
          stateEl.textContent = stateText;
        }
      } else {
        btn.innerHTML = icon;
      }
    }
  }

  function resolvePopover(toggleBtn) {
    if (!toggleBtn || !document) {
      return null;
    }
    var controlsId = toggleBtn.getAttribute('aria-controls');
    if (controlsId && typeof document.getElementById === 'function') {
      var byId = document.getElementById(controlsId);
      if (byId) {
        return byId;
      }
    }
    var wrap = typeof toggleBtn.closest === 'function' ? toggleBtn.closest('.menu-island-wrap') : null;
    var container = wrap || toggleBtn.parentElement;
    if (container && typeof container.querySelector === 'function') {
      return container.querySelector('[data-menu-popover]');
    }
    return null;
  }

  function setMenuOpen(toggleBtn, popover, open) {
    if (!toggleBtn || !popover) {
      return;
    }
    toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      if (typeof popover.removeAttribute === 'function') {
        popover.removeAttribute('hidden');
      }
      popover.classList.add('is-open');
      popover.setAttribute('aria-hidden', 'false');
    } else {
      popover.classList.remove('is-open');
      popover.setAttribute('aria-hidden', 'true');
      if (popover.dataset && popover.dataset.menuUsesHidden === 'true' && typeof popover.setAttribute === 'function') {
        popover.setAttribute('hidden', '');
      }
    }
  }

  function closeMenus(options) {
    if (!document || typeof document.querySelectorAll !== 'function') {
      return;
    }
    var opts = options || {};
    var exceptToggle = opts.exceptToggle || null;
    var restoreFocus = Boolean(opts.restoreFocus);
    var toggles = document.querySelectorAll('[data-menu-toggle]');
    var focusTarget = null;

    for (var i = 0; i < toggles.length; i += 1) {
      var toggleBtn = toggles[i];
      if (exceptToggle && toggleBtn === exceptToggle) {
        continue;
      }
      var popover = resolvePopover(toggleBtn);
      var wasOpen = toggleBtn.getAttribute('aria-expanded') === 'true' ||
        (popover && popover.classList.contains('is-open'));
      if (wasOpen && !focusTarget) {
        focusTarget = toggleBtn;
      }
      if (popover) {
        setMenuOpen(toggleBtn, popover, false);
      } else {
        toggleBtn.setAttribute('aria-expanded', 'false');
      }
    }

    if (restoreFocus && focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  }

  function toggleMenu(toggleBtn) {
    var popover = resolvePopover(toggleBtn);
    if (!popover) {
      return;
    }
    var isCurrentlyOpen = toggleBtn.getAttribute('aria-expanded') === 'true' ||
      popover.classList.contains('is-open');
    if (isCurrentlyOpen) {
      setMenuOpen(toggleBtn, popover, false);
    } else {
      closeMenus({ exceptToggle: toggleBtn });
      setMenuOpen(toggleBtn, popover, true);
    }
  }

  function bindGlobalListeners() {
    if (globalListenersBound || !document) {
      return;
    }
    globalListenersBound = true;

    // Delegación única en document: evita fallos si un SVG interno se reemplaza al alternar tema
    // y garantiza respuesta inmediata en cualquier botón [data-theme-toggle] o [data-menu-toggle].
    document.addEventListener('click', function (event) {
      var rawTarget = event && event.target;
      var target = rawTarget && typeof rawTarget.closest === 'function'
        ? rawTarget
        : (rawTarget && rawTarget.parentElement);

      if (!target || typeof target.closest !== 'function') {
        closeMenus();
        return;
      }

      var themeBtn = target.closest('[data-theme-toggle]');
      if (themeBtn) {
        toggleTheme();
        return;
      }

      var menuToggleBtn = target.closest('[data-menu-toggle]');
      if (menuToggleBtn) {
        toggleMenu(menuToggleBtn);
        return;
      }

      if (target.closest('[data-menu-close]')) {
        closeMenus();
        return;
      }

      if (target.closest('.menu-island-wrap') || target.closest('[data-menu-popover]')) {
        return;
      }

      closeMenus();
    });

    document.addEventListener('keydown', function (event) {
      if (event && event.key === 'Escape') {
        closeMenus({ restoreFocus: true });
      }
    });
  }

  function syncMenus() {
    if (!document || typeof document.querySelectorAll !== 'function') {
      return;
    }
    var toggles = document.querySelectorAll('[data-menu-toggle]');
    for (var i = 0; i < toggles.length; i += 1) {
      var toggleBtn = toggles[i];
      var popover = resolvePopover(toggleBtn);

      if (popover && popover.dataset && !popover.dataset.menuInitialized) {
        popover.dataset.menuInitialized = 'true';
        if (typeof popover.hasAttribute === 'function' && popover.hasAttribute('hidden')) {
          popover.dataset.menuUsesHidden = 'true';
        }
        var initiallyOpen = toggleBtn.getAttribute('aria-expanded') === 'true' || popover.classList.contains('is-open');
        setMenuOpen(toggleBtn, popover, initiallyOpen);
      }
    }

    bindGlobalListeners();
  }

  function dispatchThemeChange(theme) {
    try {
      var event = new CustomEvent('taller:themechange', {
        detail: { theme: theme }
      });
      window.dispatchEvent(event);
    } catch (error) {
      // Fallback silencioso para entornos sin constructor CustomEvent.
    }
  }

  function setTheme(theme, persist) {
    var normalized = normalizeTheme(theme);
    var shouldPersist = persist !== false;

    currentTheme = normalized;
    applyThemeToDocument(normalized);

    if (shouldPersist) {
      try {
        localStorage.setItem(STORAGE_KEY, normalized);
      } catch (error) {
        // Ignorar si localStorage no está disponible.
      }
    }

    syncButtons();

    if (typeof window.updateGranimTheme === 'function') {
      try {
        window.updateGranimTheme(normalized);
      } catch (error) {
        // No bloquear cambio de tema si falla la actualización auxiliar del canvas.
      }
    }

    dispatchThemeChange(normalized);
    return normalized;
  }

  function toggleTheme() {
    var next = getTheme() === 'dark' ? 'light' : 'dark';
    return setTheme(next, true);
  }

  function initUI() {
    applyThemeToDocument(getTheme());
    syncButtons();
    syncMenus();
  }

  bindGlobalListeners();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
  } else {
    initUI();
  }

  window.addEventListener('storage', function (event) {
    if (!event || event.key !== STORAGE_KEY) {
      return;
    }
    if (event.newValue && VALID_THEMES[event.newValue]) {
      setTheme(event.newValue, false);
    } else if (event.newValue === null) {
      setTheme(getSystemTheme(), false);
    }
  });

  // Re-sincroniza tema al volver con botón Atrás/Adelante (bfcache) entre index.html y admin.html.
  window.addEventListener('pageshow', function () {
    var resolved = getStoredTheme() || getSystemTheme();
    if (resolved !== getTheme()) {
      setTheme(resolved, false);
    } else {
      syncButtons();
    }
  });

  if (typeof window.matchMedia === 'function') {
    var mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    var onMediaChange = function (event) {
      if (!getStoredTheme()) {
        setTheme(event.matches ? 'dark' : 'light', false);
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onMediaChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onMediaChange);
    }
  }

  window.TallerTheme = {
    getTheme: getTheme,
    setTheme: setTheme,
    toggleTheme: toggleTheme,
    syncButtons: syncButtons,
    syncMenus: syncMenus,
    closeMenus: closeMenus
  };
}());
