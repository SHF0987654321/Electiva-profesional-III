"use strict";

/**
 * API de ACCESORIOS — godofarch.com
 *
 * Servicio ligero (Node.js + Express + pg) que expone el catálogo almacenado
 * en la instancia de Amazon RDS "accesorios".
 *
 * Variables de entorno requeridas (ver .env.example):
 *   RDS_ACCESORIOS_HOST, RDS_ACCESORIOS_PORT, RDS_ACCESORIOS_DB,
 *   RDS_ACCESORIOS_USER, RDS_ACCESORIOS_PASSWORD
 *
 * Endpoints:
 *   GET  /                       → vista HTML con el catálogo (prueba visual)
 *   GET  /api                    → información del servicio
 *   GET  /api/salud              → health check (incluye estado de la BD)
 *   GET  /api/accesorios         → listado (?q=texto&limite=50)
 *   GET  /api/accesorios/resumen → totales e inventario
 *   GET  /api/accesorios/:id     → un accesorio
 *   POST /api/accesorios         → crea un accesorio
 */

const express = require("express");
const { Pool, types } = require("pg");

// Los campos NUMERIC (precios, totales) llegan como string; se devuelven como
// número en JSON para que las respuestas sean más cómodas de consumir.
types.setTypeParser(1700, (valor) => (valor === null ? null : Number(valor)));

const NOMBRE_SERVICIO = "api-accesorios";
const PUERTO = Number(process.env.PORT || 3002);
const PREFIJO = "RDS_ACCESORIOS";

// ---------------------------------------------------------------------------
// Configuración de la conexión a Amazon RDS
// ---------------------------------------------------------------------------
const configuracion = {
  host: process.env[`${PREFIJO}_HOST`] || "",
  port: Number(process.env[`${PREFIJO}_PORT`] || 5432),
  database: process.env[`${PREFIJO}_DB`] || "",
  user: process.env[`${PREFIJO}_USER`] || "",
  password: process.env[`${PREFIJO}_PASSWORD`] || "",
  // RDS firma sus certificados con la CA de AWS; se acepta sin verificar la
  // cadena (rejectUnauthorized: false) salvo que RDS_*_SSL=false.
  ssl: process.env[`${PREFIJO}_SSL`] === "false" ? false : { rejectUnauthorized: false },
  max: 5,
  connectionTimeoutMillis: 8000,
  idleTimeoutMillis: 30000,
};

// Clave del objeto de configuración que corresponde a cada variable de entorno
const CLAVES = { HOST: "host", DB: "database", USER: "user" };
const faltantes = ["HOST", "DB", "USER"].filter((clave) => !configuracion[CLAVES[clave]]);
const pool = faltantes.length ? null : new Pool(configuracion);

if (pool) {
  pool.on("error", (err) => console.error(`[${NOMBRE_SERVICIO}] error del pool:`, err.message));
} else {
  console.warn(
    `[${NOMBRE_SERVICIO}] ⚠ Sin conexión a RDS. Faltan variables: ` +
      faltantes.map((clave) => `${PREFIJO}_${clave}`).join(", ")
  );
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const escapar = (valor) =>
  String(valor ?? "").replace(/[&<>"']/g, (car) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[car])
  );

const dinero = (valor) =>
  Number(valor).toLocaleString("es-MX", { style: "currency", currency: "USD" });

/** Solo se responde en HTML si el cliente lo pidió explícitamente (navegador). */
const pideHtml = (req) => String(req.headers.accept || "").includes("text/html");

/** Ejecuta una consulta; devuelve 503 si la BD no está configurada. */
async function consulta(sql, parametros = []) {
  if (!pool) {
    const error = new Error(
      `Base de datos no configurada: faltan ${faltantes
        .map((clave) => `${PREFIJO}_${clave}`)
        .join(", ")} en el entorno.`
    );
    error.estado = 503;
    throw error;
  }
  return pool.query(sql, parametros);
}

/** Express 4 no captura errores de funciones async. */
const rutas = (manejador) => (req, res, siguiente) =>
  Promise.resolve(manejador(req, res, siguiente)).catch(siguiente);

// ---------------------------------------------------------------------------
// Vista HTML (prueba visual del catálogo)
// ---------------------------------------------------------------------------
function pagina(titulo, cuerpo) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapar(titulo)} · godofarch</title>
  <style>
    :root { --bg:#0a0e14; --card:#131923; --borde:#1e2632; --texto:#e6edf3;
            --suave:#8b98a9; --acento:#7c5cff; --ok:#3ddc84; --mal:#ff6b6b; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { background:var(--bg); color:var(--texto); font-family:"Segoe UI",system-ui,sans-serif;
           min-height:100vh; padding:2.5rem 1.25rem; }
    .contenedor { max-width:1000px; margin:0 auto; }
    header { display:flex; flex-wrap:wrap; align-items:center; gap:.75rem; justify-content:space-between;
             margin-bottom:1.5rem; }
    h1 { font-size:1.6rem; }
    h1 span { color:var(--acento); }
    nav a { color:var(--acento); text-decoration:none; font-size:.9rem; }
    nav a:hover { text-decoration:underline; }
    .resumen { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:.9rem;
               margin-bottom:1.5rem; }
    .dato { background:var(--card); border:1px solid var(--borde); border-radius:14px; padding:1rem 1.1rem; }
    .dato b { display:block; font-size:1.35rem; }
    .dato small { color:var(--suave); font-size:.75rem; text-transform:uppercase; letter-spacing:.08em; }
    .tabla-env { background:var(--card); border:1px solid var(--borde); border-radius:14px;
                 overflow-x:auto; }
    table { width:100%; border-collapse:collapse; font-size:.9rem; }
    th, td { text-align:left; padding:.7rem 1rem; border-bottom:1px solid var(--borde); }
    th { color:var(--suave); font-size:.72rem; text-transform:uppercase; letter-spacing:.08em; }
    tr:last-child td { border-bottom:none; }
    td.num { text-align:right; font-variant-numeric:tabular-nums; }
    .vacio { padding:2rem; text-align:center; color:var(--suave); }
    footer { margin-top:2rem; color:var(--suave); font-size:.8rem; text-align:center; }
    footer a { color:var(--acento); text-decoration:none; }
  </style>
</head>
<body>
  <div class="contenedor">
    <header>
      <h1>${escapar(titulo)} <span>· godofarch</span></h1>
      <nav>
        <a href="/">← Panel de control</a>
      </nav>
    </header>
    ${cuerpo}
    <footer>${NOMBRE_SERVICIO} · API REST en <a href="/api">/api</a></footer>
  </div>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Aplicación
// ---------------------------------------------------------------------------
const app = express();
app.disable("x-powered-by");
app.use(express.json());

// CORS abierto para poder probar la API desde cualquier lugar
app.use((req, res, siguiente) => {
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  siguiente();
});

app.get("/", rutas(async (req, res) => {
  const { rows } = await consulta(
    "SELECT * FROM accesorios ORDER BY accesorio_id LIMIT 100"
  );
  const total = await consulta("SELECT COUNT(*)::int AS total FROM accesorios");

  const filas = rows
    .map(
      (a) => `<tr>
        <td>${escapar(a.accesorio_id)}</td>
        <td>${escapar(a.nombre_producto)}</td>
        <td>${escapar(a.categoria)}</td>
        <td>${escapar(a.marca)}</td>
        <td class="num">${dinero(a.precio)}</td>
        <td class="num">${escapar(a.stock)}</td>
      </tr>`
    )
    .join("");

  const cuerpo = `
    <div class="resumen">
      <div class="dato"><small>Accesorios</small><b>${total.rows[0].total}</b></div>
      <div class="dato"><small>Mostrando</small><b>${rows.length}</b></div>
      <div class="dato"><small>Conexión RDS</small><b style="color:var(--ok)">Activa</b></div>
    </div>
    <div class="tabla-env">
      ${
        rows.length
          ? `<table>
              <thead><tr>
                <th>ID</th><th>Producto</th><th>Categoría</th><th>Marca</th>
                <th style="text-align:right">Precio</th><th style="text-align:right">Stock</th>
              </tr></thead>
              <tbody>${filas}</tbody>
            </table>`
          : `<div class="vacio">No hay accesorios en la base de datos.</div>`
      }
    </div>`;

  res.type("html").send(pagina("Catálogo de accesorios", cuerpo));
}));

app.get("/api", (req, res) => {
  res.json({
    ok: true,
    servicio: NOMBRE_SERVICIO,
    base: "Amazon RDS · accesorios",
    endpoints: [
      "GET /api/salud",
      "GET /api/accesorios?q=&limite=50",
      "GET /api/accesorios/resumen",
      "GET /api/accesorios/:id",
      "POST /api/accesorios",
    ],
  });
});

const salud = rutas(async (req, res) => {
  const respuesta = {
    ok: true,
    servicio: NOMBRE_SERVICIO,
    base_de_datos: "desconectada",
    latencia_ms: null,
  };
  try {
    const inicio = Date.now();
    await consulta("SELECT 1");
    respuesta.base_de_datos = "conectada";
    respuesta.latencia_ms = Date.now() - inicio;
  } catch (error) {
    respuesta.ok = false;
    respuesta.base_de_datos = "error";
    respuesta.detalle = error.message;
    return res.status(503).json(respuesta);
  }
  res.json(respuesta);
});

// Se publica en /api/salud y también bajo el prefijo del recurso,
// para que sea accesible desde el dominio principal (godofarch.com).
app.get("/api/salud", salud);
app.get("/api/accesorios/salud", salud);

app.get("/api/accesorios/resumen", rutas(async (req, res) => {
  const [totales, porCategoria] = await Promise.all([
    consulta(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM(stock), 0)::int AS stock_total,
              COALESCE(ROUND(AVG(precio)::numeric, 2), 0) AS precio_promedio,
              COALESCE(SUM(precio * stock), 0)::numeric(12, 2) AS valor_inventario
         FROM accesorios`
    ),
    consulta(
      `SELECT categoria, COUNT(*)::int AS total, COALESCE(SUM(stock), 0)::int AS stock
         FROM accesorios GROUP BY categoria ORDER BY total DESC`
    ),
  ]);
  res.json({ ok: true, datos: totales.rows[0], por_categoria: porCategoria.rows });
}));

app.get("/api/accesorios", rutas(async (req, res) => {
  const busqueda = String(req.query.q || "").trim();
  const limite = Math.min(Math.max(Number(req.query.limite) || 50, 1), 200);

  const parametros = [];
  let where = "";
  if (busqueda) {
    parametros.push(`%${busqueda}%`);
    where =
      "WHERE nombre_producto ILIKE $1 OR categoria ILIKE $1 OR marca ILIKE $1";
  }
  parametros.push(limite);

  const { rows } = await consulta(
    `SELECT * FROM accesorios ${where} ORDER BY accesorio_id LIMIT $${parametros.length}`,
    parametros
  );
  res.json({ ok: true, total: rows.length, busqueda, datos: rows });
}));

app.get("/api/accesorios/:id", rutas(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ ok: false, error: "El id debe ser numérico." });
  }
  const { rows } = await consulta("SELECT * FROM accesorios WHERE accesorio_id = $1", [id]);
  if (!rows.length) {
    return res.status(404).json({ ok: false, error: `No existe el accesorio ${id}.` });
  }
  res.json({ ok: true, datos: rows[0] });
}));

app.post("/api/accesorios", rutas(async (req, res) => {
  const { nombre_producto, categoria, marca, precio, stock } = req.body || {};
  if (!nombre_producto || !categoria || !marca) {
    return res
      .status(400)
      .json({ ok: false, error: "Campos obligatorios: nombre_producto, categoria y marca." });
  }
  const precioNum = Number(precio);
  const stockNum = stock === undefined ? 0 : Number(stock);
  if (!Number.isFinite(precioNum) || precioNum < 0) {
    return res.status(400).json({ ok: false, error: "precio debe ser un número >= 0." });
  }
  if (!Number.isInteger(stockNum) || stockNum < 0) {
    return res.status(400).json({ ok: false, error: "stock debe ser un entero >= 0." });
  }

  const { rows } = await consulta(
    `INSERT INTO accesorios (nombre_producto, categoria, marca, precio, stock)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [nombre_producto, categoria, marca, precioNum, stockNum]
  );
  res.status(201).json({ ok: true, datos: rows[0] });
}));

// 404 para el resto de rutas
app.use((req, res) => {
  res.status(404).json({ ok: false, error: `Ruta no encontrada: ${req.method} ${req.path}` });
});

// Manejador de errores (JSON si se pide API, HTML si es una vista)
app.use((error, req, res, siguiente) => {
  const estado = error.estado || 500;
  if (estado >= 500) console.error(`[${NOMBRE_SERVICIO}]`, error.message);
  if (pideHtml(req)) {
    return res
      .status(estado)
      .type("html")
      .send(pagina("Error", `<div class="tabla-env"><div class="vacio">${escapar(error.message)}</div></div>`));
  }
  res.status(estado).json({ ok: false, error: error.message });
});

app.listen(PUERTO, () => {
  console.log(`[${NOMBRE_SERVICIO}] escuchando en http://0.0.0.0:${PUERTO}`);
});
