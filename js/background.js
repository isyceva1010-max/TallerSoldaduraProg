/**
 * Fondo degradado animado UNE con Granim.js v2.0.0
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * - Anima suavemente la franja guinda/magenta UNE de izquierda a derecha sobre el lienzo
 *   `#une-granim-canvas` y sincroniza el estado entre Modo Claro (`light-state`) y
 *   Modo Oscuro (`dark-state`).
 * - Degrada limpiamente sin errores en consola si Granim.js CDN no está disponible offline.
 */
(function () {
  'use strict';

  var granimInstance = null;
  var currentStateName = null;
  var pendingTheme = null;

  function resolveInitialTheme() {
    if (pendingTheme === 'light' || pendingTheme === 'dark') {
      return pendingTheme;
    }
    if (window.TallerTheme && typeof window.TallerTheme.getTheme === 'function') {
      return window.TallerTheme.getTheme();
    }
    var attr = document.documentElement && document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') {
      return attr;
    }
    return 'light';
  }

  function themeToState(theme) {
    return theme === 'light' ? 'light-state' : 'dark-state';
  }

  function updateGranimTheme(theme) {
    var normalized = theme === 'light' ? 'light' : 'dark';
    var nextState = themeToState(normalized);
    pendingTheme = normalized;

    if (!granimInstance || typeof granimInstance.changeState !== 'function') {
      return;
    }
    if (currentStateName === nextState) {
      return;
    }

    try {
      granimInstance.changeState(nextState);
      currentStateName = nextState;
    } catch (error) {
      // No interrumpir el cambio de tema si el canvas no pudo transicionar.
    }
  }

  function initGranimBackground() {
    if (granimInstance) {
      return;
    }
    var canvas = document.getElementById('une-granim-canvas');
    if (typeof window.Granim === 'undefined' || !canvas) {
      return;
    }

    var initialTheme = resolveInitialTheme();
    var initialState = themeToState(initialTheme);

    try {
      granimInstance = new window.Granim({
        element: '#une-granim-canvas',
        direction: 'left-right',
        isPausedWhenNotInView: true,
        stateTransitionSpeed: 800,
        defaultStateName: initialState,
        states: {
          'light-state': {
            gradients: [
              [
                { color: '#D64575', pos: 0.0 },
                { color: '#9D5BA6', pos: 0.22 },
                { color: '#F2F4F8', pos: 0.58 },
                { color: '#F2F4F8', pos: 1.0 }
              ],
              [
                { color: '#B50045', pos: 0.0 },
                { color: '#4E5BA6', pos: 0.24 },
                { color: '#F2F4F8', pos: 0.60 },
                { color: '#F2F4F8', pos: 1.0 }
              ]
            ],
            transitionSpeed: 6000
          },
          'dark-state': {
            gradients: [
              [
                { color: '#8B1538', pos: 0.0 },
                { color: '#4A1259', pos: 0.22 },
                { color: '#0B0D14', pos: 0.58 },
                { color: '#0B0D14', pos: 1.0 }
              ],
              [
                { color: '#6E0F2B', pos: 0.0 },
                { color: '#1B2A7A', pos: 0.25 },
                { color: '#0B0D14', pos: 0.60 },
                { color: '#0B0D14', pos: 1.0 }
              ]
            ],
            transitionSpeed: 6000
          }
        }
      });

      currentStateName = initialState;
      if (document.documentElement) {
        document.documentElement.classList.add('granim-active');
      }

      // Si el tema cambió entre el registro inicial y la creación de Granim, sincronizar.
      var latestTheme = resolveInitialTheme();
      if (themeToState(latestTheme) !== currentStateName) {
        updateGranimTheme(latestTheme);
      }
    } catch (error) {
      granimInstance = null;
      if (document.documentElement) {
        document.documentElement.classList.remove('granim-active');
      }
    }
  }

  window.updateGranimTheme = updateGranimTheme;

  window.addEventListener('taller:themechange', function (event) {
    if (event && event.detail && event.detail.theme) {
      updateGranimTheme(event.detail.theme);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGranimBackground);
  } else {
    initGranimBackground();
  }
}());
