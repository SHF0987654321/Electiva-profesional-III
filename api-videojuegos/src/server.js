"use strict";

/**
 * API de VIDEOJUEGOS — godofarch.com
 *
 * Servicio ligero (Node.js + Express + pg) que expone el catálogo almacenado
 * en la instancia de Amazon RDS "videojuegos".
 *
 * Variables de entorno requeridas (ver .env.example):
 *   RDS_VIDEOJUEGOS_HOST, RDS_VIDEOJUEGOS_PORT, RDS_VIDEOJUEGOS_DB,
 *   RDS_VIDEOJUEGOS_USER, RDS_VIDEOJUEGOS_PASSWORD
 *
 * Endpoints:
 *   GET  /                  → vista HTML con el catálogo (prueba visual)
 *   GET  /api               → información del servicio
 *   GET  /api/salud         → health check (incluye estado de la BD)
 *   GET  /api/videojuegos   → listado (?q=texto&limite=50)
 *   GET  /api/videojuegos/resumen → totales e inventario
 *   GET  /api/videojuegos/:id     → un videojuego
 *   POST /api/videojuegos   → crea un videojuego
 */

const express = require("express");
const { Pool, types } = require("pg");

// Los campos NUMERIC (precios, totales) llegan como string; se devuelven como
// número en JSON para que las respuestas sean más cómodas de consumir.
types.setTypeParser(1700, (valor) => (valor === null ? null : Number(valor)));

const NOMBRE_SERVICIO = "api-videojuegos";
const PUERTO = Number(process.env.PORT || 3001);
const PREFIJO = "RDS_VIDEOJUEGOS";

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
            --suave:#8b98a9; --acento:#4f8cff; --ok:#3ddc84; --mal:#ff6b6b; }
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
    .estado { display:inline-flex; align-items:center; gap:.5rem; font-size:.8rem; padding:.3rem .8rem;
              border:1px solid var(--borde); border-radius:999px; background:var(--card); }
    .punto { width:8px; height:8px; border-radius:50%; background:var(--ok); }
    .punto.mal { background:var(--mal); }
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
    "SELECT * FROM videojuegos ORDER BY videojuego_id LIMIT 100"
  );
  const total = await consulta("SELECT COUNT(*)::int AS total FROM videojuegos");

  const filas = rows
    .map(
      (v) => `<tr>
        <td>${escapar(v.videojuego_id)}</td>
        <td>${escapar(v.titulo)}</td>
        <td>${escapar(v.plataforma)}</td>
        <td>${escapar(v.genero)}</td>
        <td class="num">${dinero(v.precio)}</td>
        <td class="num">${escapar(v.stock)}</td>
      </tr>`
    )
    .join("");

  const cuerpo = `
    <div class="resumen">
      <div class="dato"><small>Videojuegos</small><b>${total.rows[0].total}</b></div>
      <div class="dato"><small>Mostrando</small><b>${rows.length}</b></div>
      <div class="dato"><small>Conexión RDS</small><b style="color:var(--ok)">Activa</b></div>
    </div>
    <div class="tabla-env">
      ${
        rows.length
          ? `<table>
              <thead><tr>
                <th>ID</th><th>Título</th><th>Plataforma</th><th>Género</th>
                <th style="text-align:right">Precio</th><th style="text-align:right">Stock</th>
              </tr></thead>
              <tbody>${filas}</tbody>
            </table>`
          : `<div class="vacio">No hay videojuegos en la base de datos.</div>`
      }
    </div>`;

  res.type("html").send(pagina("Catálogo de videojuegos", cuerpo));
}));

app.get("/api", (req, res) => {
  res.json({
    ok: true,
    servicio: NOMBRE_SERVICIO,
    base: "Amazon RDS · videojuegos",
    endpoints: [
      "GET /api/salud",
      "GET /api/videojuegos?q=&limite=50",
      "GET /api/videojuegos/resumen",
      "GET /api/videojuegos/:id",
      "POST /api/videojuegos",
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
app.get("/api/videojuegos/salud", salud);

app.get("/api/videojuegos/resumen", rutas(async (req, res) => {
  const [totales, porPlataforma] = await Promise.all([
    consulta(
      `SELECT COUNT(*)::int AS total,
              COALESCE(SUM(stock), 0)::int AS stock_total,
              COALESCE(ROUND(AVG(precio)::numeric, 2), 0) AS precio_promedio,
              COALESCE(SUM(precio * stock), 0)::numeric(12, 2) AS valor_inventario
         FROM videojuegos`
    ),
    consulta(
      `SELECT plataforma, COUNT(*)::int AS total, COALESCE(SUM(stock), 0)::int AS stock
         FROM videojuegos GROUP BY plataforma ORDER BY total DESC`
    ),
  ]);
  res.json({ ok: true, datos: totales.rows[0], por_plataforma: porPlataforma.rows });
}));

app.get("/api/videojuegos", rutas(async (req, res) => {
  const busqueda = String(req.query.q || "").trim();
  const limite = Math.min(Math.max(Number(req.query.limite) || 50, 1), 200);

  const parametros = [];
  let where = "";
  if (busqueda) {
    parametros.push(`%${busqueda}%`);
    where = "WHERE titulo ILIKE $1 OR plataforma ILIKE $1 OR genero ILIKE $1";
  }
  parametros.push(limite);

  const { rows } = await consulta(
    `SELECT * FROM videojuegos ${where} ORDER BY videojuego_id LIMIT $${parametros.length}`,
    parametros
  );
  res.json({ ok: true, total: rows.length, busqueda, datos: rows });
}));

app.get("/api/videojuegos/:id", rutas(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ ok: false, error: "El id debe ser numérico." });
  }
  const { rows } = await consulta("SELECT * FROM videojuegos WHERE videojuego_id = $1", [id]);
  if (!rows.length) {
    return res.status(404).json({ ok: false, error: `No existe el videojuego ${id}.` });
  }
  res.json({ ok: true, datos: rows[0] });
}));

app.post("/api/videojuegos", rutas(async (req, res) => {
  const { titulo, plataforma, genero, precio, stock } = req.body || {};
  if (!titulo || !plataforma || !genero) {
    return res
      .status(400)
      .json({ ok: false, error: "Campos obligatorios: titulo, plataforma y genero." });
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
    `INSERT INTO videojuegos (titulo, plataforma, genero, precio, stock)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [titulo, plataforma, genero, precioNum, stockNum]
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
