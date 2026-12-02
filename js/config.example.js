/**
 * Configuración de ejemplo del Sistema de Reservación y Control de Almacén
 * Taller de Soldadura — Universidad del Noreste (UNE)
 *
 * INSTRUCCIONES PARA PRODUCCIÓN:
 * 1. Copia este archivo como `js/config.js` (ese archivo está ignorado por .gitignore).
 * 2. Cambia `DEMO_MODE` a `false`.
 * 3. Reemplaza los valores placeholder con las credenciales reales de tu proyecto
 *    de Supabase y la URL de tu despliegue de Google Apps Script.
 */
window.APP_CONFIG = {
  DEMO_MODE: true,
  SUPABASE_URL: "https://TU-PROYECTO.supabase.co",
  SUPABASE_ANON_KEY: "TU_ANON_KEY",
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/TU_DEPLOYMENT_ID/exec",
  SESSION_TIMEOUT_MIN: 30,
  INSTITUTION_DOMAIN: "@une.edu.mx"
};
