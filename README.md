# Sistema de Reservación y Control de Almacén — Taller de Soldadura (UNE)

Aplicación web institucional para la **Universidad del Noreste (UNE)** que gestiona las reservaciones de horario, el préstamo de herramientas y consumibles de almacén, el registro de asistencias y la automatización de aprobaciones por correo electrónico y Google Calendar para el **Taller de Soldadura**.

Construida con **HTML5, CSS3 y Vanilla JavaScript puro** (sin Node.js, React ni bundlers), lista para ejecutarse de inmediato en modo demostración (`DEMO_MODE: true`) o conectada en producción gratuita con **Supabase + Google Apps Script + Netlify**.

---

## Características principales

### 1. Flujo del Alumno en 4 pasos (`index.html`)
- **Paso 1 — Acceso institucional:** Autenticación propia validando correo `@une.edu.mx` y contraseña (sin Google OAuth), con botón para mostrar/ocultar contraseña, cierre automático por inactividad tras **30 minutos** y accesos rápidos en modo prueba.
- **Paso 2 — Fecha y Horario:** Selector de fecha sin fechas pasadas y cuadrícula dinámica construida desde `horarios_apertura`. Las franjas con reservación **autorizada** se muestran **tachadas e inhabilitadas** (`Ocupado`), los días sin servicio muestran aviso de taller cerrado y las solicitudes pendientes se identifican visualmente.
- **Paso 3 — Herramientas, Consumibles y EPP:** Buscador en tiempo real, filtro por categoría (*Todos / Herramientas / Consumibles / EPP*), existencias en vivo desde el inventario real del **Almacén PIAR (50 artículos)** con soporte de cantidades decimales (ej. `0.5` en aerosoles), subcategoría y observaciones (`[ATENCIÓN]`, `[STOCK BAJO]`, `[AGOTADO]`), controles `-` / `+` limitados al stock disponible e ítems en `0` marcados como **Agotado** e inhabilitados.
- **Paso 4 — Confirmación:** Resumen completo de alumno, horario y materiales; generación de folio único (`TS-YYYY-XXXX`), envío de solicitud en estado `pendiente` y disparo de notificaciones por correo institucional.
- **Mis solicitudes y comprobante imprimible:** Consulta de historial con badges de estado, cancelación permitida únicamente antes de `fecha_uso` y generación de comprobante institucional imprimible (`window.print()`) para solicitudes autorizadas.

### 2. Panel de Administrador y Maestro en 4 pestañas (`admin.html`)
Acceso protegido exclusivamente para usuarios con rol `administrador` o `maestro`, con indicadores KPI superiores y 4 módulos:
1. **Solicitudes:** Bandeja destacada de solicitudes pendientes con comentario opcional y botones de 1 clic (*Aprobar* / *Rechazar*), validando automáticamente empalmes de horario y stock suficiente antes de descontar inventario; además de historial filtrable por estado, folio o alumno.
2. **Horarios del Taller:** Administración de franjas de lunes a domingo (`dia_semana` 1 a 7) con activación/desactivación inmediata, edición de horarios y creación de nuevas franjas que impactan en vivo al portal del alumno.
3. **Almacén (Herramientas, Consumibles y EPP):** Gestión completa del catálogo real PIAR (**50 artículos** en categorías `herramienta`, `consumible` y `epp`), alta y edición de ítems con `subcategoria`, `stock_maximo` y `observaciones`, filtros por tipo y búsqueda, ajuste rápido de existencias con soporte decimal (`NUMERIC(10,2)`), activación/desactivación y alertas visuales de ítems agotados o con stock bajo.
4. **Asistencia y Reportes:** Registro de **hora de entrada real** y **hora de salida real** para reservaciones autorizadas, consulta de **bitácora de movimientos** en tiempo real y exportación de **reporte CSV (UTF-8 con BOM)** por rango de fechas.

### 3. Modo dual (`DEMO_MODE`)
- **`DEMO_MODE: true` (por defecto):** Funciona al instante abriendo `index.html` o `admin.html` en cualquier navegador moderno. Persiste todos los datos en `localStorage` con semilla realista y muestra el distintivo discreto *"Modo prueba: datos de ejemplo"*.
- **`DEMO_MODE: false` (producción):** Se conecta directamente a **Supabase** (PostgreSQL + REST vía `@supabase/supabase-js@2`) y a **Google Apps Script** para correos HTML institucionales, aprobación en 1 clic desde el correo y creación automática de eventos en Google Calendar.

### 4. Automatización con Google Apps Script (`apps-script/Code.gs`)
- **Correo #1 (Alumno):** Confirmación de recepción de solicitud con folio y resumen de materiales.
- **Correo #2 (Administrador):** Resumen completo con botones HTML de 1 clic **`[✅ APROBAR]`** y **`[❌ RECHAZAR]`**.
- **Aprobación/Rechazo en 1 clic (`doGet`):** Protegido con `LockService` para evitar condiciones de carrera; valida token, estado `pendiente`, ausencia de empalmes y existencias en Supabase, descuenta el almacén, registra la bitácora y responde con una página HTML estilizada con identidad UNE (`#8B1538` / `#1B2A59`).
- **Google Calendar + Correo #3 (Alumno):** Al autorizar (desde correo o desde `admin.html`), crea automáticamente el evento en el calendario del taller enviando invitación al correo `@une.edu.mx` del alumno y remite el correo HTML de confirmación (o de rechazo con observaciones).

---

## Estructura del proyecto

```text
TallerSoldaduraProg/
├── index.html              # Portal del alumno (flujo de 4 pasos + Mis solicitudes)
├── admin.html              # Panel de administrador / maestro (4 pestañas)
├── css/
│   └── styles.css          # Hoja de estilos institucional UNE (compartida y responsiva)
├── js/
│   ├── config.example.js   # Plantilla segura de configuración (versionada en Git)
│   ├── config.js           # Configuración local activa (ignorada por .gitignore)
│   ├── data.js             # Datos semilla del modo demostración (DEMO_SEED)
│   ├── auth.js             # Autenticación @une.edu.mx, roles y timeout de 30 min
│   ├── api.js              # Capa dual de datos (localStorage / Supabase + Apps Script)
│   ├── app.js              # Lógica interactiva del flujo de alumno (index.html)
│   └── admin.js            # Lógica interactiva del panel administrativo (admin.html)
├── supabase/
│   └── schema.sql          # Esquema PostgreSQL completo (10 tablas, índices, triggers y semilla)
├── apps-script/
│   └── Code.gs             # Web App de Google Apps Script (correos, 1 clic y Calendar)
├── .gitignore              # Ignora js/config.js, .env y archivos temporales
└── README.md               # Documentación técnica y guía de despliegue
```

---

## Credenciales de prueba e inventario semilla (DEMO_MODE y SQL)

Al abrir `index.html` o `admin.html` en `DEMO_MODE: true` (o tras ejecutar `supabase/schema.sql`), están disponibles las siguientes cuentas institucionales de ejemplo:

| Nombre | Correo institucional | Acceso / Contraseña | Matrícula | Rol(es) |
| :--- | :--- | :--- | :--- | :--- |
| Juan Pérez López | `juan.perez@une.edu.mx` | Sin contraseña (solo matrícula) | `188001` | `alumno` |
| María García Torres | `maria.garcia@une.edu.mx` | Sin contraseña (solo matrícula) | `188002` | `alumno` |
| Ing. Carlos Méndez Ruiz | `carlos.mendez@une.edu.mx` | `Maestro2026!` | — | `maestro` |
| Ing. Laura Morales Vega | `admin.taller@une.edu.mx` | `Admin2026!` | — | `administrador`, `maestro` |

> **Administradores reales y auto-registro:** además de las cuentas demo, existen 3 administradores institucionales registrados (solo con hash SHA-256; sus contraseñas se entregan por separado y nunca se escriben en el repositorio). Cualquier estudiante con correo `@une.edu.mx` y matrícula de 6 dígitos puede ingresar directamente desde `index.html`.

### Inventario semilla real — Almacén PIAR (50 artículos)
Tanto `js/data.js` como `supabase/schema.sql` incluyen el catálogo real completo de **50 artículos del Almacén PIAR**, clasificados en 3 categorías (`herramienta`, `consumible` y `epp`) y 7 subcategorías (`Eléctricas`, `Manuales`, `Aporte`, `Abrasivos`, `EPP`, `Medición` y `PIAR-REDES`):

| Categoría (`tipo`) | Cantidad | Ejemplos incluidos |
| :--- | :---: | :--- |
| `herramienta` | 22 | Soldadora Inversora SMAW, amoladoras, cepillos de alambre, prensas, instrumentos de medición y equipos PIAR-REDES |
| `consumible` | 16 | Electrodos E6013 1/8", microalambre FCAW, discos de corte/flap, aerosoles (`0.5` pza) y WD-40 (`0` agotado) |
| `epp` | 12 | Caretas electrónicas/pasivas/faciales, guantes, petos, polainas, mangas, lentes, protectores auditivos y lona protectora |

- **Soporte decimal (`NUMERIC(10,2)`):** Existencias y cantidades admiten fracciones como `0.5` (por ejemplo, aerosoles al 50%).
- **Artículos agotados (`existencia = 0`):** Lubricante WD-40 (#28), Adaptadores para doblador de tubos (#49) y Segueta/Cegueta (#50), deshabilitados automáticamente para solicitud.
- **Reservaciones iniciales de ejemplo:** 1 solicitud `autorizada` de Juan Pérez López (10:00–12:00: 2 kg de Electrodos E6013 1/8" + 1 Careta eléctrica Foy) y 1 solicitud `pendiente` de María García Torres (12:00–14:00: 1 Careta eléctrica Oakland + 1 par de Guantes para soldar + 1 Cepillo de alambre).

> **Seguridad:** Ninguna llave real debe subirse al repositorio. El archivo `js/config.js` está listado en `.gitignore`; usa siempre `js/config.example.js` como plantilla.

---

## Guía de despliegue en 5 minutos (Supabase + Google Apps Script + Netlify)

Sigue estos 5 pasos para pasar el sistema de modo prueba (`DEMO_MODE: true`) a producción real sin costo de servidores:

### Paso 1 — Configurar la base de datos en Supabase (2 min)
1. Crea una cuenta gratuita en [supabase.com](https://supabase.com/) y selecciona **New project**.
2. En el menú lateral abre **SQL Editor → New query**.
3. Copia y pega el contenido completo de [`supabase/schema.sql`](supabase/schema.sql) y presiona **Run**.
   - Esto crea automáticamente las **10 tablas** (`roles`, `usuarios`, `usuario_rol`, `horarios_apertura`, `almacen`, `reservaciones`, `reservacion_materiales`, `asistencias`, `notificaciones`, `bitacora_movimientos`), índices, triggers y los datos semilla iniciales.
4. Ve a **Project Settings → API** y guarda estos 3 valores:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon public key** (para el navegador en `js/config.js`)
   - **service_role secret key** (exclusivamente para `apps-script/Code.gs`, nunca en el frontend)

### Paso 2 — Desplegar Google Apps Script como Web App (2 min)
1. Ingresa a [script.google.com](https://script.google.com/) con la cuenta de Google que administrará el calendario y envío de correos del taller, y crea un **Nuevo proyecto** (ej. `TallerSoldaduraUNE`).
2. Reemplaza el código de `Código.gs` por el contenido completo de [`apps-script/Code.gs`](apps-script/Code.gs).
3. En la sección superior del archivo, configura las constantes:
   ```javascript
   var ADMIN_EMAIL = 'admin.taller@une.edu.mx'; // Correo real donde llegarán las solicitudes
   var SUPABASE_URL = 'https://TU-PROYECTO.supabase.co';
   var SUPABASE_SERVICE_KEY = 'TU_SUPABASE_SERVICE_ROLE_KEY';
   var APP_WEB_URL = 'https://tu-sitio.netlify.app'; // Se actualiza tras el Paso 4
   var TIMEZONE = 'America/Monterrey';
   ```
4. Haz clic en **Implementar → Nueva implementación**:
   - Tipo: **Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
5. Autoriza los permisos solicitados (envío de correos, Google Calendar y conexión externa a Supabase) y copia la **URL de la aplicación web** (termina en `/exec`).

### Paso 3 — Configurar producción en Netlify sin subir `js/config.js` a GitHub (1 min)
El repositorio incluye [`netlify.toml`](netlify.toml) (`publish = "."`), que genera automáticamente `js/config.js` durante el despliegue usando las variables de entorno de Netlify sin exponer llaves en Git:

1. En tu proyecto de Netlify, entra a **Site configuration → Environment variables** y agrega estas 4 variables:
   - `DEMO_MODE` = `false`
   - `SUPABASE_URL` = `https://TU-PROYECTO.supabase.co`
   - `SUPABASE_ANON_KEY` = `TU_ANON_KEY`
   - `APPS_SCRIPT_URL` = `https://script.google.com/macros/s/TU_DEPLOYMENT_ID/exec`
2. Confirma en **Build & deploy → Build settings** que **Publish directory** sea `.` (y que el comando provenga de `netlify.toml`).
3. Si tu base de datos en Supabase ya existía previamente, ejecuta la **Sección 7** de [`supabase/schema.sql`](supabase/schema.sql) (*Alta idempotente de los 3 administradores reales*) en el **SQL Editor** de Supabase para asegurar que `jsilva@une.edu.mx`, `a188768@une.edu.mx` y `a188075@une.edu.mx` queden activos sin borrar reservaciones.
4. Ve a **Deploys → Trigger deploy → Deploy site** para regenerar `js/config.js` en Netlify. Al finalizar, el badge *"Modo prueba: datos de ejemplo"* desaparecerá y el sitio sincronizará en tiempo real con Supabase entre celular y computadora.

> **Desarrollo local:** copia `js/config.example.js` como `js/config.js` (ignorado por `.gitignore`) para probar en local en modo demo (`DEMO_MODE: true`) o apuntando a tu instancia de Supabase (`DEMO_MODE: false`).

### Paso 4 — Conectar la URL pública en Apps Script (opcional recomendado)
1. Copia tu URL pública HTTPS de Netlify (ej. `https://tallersoldaduraprog.netlify.app`) en la constante `APP_WEB_URL` de `apps-script/Code.gs`.
2. Publica una nueva versión en **Implementar → Administrar implementaciones** para que el botón *"Ir al Panel de Administración"* de las respuestas de 1 clic apunte a tu sitio.

### Paso 5 — Verificación rápida punta a punta
1. Abre tu URL de Netlify (`index.html`), inicia sesión como `juan.perez@une.edu.mx` con matrícula `188001` y registra una nueva solicitud para el siguiente día hábil.
2. Verifica que el alumno reciba el **Correo #1** y que `ADMIN_EMAIL` reciba el **Correo #2** con los botones **`[✅ APROBAR]`** y **`[❌ RECHAZAR]`**.
3. Haz clic en **`[✅ APROBAR]`** desde el correo del administrador y confirma:
   - La página de respuesta institucional UNE muestra la autorización exitosa.
   - El horario aparece tachado como *Ocupado* en `index.html`.
   - Las existencias se descontaron en Supabase (`almacen`) y quedaron registradas en `bitacora_movimientos`.
   - Se creó el evento en Google Calendar y llegó el **Correo #3** al alumno.

---

## Notas técnicas
- **Sin Google OAuth:** El inicio de sesión institucional valida el dominio `@une.edu.mx` y contraseñas almacenadas en SHA-256 directamente contra la tabla `usuarios`, evitando dependencias de cuentas Google para los alumnos.
- **Compatibilidad CORS con Apps Script:** Las llamadas `POST` desde `js/api.js` envían `Content-Type: text/plain;charset=utf-8` con `redirect: "follow"` para evitar errores de *preflight* CORS en navegadores modernos.
- **Endurecimiento en producción:** Al final de `supabase/schema.sql` se incluyen recomendaciones de políticas **Row Level Security (RLS)** y funciones RPC para despliegues institucionales abiertos a internet.
