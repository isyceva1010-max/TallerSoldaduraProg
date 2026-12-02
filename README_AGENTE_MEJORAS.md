# Prompt de Trabajo para Agente (`agy` en VS Code) — Taller de Soldadura UNE (`TallerSoldaduraProg`)

> **Instrucciones obligatorias de ejecución:**
> - **NO usar `/swarm`.**
> - **Limitar subagentes a máximo 2** (preferiblemente ejecutar de forma directa/secuencial).
> - **Alcance estricto:** trabajar únicamente dentro de `C:\Users\isaac\Documents\TallerSoldaduraProg`.
> - **Stack obligatorio:** HTML5 + CSS3 + Vanilla JavaScript puro (**sin Node.js, sin npm, sin React/Vite ni bundlers**).
> - **Seguridad:** **NUNCA** subir `js/config.js` ni credenciales reales a GitHub; mantener `js/config.js` en `.gitignore`.

---

## Objetivo General

Realizar **3 mejoras concretas** en `TallerSoldaduraProg` conservando intacto el diseño Liquid Glass (modo claro y oscuro), el fondo animado `Granim.js`, los componentes de Uiverse.io y toda la lógica existente del flujo de 4 pasos y el panel admin:

1. **Corregir y preparar el despliegue en producción real en Netlify con Supabase** (sin subir `js/config.js` a GitHub).
2. **Cambiar toda la tipografía del proyecto a `Geist` (Geist Font).**
3. **Limitar la cantidad de tarjetas visibles en el Paso 3 (Herramientas, Consumibles y EPP)** a **8 en PC** y **5 en celular**, con un botón/pestaña **"Mostrar todos"** aplicado a **todas las categorías/etiquetas**.

---

## Tarea 1: Producción real en Netlify + Supabase (sin subir `js/config.js` a GitHub)

### Contexto del problema
Actualmente el sitio publicado en Netlify (`https://tallersoldaduraprog.netlify.app`) corre en **Modo Demo (`DEMO_MODE: true` con `localStorage`)** porque `js/config.js` está en `.gitignore`. Al no existir ese archivo en el servidor de Netlify, el frontend activa el respaldo local y los datos no se sincronizan entre dispositivos (si un alumno reserva desde su celular, el administrador no lo ve en su computadora).

### Qué debes implementar
1. **Validar `window.APP_CONFIG` en el código fuente:**
   - Revisa `js/config.example.js`, `js/api.js` y `js/auth.js` para confirmar los nombres exactos de todas las propiedades de `window.APP_CONFIG`:
     - `DEMO_MODE`
     - `SUPABASE_URL`
     - `SUPABASE_ANON_KEY`
     - `APPS_SCRIPT_URL`
     - `SESSION_TIMEOUT_MIN`
     - `INSTITUTION_DOMAIN`
   - Asegúrate de que el respaldo automático siga funcionando si faltan credenciales (para evitar pantallas en blanco), pero que cuando `DEMO_MODE: false` y existan `SUPABASE_URL` y `SUPABASE_ANON_KEY`, se conecte directamente a Supabase y oculte el badge `#demo-badge` (`Modo prueba: datos de ejemplo`).

2. **Configurar generación automática de `js/config.js` en Netlify (sin exponer llaves en Git):**
   - Crea un archivo `netlify.toml` en la raíz del proyecto con `publish = "."` y un `command` de build que genere `js/config.js` dinámicamente a partir de las variables de entorno de Netlify (`DEMO_MODE`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `APPS_SCRIPT_URL`), con valores seguros por defecto si las variables aún no están configuradas:
     ```toml
     [build]
       publish = "."
       command = "printf 'window.APP_CONFIG = {\n  DEMO_MODE: %s,\n  SUPABASE_URL: \"%s\",\n  SUPABASE_ANON_KEY: \"%s\",\n  APPS_SCRIPT_URL: \"%s\",\n  SESSION_TIMEOUT_MIN: 30,\n  INSTITUTION_DOMAIN: \"@une.edu.mx\"\n};\n' \"${DEMO_MODE:-true}\" \"${SUPABASE_URL:-}\" \"${SUPABASE_ANON_KEY:-}\" \"${APPS_SCRIPT_URL:-}\" > js/config.js"
     ```
   - Verifica que `js/config.js` continúe ignorado en `.gitignore`.

3. **Verificar los 3 administradores nuevos en `supabase/schema.sql`:**
   - Confirma que en `supabase/schema.sql` estén registrados `jsilva@une.edu.mx`, `a188768@une.edu.mx` y `a188075@une.edu.mx` con los mismos hashes SHA-256 que en `js/data.js`.
   - Deja claramente delimitada (o en un bloque SQL idempotente con `ON CONFLICT (correo) DO UPDATE`) la sección de inserción de los 3 administradores para que se pueda ejecutar directamente en el **SQL Editor** de Supabase sin errores si las tablas ya fueron creadas.

4. **Documentar en `README.md` la guía exacta de activación en Netlify:**
   - Agrega o actualiza la sección de despliegue en `README.md` con los pasos exactos:
     1. Revisar propiedades en `js/config.js` local.
     2. Agregar variables de entorno en Netlify (**Site configuration → Environment variables**): `DEMO_MODE=false`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (y `APPS_SCRIPT_URL` si aplica).
     3. Confirmar `Build command` (ya definido en `netlify.toml`) y `Publish directory = .`.
     4. Ejecutar el bloque de los 3 administradores en el **SQL Editor** de Supabase.
     5. Hacer **Trigger deploy → Deploy site** en Netlify y verificar que desaparece el aviso de modo demo y que los datos se reflejan en las tablas de Supabase.

---

## Tarea 2: Cambiar toda la tipografía del proyecto a `Geist` (Geist Font)

### Qué debes implementar
1. **Importar Geist Font desde Google Fonts en `index.html` y `admin.html`:**
   - Reemplaza el `<link>` actual de `Inter` por **Geist** (pesos `400;500;600;700;800`):
     ```html
     <link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&display=swap" rel="stylesheet">
     ```
   - Si existen elementos monoespaciados (folios, códigos, horarios técnicos), opcionalmente carga también `Geist Mono` (`family=Geist+Mono:wght@400;500;600`).

2. **Actualizar las variables tipográficas en `css/styles.css`:**
   - Cambia `--font-text` y `--font-display` para que `"Geist"` sea la primera fuente en **todos los sistemas operativos** (incluyendo iOS y macOS, quitando `-apple-system` y `"SF Pro ..."` del inicio para que no anulen a Geist):
     ```css
     --font-text: "Geist", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
     --font-display: "Geist", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
     ```
   - Actualiza los comentarios de cabecera de `css/styles.css` para reflejar el uso de Geist.

3. **Eliminar fuentes hardcodeadas residuales:**
   - Revisa `css/styles.css` y el bloque `<style>` dentro de `admin.html` para asegurarte de que ningún selector sobrescriba `font-family` con `Inter`, `SF Pro`, `Roboto` o `Arial` (conservando `tabular-nums` en contadores, cantidades y horarios).

---

## Tarea 3: Limitar tarjetas en Paso 3 (Herramientas, Consumibles y EPP) + Botón "Mostrar todos"

### Contexto del problema
Al entrar al **Paso 3** (`index.html`, contenedor `#materials-list`, lógica en `js/app.js`), se activa por defecto la pestaña **"Todos"** y se muestran de golpe los 50 artículos del almacén PIAR, haciendo la vista demasiado larga tanto en PC como en celular.

### Comportamiento obligatorio
1. **Límite inicial responsivo según el tamaño de pantalla:**
   - **PC / Escritorio (`window.innerWidth > 768`):** mostrar máximo **8 cuadros (tarjetas)** inicialmente.
   - **Celular / Móvil (`window.innerWidth <= 768`):** mostrar máximo **5 cuadros (tarjetas)** inicialmente.
   - El resto de los artículos debe permanecer oculto hasta que el usuario decida expandir la lista.

2. **Aplicar a TODAS las etiquetas/pestañas de filtro:**
   - Debe funcionar igual en:
     - `Todos`
     - `Herramientas`
     - `Consumibles`
     - `EPP`
   - Si una categoría (o el resultado del buscador `#material-search`) devuelve **más** ítems que el límite actual (`8` en PC / `5` en celular), se muestran solo los primeros `8` o `5` y aparece el control para expandir. Si devuelve igual o menos que el límite, no se muestra el botón.

3. **Pestañita / botón "Mostrar todos" y "Mostrar menos":**
   - Colocar debajo de `#materials-list` una pestañita/botón centrado con estética **Liquid Glass** (compatible con modo claro y modo oscuro, y con el estilo cápsula del sitio).
   - Cuando está colapsado, mostrar un texto claro como:
     - `Mostrar todos (+42 más)` o `Mostrar todos (50)` (con un ícono/flecha sutil hacia abajo).
   - Al hacer clic, expandir inmediatamente todos los elementos de la etiqueta actual y cambiar el botón a:
     - `Mostrar menos` (con flecha hacia arriba) para poder volver a colapsar a 8/5.
   - **Reset de estado:** al cambiar de etiqueta (`Todos`, `Herramientas`, `Consumibles`, `EPP`) o al cambiar el texto de búsqueda, volver automáticamente al estado colapsado (8 en PC / 5 en celular).
   - **Resize responsivo:** escuchar cambios de viewport (`window.matchMedia('(max-width: 768px)')`) para ajustar automáticamente el límite entre 5 y 8 si la vista está colapsada.

4. **Integridad de la selección del alumno:**
   - Ocultar tarjetas o cambiar de pestaña **NUNCA** debe borrar las cantidades ya seleccionadas por el alumno.
   - El resumen `#materials-count` y el botón animado `Delete` (`#btn-clear-materials`) deben seguir reflejando en todo momento todos los materiales seleccionados (visibles u ocultos).

---

## Criterios de Verificación antes de Terminar

- [ ] `netlify.toml` creado y `js/config.js` sigue en `.gitignore` (no aparece como tracked en `git status`).
- [ ] `supabase/schema.sql` tiene los 3 administradores nuevos (`jsilva@une.edu.mx`, `a188768@une.edu.mx`, `a188075@une.edu.mx`) con bloque SQL listo para ejecutar en Supabase.
- [ ] `README.md` actualizado con las instrucciones claras de variables de entorno y build en Netlify.
- [ ] `Geist` cargando correctamente en `index.html` y `admin.html` (verificado sin referencias sobrantes a `Inter` o `SF Pro` al frente del stack).
- [ ] En Paso 3 (`index.html`):
  - En escritorio (`> 768px`): se muestran máximo **8 tarjetas** por defecto en `Todos`, `Herramientas`, `Consumibles` y `EPP`, con pestañita **"Mostrar todos"** funcional.
  - En móvil (`<= 768px`): se muestran máximo **5 tarjetas** por defecto en todas las pestañas, con pestañita **"Mostrar todos"** funcional.
  - Al expandir y colapsar, las cantidades seleccionadas y el contador global se mantienen intactos.
  - Funciona correctamente en **Modo Claro** y **Modo Oscuro**, sin errores en consola.
