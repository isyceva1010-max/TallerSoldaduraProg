-- ============================================================================
-- SISTEMA DE RESERVACIÓN Y CONTROL DE ALMACÉN - TALLER DE SOLDADURA (UNE)
-- Esquema PostgreSQL listo para ejecutarse en una sola corrida en el
-- SQL Editor de Supabase.
-- ============================================================================
-- NOTA:
--   - Autenticación propia institucional validando dominio @une.edu.mx.
--   - NO utiliza Google OAuth.
--   - Las contraseñas semilla se almacenan en SHA-256 hex (compatible 100% con
--     js/data.js y js/api.js).
-- ============================================================================

-- Limpieza opcional para permitir re-ejecución limpia en entornos de prueba
DROP TABLE IF EXISTS bloqueos_temporales CASCADE;
DROP TABLE IF EXISTS bitacora_movimientos CASCADE;
DROP TABLE IF EXISTS notificaciones CASCADE;
DROP TABLE IF EXISTS asistencias CASCADE;
DROP TABLE IF EXISTS reservacion_materiales CASCADE;
DROP TABLE IF EXISTS reservaciones CASCADE;
DROP TABLE IF EXISTS almacen CASCADE;
DROP TABLE IF EXISTS horarios_apertura CASCADE;
DROP TABLE IF EXISTS usuario_rol CASCADE;
DROP TABLE IF EXISTS usuarios CASCADE;
DROP TABLE IF EXISTS roles CASCADE;

-- ============================================================================
-- 1. DEFINICIÓN DE LAS 10 TABLAS PRINCIPALES
-- ============================================================================

-- 1) roles: Catálogo de roles institucionales
CREATE TABLE roles (
  id_rol SERIAL PRIMARY KEY,
  nombre_rol TEXT NOT NULL UNIQUE CHECK (nombre_rol IN ('alumno', 'maestro', 'administrador'))
);

-- 2) usuarios: Alumnos (sin contraseña, matrícula de 6 dígitos), maestros y administradores (@une.edu.mx)
CREATE TABLE usuarios (
  id_usuario SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  correo TEXT NOT NULL UNIQUE CHECK (lower(correo) LIKE '%@une.edu.mx'),
  contrasena_hash TEXT NULL,
  matricula TEXT NULL CHECK (matricula IS NULL OR matricula ~ '^[0-9]{6}$'),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice único filtrado: evita matrículas duplicadas permitiendo NULL en personal docente/admin
CREATE UNIQUE INDEX idx_usuarios_matricula_unica
  ON usuarios (matricula)
  WHERE matricula IS NOT NULL;

-- 3) usuario_rol: Relación muchos a muchos entre usuarios y roles
CREATE TABLE usuario_rol (
  id_usuario INT NOT NULL REFERENCES usuarios(id_usuario) ON DELETE CASCADE,
  id_rol INT NOT NULL REFERENCES roles(id_rol) ON DELETE CASCADE,
  PRIMARY KEY (id_usuario, id_rol)
);

-- 4) horarios_apertura: Franjas de operación del taller (1 = Lunes .. 7 = Domingo)
CREATE TABLE horarios_apertura (
  id_horario SERIAL PRIMARY KEY,
  dia_semana SMALLINT NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
  hora_apertura TIME NOT NULL,
  hora_cierre TIME NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (hora_cierre > hora_apertura)
);

-- 5) almacen: Inventario de herramientas, consumibles y EPP del taller (Almacén PIAR)
CREATE TABLE almacen (
  id_item SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('herramienta', 'consumible', 'epp')),
  subcategoria VARCHAR(80) NULL,
  unidad TEXT NOT NULL,
  existencia INTEGER NOT NULL DEFAULT 0 CHECK (existencia >= 0),
  stock_maximo INTEGER NULL CHECK (stock_maximo IS NULL OR stock_maximo >= 0),
  descripcion TEXT NULL,
  observaciones VARCHAR(300) NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6) reservaciones: Solicitudes y reservaciones de horario en el taller
CREATE TABLE reservaciones (
  id_reservacion SERIAL PRIMARY KEY,
  folio TEXT NOT NULL UNIQUE,
  id_alumno INT NOT NULL,
  fecha_uso DATE NOT NULL,
  hora_entrada TIME NOT NULL,
  hora_salida TIME NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'autorizada', 'rechazada', 'cancelada')),
  token_aprobacion TEXT NOT NULL UNIQUE,
  comentario_resolucion TEXT NULL,
  resuelto_por INT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (hora_salida > hora_entrada),
  CONSTRAINT reservaciones_id_alumno_fkey
    FOREIGN KEY (id_alumno) REFERENCES usuarios(id_usuario) ON DELETE RESTRICT,
  CONSTRAINT reservaciones_resuelto_por_fkey
    FOREIGN KEY (resuelto_por) REFERENCES usuarios(id_usuario) ON DELETE SET NULL
);

-- 7) reservacion_materiales: Detalle de herramientas/consumibles/EPP por reservación
CREATE TABLE reservacion_materiales (
  id_detalle SERIAL PRIMARY KEY,
  id_reservacion INT NOT NULL REFERENCES reservaciones(id_reservacion) ON DELETE CASCADE,
  id_item INT NOT NULL REFERENCES almacen(id_item) ON DELETE RESTRICT,
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  UNIQUE (id_reservacion, id_item)
);

-- 8) asistencias: Registro de hora real de entrada y salida en el taller
CREATE TABLE asistencias (
  id_asistencia SERIAL PRIMARY KEY,
  id_reservacion INT NOT NULL UNIQUE REFERENCES reservaciones(id_reservacion) ON DELETE CASCADE,
  hora_entrada_real TIMESTAMPTZ NULL,
  hora_salida_real TIMESTAMPTZ NULL,
  registrado_por INT NULL REFERENCES usuarios(id_usuario) ON DELETE SET NULL
);

-- 9) notificaciones: Historial de correos y avisos enviados
CREATE TABLE notificaciones (
  id_notificacion SERIAL PRIMARY KEY,
  id_reservacion INT NULL REFERENCES reservaciones(id_reservacion) ON DELETE SET NULL,
  destinatario TEXT NOT NULL,
  tipo TEXT NOT NULL,
  estado_envio TEXT NOT NULL,
  detalle TEXT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10) bitacora_movimientos: Auditoría de operaciones sobre solicitudes, horarios y almacén
CREATE TABLE bitacora_movimientos (
  id_movimiento SERIAL PRIMARY KEY,
  id_usuario INT NULL REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
  id_reservacion INT NULL REFERENCES reservaciones(id_reservacion) ON DELETE SET NULL,
  id_item INT NULL REFERENCES almacen(id_item) ON DELETE SET NULL,
  accion TEXT NOT NULL,
  detalle TEXT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11) bloqueos_temporales: Apartado temporal ("soft lock") para evitar empalmes en vivo
CREATE TABLE bloqueos_temporales (
  id_bloqueo SERIAL PRIMARY KEY,
  token_sesion TEXT NOT NULL UNIQUE,
  id_usuario INT NULL REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
  fecha_uso DATE NOT NULL,
  hora_entrada TIME NOT NULL,
  hora_salida TIME NOT NULL,
  materiales JSONB NOT NULL DEFAULT '[]'::jsonb,
  expira_en TIMESTAMPTZ NOT NULL,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (hora_salida > hora_entrada)
);

ALTER TABLE bloqueos_temporales DISABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bloqueos_temporales TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE bloqueos_temporales_id_bloqueo_seq TO anon, authenticated;

-- ============================================================================
-- 2. ÍNDICES PARA CONSULTAS FRECUENTES
-- ============================================================================

CREATE INDEX idx_reservaciones_fecha_estado ON reservaciones (fecha_uso, estado);
CREATE INDEX idx_reservaciones_alumno ON reservaciones (id_alumno);
CREATE INDEX idx_reservaciones_folio ON reservaciones (folio);
CREATE INDEX idx_bitacora_creado_en ON bitacora_movimientos (creado_en DESC);
CREATE INDEX idx_horarios_dia_activo ON horarios_apertura (dia_semana, activo);
CREATE INDEX idx_bloqueos_fecha_expira ON bloqueos_temporales (fecha_uso, expira_en);

-- ============================================================================
-- 3. TRIGGERS DE ACTUALIZACIÓN AUTOMÁTICA DE TIMESTAMPS
-- ============================================================================

CREATE OR REPLACE FUNCTION actualizar_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.actualizado_en = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_almacen_actualizado_en
  BEFORE UPDATE ON almacen
  FOR EACH ROW
  EXECUTE FUNCTION actualizar_timestamp();

CREATE TRIGGER trg_reservaciones_actualizado_en
  BEFORE UPDATE ON reservaciones
  FOR EACH ROW
  EXECUTE FUNCTION actualizar_timestamp();

CREATE TRIGGER trg_bloqueos_actualizado_en
  BEFORE UPDATE ON bloqueos_temporales
  FOR EACH ROW
  EXECUTE FUNCTION actualizar_timestamp();

-- ============================================================================
-- 4. DATOS SEMILLA (IDÉNTICOS A js/data.js)
-- ============================================================================

-- 4.1 Roles
INSERT INTO roles (id_rol, nombre_rol) VALUES
  (1, 'alumno'),
  (2, 'maestro'),
  (3, 'administrador');

-- 4.2 Usuarios (alumnos con matrícula de 6 dígitos sin contraseña;
--     personal docente/administrativo con contraseña en SHA-256 hex):
--   Maestro2026! => ea8ee62183eec56bec05de7eeb2ac348ca765846c76a79ef26034eca2fd2b0db
--   Admin2026!   => 04445e6487736590d1ef50186b414e737e0164683cbbec64e00e73c000fd3bef
--   (Las contraseñas de los 3 administradores reales se entregan por separado.)
INSERT INTO usuarios (id_usuario, nombre, correo, contrasena_hash, matricula, activo) VALUES
  (1, 'Juan Pérez López',        'juan.perez@une.edu.mx',    NULL,                                                                '188001', TRUE),
  (2, 'María García Torres',     'maria.garcia@une.edu.mx',  NULL,                                                                '188002', TRUE),
  (3, 'Ing. Carlos Méndez Ruiz', 'carlos.mendez@une.edu.mx', 'ea8ee62183eec56bec05de7eeb2ac348ca765846c76a79ef26034eca2fd2b0db',  NULL,     TRUE),
  (4, 'Ing. Laura Morales Vega', 'admin.taller@une.edu.mx',  '04445e6487736590d1ef50186b414e737e0164683cbbec64e00e73c000fd3bef',  NULL,     TRUE),
  (5, 'J. Silva',                'jsilva@une.edu.mx',        '13ce808efdc665ec0393fcbc2369687529453d92fb8f6251eae88e64f1e997c6',  NULL,     TRUE),
  (6, 'Administrador A188768',   'a188768@une.edu.mx',       'c3bf15dc261bd6c06057b99f62b73e8c97f589563db5342d59e7ac11b3f151d6',  NULL,     TRUE),
  (7, 'Administrador A188075',   'a188075@une.edu.mx',       '989c3138e2a2f767e807dc2d6d1978fe623765836781dd9c613898ffa6b37cd4',  NULL,     TRUE);

-- 4.3 Asignación de roles
INSERT INTO usuario_rol (id_usuario, id_rol) VALUES
  (1, 1), -- Juan Pérez López: alumno
  (2, 1), -- María García Torres: alumno
  (3, 2), -- Ing. Carlos Méndez Ruiz: maestro
  (4, 3), -- Ing. Laura Morales Vega: administrador
  (4, 2), -- Ing. Laura Morales Vega: maestro
  (5, 3), -- J. Silva: administrador
  (6, 3), -- Administrador A188768: administrador
  (7, 3); -- Administrador A188075: administrador

-- 4.4 Horarios de apertura
-- Lunes (1) a Viernes (5): 4 franjas activas cada día
-- Sábado (6): 09:00-12:00 inactivo por defecto
INSERT INTO horarios_apertura (dia_semana, hora_apertura, hora_cierre, activo) VALUES
  -- Lunes (1)
  (1, '08:00', '10:00', TRUE),
  (1, '10:00', '12:00', TRUE),
  (1, '12:00', '14:00', TRUE),
  (1, '15:00', '17:00', TRUE),
  -- Martes (2)
  (2, '08:00', '10:00', TRUE),
  (2, '10:00', '12:00', TRUE),
  (2, '12:00', '14:00', TRUE),
  (2, '15:00', '17:00', TRUE),
  -- Miércoles (3)
  (3, '08:00', '10:00', TRUE),
  (3, '10:00', '12:00', TRUE),
  (3, '12:00', '14:00', TRUE),
  (3, '15:00', '17:00', TRUE),
  -- Jueves (4)
  (4, '08:00', '10:00', TRUE),
  (4, '10:00', '12:00', TRUE),
  (4, '12:00', '14:00', TRUE),
  (4, '15:00', '17:00', TRUE),
  -- Viernes (5)
  (5, '08:00', '10:00', TRUE),
  (5, '10:00', '12:00', TRUE),
  (5, '12:00', '14:00', TRUE),
  (5, '15:00', '17:00', TRUE),
  -- Sábado (6) - cerrado por defecto
  (6, '09:00', '12:00', FALSE);

-- 4.5 Catálogo real de almacén PIAR (50 artículos exactos: herramienta, consumible, epp)
-- Nota: Las existencias se manejan en números enteros y `descripcion` se muestra al alumno;
--       `observaciones` es exclusivo del panel de Administrador/Maestro.
INSERT INTO almacen (id_item, nombre, tipo, subcategoria, unidad, existencia, stock_maximo, descripcion, observaciones, activo) VALUES
  (1,  'Soldadora Inversora SMAW (Munich 110V)', 'herramienta', 'Eléctricas', 'pza', 1, 1, 'Equipo para soldadura por electrodo revestido.', '[ATENCIÓN] Pinza portaelectrodo sin tornillo de sujeción (requiere tornillo para usarse).', TRUE),
  (2,  'Amoladoras / Pulidor', 'herramienta', 'Eléctricas', 'pza', 1, 2, 'Herramienta eléctrica para cortar y desbastar metal.', '[ATENCIÓN] Una amoladora tiene el switch de encendido dañado.', TRUE),
  (3,  'Piqueta martillo para soldador', 'herramienta', 'Manuales', 'pza', 2, 2, 'Retira escoria tras el cordón de soldadura.', 'Para retirar escoria.', TRUE),
  (4,  'Cepillo de alambre', 'herramienta', 'Manuales', 'pza', 5, 5, 'Limpia óxido, escoria y salpicaduras metálicas.', 'Limpieza de óxido, escoria y salpicaduras.', TRUE),
  (5,  'Escuadra magnética', 'herramienta', 'Manuales', 'pza', 1, 1, 'Sujeta piezas metálicas en ángulo al soldar.', 'Para sujetar piezas metálicas al soldar (en PIAR-REDES figuraban 2).', TRUE),
  (6,  'Tornillo de banco 4"', 'herramienta', 'Manuales', 'pza', 1, 1, 'Fija piezas para cortar, lijar o armar.', 'Sujeción fija para corte, lijado o armado.', TRUE),
  (7,  'Prensa de hierro nodular 4"', 'herramienta', 'Manuales', 'pza', 1, 1, 'Sujeción manual tipo "C" para piezas.', 'Sujeción tipo "C".', TRUE),
  (8,  'Prensa esquinera profesional 3" (aluminio)', 'herramienta', 'Manuales', 'pza', 3, 3, 'Sujeta uniones metálicas exactas a 90°.', 'Para uniones de piezas a 90 grados.', TRUE),
  (9,  'Pinza de presión', 'herramienta', 'Manuales', 'pza', 1, 2, 'Sujeta y bloquea piezas firmemente sin soltar.', '[ATENCIÓN] 1 pinza de presión de 5" no sirve.', TRUE),
  (10, 'Llave de amoladora', 'herramienta', 'Manuales', 'pza', 1, 1, 'Ajusta y cambia discos en la amoladora.', 'Para cambiar discos de corte/desbaste.', TRUE),
  (11, 'Cincel', 'herramienta', 'Manuales', 'pza', 1, 1, 'Corta o desbasta metal en frío.', 'Corte o desbaste de metal en frío.', TRUE),
  (12, 'Pinza corta pernos 24" (cizallas)', 'herramienta', 'Manuales', 'pza', 1, 1, 'Corta varillas, pernos y alambre grueso.', 'Corte de varillas/metal.', TRUE),
  (13, 'Juego de dados matriz para dobladora de tubo', 'herramienta', 'Manuales', 'pza', 5, 6, 'Moldes para doblar tubos de acero.', 'Herrería / doblado de tubos de acero.', TRUE),
  (14, 'Electrodos E6013 1/8"', 'consumible', 'Aporte', 'kg', 6, 10, 'Material de aporte para soldadura SMAW.', 'Electrodo de aporte para soldadura SMAW.', TRUE),
  (15, 'Carrete de microalambre tubular sin gas 1 kg (Truper 13750, FCAW)', 'consumible', 'Aporte', 'kg', 3, 3, 'Alambre tubular de aporte sin gas.', 'Soldadura de núcleo fundente (en PIAR-REDES figuraban 4 kg).', TRUE),
  (16, 'Paquete puntas de contacto 0.9 mm (.035")', 'consumible', 'Aporte', 'pza', 3, 10, 'Repuesto conductor para antorcha MIG/FCAW.', '[STOCK BAJO] Repuesto para soldadora MIG/FCAW.', TRUE),
  (17, 'Cristal para careta sombra 12', 'consumible', 'Aporte', 'pza', 100, 100, 'Filtro oscuro de repuesto para caretas.', 'Filtro pasivo de repuesto para caretas de soldar.', TRUE),
  (18, 'Discos de corte (para metal)', 'consumible', 'Abrasivos', 'caja', 3, 3, 'Discos abrasivos para corte de metal.', 'Cada caja contiene 50 discos.', TRUE),
  (19, 'Disco lija laminado (Discos Flap)', 'consumible', 'Abrasivos', 'pza', 7, 7, 'Desbasta y pule cordones de soldadura.', 'Desbaste y pulido de metales.', TRUE),
  (20, 'Disco abrasivo Austromex 733 corte metal 14"', 'consumible', 'Abrasivos', 'pza', 1, 3, 'Disco grande para cortadora de metal.', '[STOCK BAJO] Para cortadora sensitiva/tronzadora.', TRUE),
  (21, 'Disco rueda abrasiva', 'consumible', 'Abrasivos', 'pza', 1, 1, 'Rueda abrasiva para esmeril de banco.', 'Óxido de aluminio para esmeril de banco.', TRUE),
  (22, 'Cardas circulares para esmeril de banco (6" Truper)', 'consumible', 'Abrasivos', 'pza', 2, 2, 'Cepillo giratorio para limpiar y pulir metal.', 'Limpieza y acabado fino en metal.', TRUE),
  (23, 'Brocas para metal', 'consumible', 'Abrasivos', 'pza', 2, 2, 'Perforación precisa en piezas metálicas.', 'Adicional: el Kit de Brocas incluye 2 brocas de metal (5/32 y 7/32).', TRUE),
  (24, 'Primario para herreros', 'consumible', 'Abrasivos', 'pza', 1, 1, 'Prepara superficies metálicas antes de pintar.', 'Preparación de superficies metálicas.', TRUE),
  (25, 'Fondo anticorrosivo (Berel Noxid rojo óxido)', 'consumible', 'Abrasivos', 'litro', 1, 1, 'Protege hierro y acero contra oxidación.', 'Protección contra corrosión en hierro/acero.', TRUE),
  (26, 'Pintura aerosol Aerocomex rojo metálico', 'consumible', 'Abrasivos', 'pza', 1, 1, 'Pintura en spray acabado rojo metálico.', 'Uso en metal ferroso (50% restante).', TRUE),
  (27, 'Pintura en aerosol (Pretul cromado metálico)', 'consumible', 'Abrasivos', 'pza', 1, 1, 'Pintura en spray acabado cromado metálico.', 'Acabado cromado metálico (50% restante).', TRUE),
  (28, 'Lubricante multiusos WD-40', 'consumible', 'Abrasivos', 'pza', 0, 2, 'Lubrica, afloja piezas y desplaza humedad.', '[AGOTADO] Se indica que se necesita comprar.', TRUE),
  (29, 'Careta para soldar eléctrica Oakland', 'epp', 'EPP', 'pza', 4, 4, 'Protege rostro y ojos con oscurecimiento automático.', '[ATENCIÓN] 1 careta dañada del mecanismo de apertura.', TRUE),
  (30, 'Careta para soldar eléctrica Foy', 'epp', 'EPP', 'pza', 1, 1, 'Protege rostro y ojos con filtro electrónico.', 'Careta electrónica en buen estado.', TRUE),
  (31, 'Careta para soldar pasiva (Cabel)', 'epp', 'EPP', 'pza', 2, 2, 'Protege rostro y vista con filtro fijo.', '[ATENCIÓN] Se encuentran deterioradas del visor.', TRUE),
  (32, 'Careta para soldar manual', 'epp', 'EPP', 'pza', 1, 1, 'Escudo manual contra chispas y radiación.', '[ATENCIÓN] Falta colocarle el vidrio (hay cristales sombra 12 en stock).', TRUE),
  (33, 'Careta de protección facial (esmerilado/pulido)', 'epp', 'EPP', 'pza', 2, 2, 'Visor transparente contra chispas al esmerilar.', '[ATENCIÓN] Una se encuentra dañada.', TRUE),
  (34, 'Guantes para soldar', 'epp', 'EPP', 'par', 11, 11, 'Protegen manos del calor y chispas.', 'Azules: 6, Rojos: 2, Blancos: 3.', TRUE),
  (35, 'Petos / Delantales de carnaza', 'epp', 'EPP', 'pza', 6, 6, 'Protege torso y piernas contra salpicaduras.', '[ATENCIÓN] 2 amarillos y 5 blancos; uno tiene la correa rota.', TRUE),
  (36, 'Polainas de carnaza', 'epp', 'EPP', 'par', 7, 7, 'Protegen calzado y tobillos de chispas.', '4 Dogotuls, 2 INFRA y 1 sin marca.', TRUE),
  (37, 'Mangas de carnaza para soldador', 'epp', 'EPP', 'par', 9, 10, 'Protegen brazos del calor y salpicaduras.', '[ATENCIÓN] Amarillas: 6, Blancas: 2, Naranja: 1, Rojas: 0 (agotadas).', TRUE),
  (38, 'Lentes de seguridad micas claras', 'epp', 'EPP', 'pza', 15, 18, 'Protegen ojos contra partículas al cortar.', '[ATENCIÓN] Sumando ambos registros (4/4 y 11/14); 2 rotos.', TRUE),
  (39, 'Protectores auditivos', 'epp', 'EPP', 'pza', 10, 11, 'Reducen ruido intenso de máquinas y esmeril.', 'Concha: 2/2, Tapones desechables: 8/9 (útiles para amoladora/esmeril).', TRUE),
  (40, 'Escuadra de 30 cm con nivel', 'herramienta', 'Medición', 'pza', 1, 1, 'Mide ángulos rectos y verifica nivelación.', 'Instrumento de medición y trazado.', TRUE),
  (41, 'Flexómetro Truper 5 m', 'herramienta', 'Medición', 'pza', 2, 2, 'Cinta métrica retráctil para medir longitudes.', 'Instrumento de medición y trazado.', TRUE),
  (42, 'Regla metálica 30 cm', 'herramienta', 'Medición', 'pza', 3, 3, 'Mide y traza líneas rectas en metal.', 'Instrumento de medición y trazado.', TRUE),
  (43, 'Vernier (carátula / análogo / digital)', 'herramienta', 'Medición', 'pza', 1, 1, 'Mide espesores y diámetros con precisión.', 'Verificar disponibilidad exacta en almacén PIAR.', TRUE),
  (44, 'Micrómetro', 'herramienta', 'Medición', 'pza', 1, 1, 'Mide dimensiones pequeñas con alta precisión.', 'Verificar disponibilidad exacta en almacén PIAR.', TRUE),
  (45, 'Lona roja protectora para soldadura (A-EQSOLDAR-LONARJ)', 'epp', 'PIAR-REDES', 'pza', 1, 1, 'Aísla el área contra chispas y fuego.', '[ATENCIÓN] Solo aparece en hoja PIAR-REDES (verificar existencia / solicitar).', TRUE),
  (46, 'Máquina de soldar (C-EQSOLDAR-MQSOLD)', 'herramienta', 'PIAR-REDES', 'pza', 1, 1, 'Equipo eléctrico para unir piezas metálicas.', '[ATENCIÓN] Solo en PIAR-REDES; verificar si es soldadora MIG/microalambre.', TRUE),
  (47, 'Lijas de fierro (B-CONSUMIBLE-LIJFIER)', 'consumible', 'PIAR-REDES', 'pza', 3, 3, 'Lija manual para alisar y limpiar metal.', 'Solo aparece en hoja PIAR-REDES (verificar existencia).', TRUE),
  (48, 'Rodillo para dobladora de tubo (A-HERRAMIENTA-RDLLS)', 'herramienta', 'PIAR-REDES', 'pza', 2, 2, 'Accesorio guía para curvar tubos metálicos.', 'Solo aparece en hoja PIAR-REDES (verificar existencia).', TRUE),
  (49, 'Adaptadores para doblador de tubos (C-HERRAMIENTA-ADPDO)', 'herramienta', 'PIAR-REDES', 'pza', 0, 1, 'Acople auxiliar para doblar distintos diámetros.', '[AGOTADO] Solo en PIAR-REDES (SOLICITAR).', TRUE),
  (50, 'Segueta / Cegueta (C-HERRAMIENTA-CEGU)', 'herramienta', 'PIAR-REDES', 'pza', 0, 1, 'Arco con hoja dentada para cortar metal.', '[AGOTADO] Solo en PIAR-REDES (SOLICITAR).', TRUE);

-- 4.6 Reservaciones de ejemplo (CURRENT_DATE + 1):
--   1 autorizada (Juan Pérez López, 10:00-12:00)
--   1 pendiente  (María García Torres, 12:00-14:00)
INSERT INTO reservaciones (
  id_reservacion,
  folio,
  id_alumno,
  fecha_uso,
  hora_entrada,
  hora_salida,
  estado,
  token_aprobacion,
  comentario_resolucion,
  resuelto_por
) VALUES
  (
    1,
    'TS-2026-0001',
    1,
    CURRENT_DATE + 1,
    '10:00',
    '12:00',
    'autorizada',
    'tok-une-2026-0001-demo',
    'Autorizada para práctica de soldadura SMAW.',
    4
  ),
  (
    2,
    'TS-2026-0002',
    2,
    CURRENT_DATE + 1,
    '12:00',
    '14:00',
    'pendiente',
    'tok-une-2026-0002-demo',
    NULL,
    NULL
  );

-- 4.7 Materiales de las reservaciones de ejemplo (alineados con catálogo PIAR)
INSERT INTO reservacion_materiales (id_reservacion, id_item, cantidad) VALUES
  -- Reservación 1 (autorizada)
  (1, 14, 2), -- Electrodos E6013 1/8" (2 kg)
  (1, 30, 1), -- Careta para soldar eléctrica Foy (1 pza)
  -- Reservación 2 (pendiente)
  (2, 29, 1), -- Careta para soldar eléctrica Oakland (1 pza)
  (2, 34, 1), -- Guantes para soldar (1 par)
  (2, 4,  1); -- Cepillo de alambre (1 pza)

-- 4.8 Notificaciones iniciales de ejemplo
INSERT INTO notificaciones (id_reservacion, destinatario, tipo, estado_envio, detalle) VALUES
  (1, 'juan.perez@une.edu.mx',   'resolucion_autorizada', 'enviado', 'Confirmación de reservación autorizada TS-2026-0001.'),
  (2, 'maria.garcia@une.edu.mx', 'recepcion_solicitud',   'enviado', 'Confirmación de recepción de solicitud pendiente TS-2026-0002.');

-- 4.9 Bitácora inicial de movimientos
INSERT INTO bitacora_movimientos (id_usuario, id_reservacion, id_item, accion, detalle) VALUES
  (1, 1, NULL, 'CREAR_SOLICITUD',   'Juan Pérez López registró la solicitud TS-2026-0001.'),
  (4, 1, NULL, 'APROBAR_SOLICITUD', 'Ing. Laura Morales Vega autorizó la solicitud TS-2026-0001.'),
  (4, 1, 14,   'DESCUENTO_ALMACEN', 'Reserva de 2 kg de Electrodos E6013 1/8" (TS-2026-0001).'),
  (2, 2, NULL, 'CREAR_SOLICITUD',   'María García Torres registró la solicitud TS-2026-0002 en espera de aprobación.');

-- ============================================================================
-- 5. SINCRONIZACIÓN DE SECUENCIAS SERIAL TRAS CARGA SEMILLA
-- ============================================================================

SELECT setval(pg_get_serial_sequence('roles', 'id_rol'), COALESCE((SELECT MAX(id_rol) FROM roles), 1), TRUE);
SELECT setval(pg_get_serial_sequence('usuarios', 'id_usuario'), COALESCE((SELECT MAX(id_usuario) FROM usuarios), 1), TRUE);
SELECT setval(pg_get_serial_sequence('horarios_apertura', 'id_horario'), COALESCE((SELECT MAX(id_horario) FROM horarios_apertura), 1), TRUE);
SELECT setval(pg_get_serial_sequence('almacen', 'id_item'), COALESCE((SELECT MAX(id_item) FROM almacen), 1), TRUE);
SELECT setval(pg_get_serial_sequence('reservaciones', 'id_reservacion'), COALESCE((SELECT MAX(id_reservacion) FROM reservaciones), 1), TRUE);
SELECT setval(pg_get_serial_sequence('reservacion_materiales', 'id_detalle'), COALESCE((SELECT MAX(id_detalle) FROM reservacion_materiales), 1), TRUE);
SELECT setval(pg_get_serial_sequence('asistencias', 'id_asistencia'), COALESCE((SELECT MAX(id_asistencia) FROM asistencias), 1), TRUE);
SELECT setval(pg_get_serial_sequence('notificaciones', 'id_notificacion'), COALESCE((SELECT MAX(id_notificacion) FROM notificaciones), 1), TRUE);
SELECT setval(pg_get_serial_sequence('bitacora_movimientos', 'id_movimiento'), COALESCE((SELECT MAX(id_movimiento) FROM bitacora_movimientos), 1), TRUE);

-- ============================================================================
-- 6. NOTAS DE SEGURIDAD Y ROW LEVEL SECURITY (RLS) PARA SUPABASE
-- ============================================================================
-- En Supabase, por defecto las tablas creadas mediante SQL Editor tienen RLS
-- desactivado, lo que permite que el frontend estático (usando SUPABASE_ANON_KEY)
-- y Google Apps Script (usando SUPABASE_SERVICE_KEY) operen de inmediato en una
-- entrega académica o piloto controlado.
--
-- Recomendaciones para endurecimiento en producción institucional:
--   1. Habilitar RLS en todas las tablas:
--        ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
--        ALTER TABLE reservaciones ENABLE ROW LEVEL SECURITY;
--        ALTER TABLE almacen ENABLE ROW LEVEL SECURITY;
--        ... (y demás tablas)
--   2. Reemplazar el acceso directo con `anon` sobre `usuarios` por una función
--      RPC `SECURITY DEFINER` (ej. `autenticar_usuario(p_correo, p_hash)`) que
--      nunca exponga `contrasena_hash` al navegador y emita un JWT firmado o
--      utilice Supabase Auth (email/contraseña propia, sin Google OAuth).
--   3. Definir políticas por rol (`alumno`, `maestro`, `administrador`) para que:
--        - Alumnos solo lean y creen sus propias reservaciones y cancelen antes
--          de `fecha_uso`.
--        - Maestros y administradores lean todas las solicitudes, gestionen
--          `horarios_apertura`, `almacen`, `asistencias` y consulten `bitacora_movimientos`.
--   4. Mantener `SUPABASE_SERVICE_KEY` exclusivamente del lado de Google Apps Script
--      (nunca en `js/config.js` ni en repositorios Git).
-- ============================================================================

-- ============================================================================
-- 7. ALTA IDEMPOTENTE DE LOS 3 ADMINISTRADORES REALES (PARA BD YA EXISTENTE)
-- ============================================================================
-- Puedes copiar y ejecutar únicamente este bloque en el SQL Editor de Supabase
-- si las tablas ya fueron creadas previamente y deseas dar de alta o actualizar
-- a los 3 administradores sin borrar reservaciones ni datos existentes.
-- ============================================================================
INSERT INTO usuarios (nombre, correo, contrasena_hash, matricula, activo) VALUES
  ('J. Silva',              'jsilva@une.edu.mx',  '13ce808efdc665ec0393fcbc2369687529453d92fb8f6251eae88e64f1e997c6', NULL, TRUE),
  ('Administrador A188768', 'a188768@une.edu.mx', 'c3bf15dc261bd6c06057b99f62b73e8c97f589563db5342d59e7ac11b3f151d6', NULL, TRUE),
  ('Administrador A188075', 'a188075@une.edu.mx', '989c3138e2a2f767e807dc2d6d1978fe623765836781dd9c613898ffa6b37cd4', NULL, TRUE)
ON CONFLICT (correo) DO UPDATE SET
  nombre = EXCLUDED.nombre,
  contrasena_hash = EXCLUDED.contrasena_hash,
  activo = TRUE;

INSERT INTO usuario_rol (id_usuario, id_rol)
SELECT u.id_usuario, r.id_rol
FROM usuarios u
JOIN roles r ON r.nombre_rol = 'administrador'
WHERE u.correo IN ('jsilva@une.edu.mx', 'a188768@une.edu.mx', 'a188075@une.edu.mx')
ON CONFLICT (id_usuario, id_rol) DO NOTHING;

SELECT setval(pg_get_serial_sequence('usuarios', 'id_usuario'), COALESCE((SELECT MAX(id_usuario) FROM usuarios), 1), TRUE);
