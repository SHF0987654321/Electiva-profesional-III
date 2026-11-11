-- Tabla 1: Clientes
CREATE TABLE clientes (
    cliente_id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    apellido VARCHAR(100) NOT NULL,
    correo VARCHAR(150) UNIQUE NOT NULL,
    pais VARCHAR(50) NOT NULL,
    fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tabla 2: Accesorios (Teclados, Pantallas, Audífonos, Controles, etc.)
CREATE TABLE accesorios (
    accesorio_id SERIAL PRIMARY KEY,
    nombre_producto VARCHAR(150) NOT NULL,
    categoria VARCHAR(50) NOT NULL,
    marca VARCHAR(50) NOT NULL,
    precio NUMERIC(10, 2) NOT NULL,
    stock INT NOT NULL
);

-- Tabla 3: Órdenes de Compra
CREATE TABLE ordenes (
    orden_id SERIAL PRIMARY KEY,
    cliente_id INT REFERENCES clientes(cliente_id),
    fecha_orden TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    total NUMERIC(10, 2) NOT NULL,
    estado_orden VARCHAR(30) NOT NULL
);

-- Tabla 4: Detalle de Órden
CREATE TABLE detalle_orden (
    detalle_id SERIAL PRIMARY KEY,
    orden_id INT REFERENCES ordenes(orden_id),
    accesorio_id INT REFERENCES accesorios(accesorio_id),
    cantidad INT NOT NULL,
    precio_unitario NUMERIC(10, 2) NOT NULL
);

-- Tabla 5: Pagos
CREATE TABLE pagos (
    pago_id SERIAL PRIMARY KEY,
    orden_id INT REFERENCES ordenes(orden_id),
    metodo_pago VARCHAR(50) NOT NULL,
    estado_pago VARCHAR(30) NOT NULL,
    referencia_pago VARCHAR(100) UNIQUE NOT NULL
);

-- Carga masiva de datos base y 1000 órdenes
DO $$
DECLARE
    v_cliente_id INT;
    v_accesorio_id INT;
    v_orden_id INT;
    v_precio NUMERIC(10,2);
    v_cantidad INT;
    v_total NUMERIC(10,2);
    v_nombre TEXT;
    v_apellido TEXT;
    v_correo TEXT;
    i INT;
    j INT;
    num_items INT;
    nombres TEXT[] := ARRAY['Juan', 'María', 'Carlos', 'Ana', 'Luis', 'Sofía', 'Alejandro', 'Valentina', 'Mateo', 'Lucía', 'Diego', 'Camila'];
    apellidos TEXT[] := ARRAY['Pérez', 'Gómez', 'Rodríguez', 'López', 'Martínez', 'García', 'González', 'Hernández', 'Díaz', 'Moreno'];
BEGIN
    -- Insertar 40 clientes con nombres y correos reales (@gmail.com)
    FOR i IN 1..40 LOOP
        v_nombre := nombres[1 + floor(random() * array_length(nombres, 1))];
        v_apellido := apellidos[1 + floor(random() * array_length(apellidos, 1))];
        v_correo := LOWER(TRANSLATE(v_nombre || '.' || v_apellido || i || '@gmail.com', 'áéíóúñ', 'aeioun'));

        INSERT INTO clientes (nombre, apellido, correo, pais)
        VALUES (
            v_nombre,
            v_apellido,
            v_correo,
            CASE (i % 4) WHEN 0 THEN 'Colombia' WHEN 1 THEN 'México' WHEN 2 THEN 'Argentina' ELSE 'Chile' END
        );
    END LOOP;

    -- Insertar catálogo de accesorios de PC
    INSERT INTO accesorios (nombre_producto, categoria, marca, precio, stock) VALUES
    ('Teclado Mecánico RGB Switch Red', 'Teclados', 'Logitech', 89.99, 150),
    ('Teclado 60% Inalámbrico Bluetooth', 'Teclados', 'Redragon', 49.99, 200),
    ('Monitor Gamer 27" 165Hz IPS', 'Pantallas', 'ASUS', 299.99, 80),
    ('Monitor UltraWide 34" Curved', 'Pantallas', 'LG', 450.00, 45),
    ('Audífonos Gamer 7.1 Surround', 'Audífonos', 'HyperX', 79.99, 180),
    ('Audífonos Inalámbricos Noise Cancelling', 'Audífonos', 'Razer', 99.99, 120),
    ('Control Inalámbrico Pro Controller', 'Controles', 'Nintendo', 69.99, 210),
    ('Control DualSense PS5 PC Compatible', 'Controles', 'Sony', 74.99, 250),
    ('Mouse Gamer Ergonómico 16000DPI', 'Mouse', 'Logitech', 59.99, 300),
    ('Mousepad XL Antideslizante', 'Accesorios', 'Corsair', 24.99, 500);

    -- Generar las 1000 órdenes de compra
    FOR i IN 1..1000 LOOP
        v_cliente_id := (1 + floor(random() * 40))::INT;

        INSERT INTO ordenes (cliente_id, total, estado_orden)
        VALUES (v_cliente_id, 0.00,
            CASE WHEN random() > 0.1 THEN 'Completada' ELSE 'Pendiente' END
        ) RETURNING orden_id INTO v_orden_id;

        v_total := 0;
        num_items := (1 + floor(random() * 3))::INT;

        FOR j IN 1..num_items LOOP
            v_accesorio_id := (1 + floor(random() * 10))::INT;
            v_cantidad := (1 + floor(random() * 2))::INT;

            SELECT precio INTO v_precio FROM accesorios WHERE accesorio_id = v_accesorio_id;

            INSERT INTO detalle_orden (orden_id, accesorio_id, cantidad, precio_unitario)
            VALUES (v_orden_id, v_accesorio_id, v_cantidad, v_precio);

            v_total := v_total + (v_precio * v_cantidad);
        END LOOP;

        UPDATE ordenes SET total = v_total WHERE orden_id = v_orden_id;

        INSERT INTO pagos (orden_id, metodo_pago, estado_pago, referencia_pago)
        VALUES (
            v_orden_id,
            CASE (i % 3) WHEN 0 THEN 'Tarjeta de Crédito' WHEN 1 THEN 'PSE' ELSE 'PayPal' END,
            CASE WHEN random() > 0.05 THEN 'Aprobado' ELSE 'Rechazado' END,
            'ACC-REF-' || 500000 + i
        );
    END LOOP;
END $$;
