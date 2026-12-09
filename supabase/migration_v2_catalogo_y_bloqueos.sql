-- ============================================================================
-- MIGRACIÓN INCREMENTAL V2: CATÁLOGO LIMPIO (DESCRIPCIONES + ENTEROS) Y
-- BLOQUEOS TEMPORALES ANTI-EMPALMES ("SOFT LOCKS")
-- ============================================================================
-- Seguro para ejecutar directamente en Supabase SQL Editor sobre una base
-- de datos existente: NO borra tablas, usuarios ni reservaciones previas.
-- ============================================================================

-- 1) Agregar columna `descripcion` a `almacen` (si aún no existe)
ALTER TABLE almacen
  ADD COLUMN IF NOT EXISTS descripcion TEXT NULL;

-- 2) Normalizar cantidades y existencias a números enteros estrictos (0.5 -> 1)
UPDATE almacen
SET existencia = 1,
    actualizado_en = NOW()
WHERE id_item IN (26, 27)
  AND existencia > 0
  AND existencia < 1;

ALTER TABLE almacen
  ALTER COLUMN existencia TYPE INTEGER
  USING (
    CASE
      WHEN existencia IS NULL OR existencia <= 0 THEN 0
      WHEN existencia < 1 THEN 1
      ELSE FLOOR(existencia)::INTEGER
    END
  );

ALTER TABLE almacen
  ALTER COLUMN stock_maximo TYPE INTEGER
  USING (
    CASE
      WHEN stock_maximo IS NULL THEN NULL
      WHEN stock_maximo <= 0 THEN 0
      WHEN stock_maximo < 1 THEN 1
      ELSE FLOOR(stock_maximo)::INTEGER
    END
  );

ALTER TABLE reservacion_materiales
  ALTER COLUMN cantidad TYPE INTEGER
  USING (
    CASE
      WHEN cantidad IS NULL OR cantidad <= 0 THEN 1
      WHEN cantidad < 1 THEN 1
      ELSE FLOOR(cantidad)::INTEGER
    END
  );

-- 3) Poblar descripciones ultra cortas para los 50 artículos del Almacén PIAR
UPDATE almacen AS a
SET descripcion = v.descripcion,
    actualizado_en = NOW()
FROM (
  VALUES
    (1,  'Equipo para soldadura por electrodo revestido.'),
    (2,  'Herramienta eléctrica para cortar y desbastar metal.'),
    (3,  'Retira escoria tras el cordón de soldadura.'),
    (4,  'Limpia óxido, escoria y salpicaduras metálicas.'),
    (5,  'Sujeta piezas metálicas en ángulo al soldar.'),
    (6,  'Fija piezas para cortar, lijar o armar.'),
    (7,  'Sujeción manual tipo "C" para piezas.'),
    (8,  'Sujeta uniones metálicas exactas a 90°.'),
    (9,  'Sujeta y bloquea piezas firmemente sin soltar.'),
    (10, 'Ajusta y cambia discos en la amoladora.'),
    (11, 'Corta o desbasta metal en frío.'),
    (12, 'Corta varillas, pernos y alambre grueso.'),
    (13, 'Moldes para doblar tubos de acero.'),
    (14, 'Material de aporte para soldadura SMAW.'),
    (15, 'Alambre tubular de aporte sin gas.'),
    (16, 'Repuesto conductor para antorcha MIG/FCAW.'),
    (17, 'Filtro oscuro de repuesto para caretas.'),
    (18, 'Discos abrasivos para corte de metal.'),
    (19, 'Desbasta y pule cordones de soldadura.'),
    (20, 'Disco grande para cortadora de metal.'),
    (21, 'Rueda abrasiva para esmeril de banco.'),
    (22, 'Cepillo giratorio para limpiar y pulir metal.'),
    (23, 'Perforación precisa en piezas metálicas.'),
    (24, 'Prepara superficies metálicas antes de pintar.'),
    (25, 'Protege hierro y acero contra oxidación.'),
    (26, 'Pintura en spray acabado rojo metálico.'),
    (27, 'Pintura en spray acabado cromado metálico.'),
    (28, 'Lubrica, afloja piezas y desplaza humedad.'),
    (29, 'Protege rostro y ojos con oscurecimiento automático.'),
    (30, 'Protege rostro y ojos con filtro electrónico.'),
    (31, 'Protege rostro y vista con filtro fijo.'),
    (32, 'Escudo manual contra chispas y radiación.'),
    (33, 'Visor transparente contra chispas al esmerilar.'),
    (34, 'Protegen manos del calor y chispas.'),
    (35, 'Protege torso y piernas contra salpicaduras.'),
    (36, 'Protegen calzado y tobillos de chispas.'),
    (37, 'Protegen brazos del calor y salpicaduras.'),
    (38, 'Protegen ojos contra partículas al cortar.'),
    (39, 'Reducen ruido intenso de máquinas y esmeril.'),
    (40, 'Mide ángulos rectos y verifica nivelación.'),
    (41, 'Cinta métrica retráctil para medir longitudes.'),
    (42, 'Mide y traza líneas rectas en metal.'),
    (43, 'Mide espesores y diámetros con precisión.'),
    (44, 'Mide dimensiones pequeñas con alta precisión.'),
    (45, 'Aísla el área contra chispas y fuego.'),
    (46, 'Equipo eléctrico para unir piezas metálicas.'),
    (47, 'Lija manual para alisar y limpiar metal.'),
    (48, 'Accesorio guía para curvar tubos metálicos.'),
    (49, 'Acople auxiliar para doblar distintos diámetros.'),
    (50, 'Arco con hoja dentada para cortar metal.')
) AS v(id_item, descripcion)
WHERE a.id_item = v.id_item;

-- 4) Crear tabla de bloqueos temporales (soft locks) anti-empalmes
CREATE TABLE IF NOT EXISTS bloqueos_temporales (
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

CREATE INDEX IF NOT EXISTS idx_bloqueos_fecha_expira
  ON bloqueos_temporales (fecha_uso, expira_en);

CREATE OR REPLACE FUNCTION actualizar_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.actualizado_en = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_bloqueos_actualizado_en ON bloqueos_temporales;
CREATE TRIGGER trg_bloqueos_actualizado_en
  BEFORE UPDATE ON bloqueos_temporales
  FOR EACH ROW
  EXECUTE FUNCTION actualizar_timestamp();

-- Mantener el mismo esquema de acceso abierto utilizado por las demás tablas
ALTER TABLE bloqueos_temporales DISABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE bloqueos_temporales TO anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE bloqueos_temporales_id_bloqueo_seq TO anon, authenticated;
