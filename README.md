# Electiva Profesional III · godofarch.com

Infraestructura desplegada en **AWS EC2** con **Caddy** (HTTPS automático) y
tres bases de datos en **Amazon RDS**.

```
                        ┌────────────────────────── EC2 ──────────────────────────┐
  Internet ──:80/:443──▶│ Caddy (HTTPS automático Let's Encrypt)                 │
                        │   godofarch.com ──────────▶ /html (sitio estático)     │
                        │   /api/videojuegos* ──────▶ api-videojuegos :3001      │
                        │   /api/accesorios* ───────▶ api-accesorios  :3002      │
                        │   videojuegos.godofarch.com ▶ api-videojuegos :3001    │
                        │   accesorios.godofarch.com ▶ api-accesorios  :3002     │
                        │   pgadmin.godofarch.com ───▶ pgadmin :80               │
                        │   arcane.godofarch.com ────▶ arcane :3552              │
                        └───────────────┬────────────────────────────────────────┘
                                        │ SSL (RDS_*_SSL=true)
              ┌─────────────────────────┼─────────────────────────┐
              ▼                         ▼                         ▼
        RDS videojuegos           RDS accesorios             RDS gestión
```

> No hay bases de datos locales: PostgreSQL y SQL Server fueron eliminados del
> `docker-compose.yml`, por lo que **no se crea ninguna base dentro del EC2**.

---

## 1. Estructura

| Ruta | Descripción |
| --- | --- |
| `docker-compose.yml` | Servicios: `caddy`, `api-videojuegos`, `api-accesorios`, `pgadmin`, `arcane` |
| `Caddyfile` | Proxy inverso + HTTPS automático para `godofarch.com` y subdominios |
| `.env.example` | Plantilla de variables (RDS, pgAdmin, Arcane, Caddy) |
| `api-videojuegos/` | API Node.js + Express + pg (puerto 3001) |
| `api-accesorios/` | API Node.js + Express + pg (puerto 3002) |
| `html/` | Sitio estático de `godofarch.com` + vistas de prueba `/videojuegos/` y `/accesorios/` |
| `init-db-*/` | Esquemas SQL de referencia de las bases en RDS (no se ejecutan en EC2) |
| `.github/workflows/deploy.yml` | Despliegue automático a EC2 con GitHub Actions |

---

## 2. Requisitos previos

1. **Registros DNS** (Route 53 o tu registrador) apuntando a la IP pública del EC2:

   | Registro | Tipo | Valor |
   | --- | --- | --- |
   | `godofarch.com` | A | IP del EC2 |
   | `videojuegos` | A | IP del EC2 |
   | `accesorios` | A | IP del EC2 |
   | `pgadmin` | A | IP del EC2 |
   | `arcane` | A | IP del EC2 |

2. **Security Group de EC2** con entrada de tráfico en los puertos **80**,
   **443** y **443/udp** (HTTP/3) desde `0.0.0.0/0`.

3. **Security Group de RDS** con entrada desde el Security Group del EC2 en el
   puerto de cada instancia (5432 por defecto).

4. Docker y Docker Compose instalados en el EC2.

---

## 3. Variables de entorno (`.env`)

```bash
cp .env.example .env
# edita .env con los datos reales de tus instancias de RDS
```

Las tres bases consumidas por la infraestructura:

| Base | Variables |
| --- | --- |
| Videojuegos | `RDS_VIDEOJUEGOS_HOST`, `RDS_VIDEOJUEGOS_PORT`, `RDS_VIDEOJUEGOS_DB`, `RDS_VIDEOJUEGOS_USER`, `RDS_VIDEOJUEGOS_PASSWORD` |
| Accesorios | `RDS_ACCESORIOS_HOST`, `RDS_ACCESORIOS_PORT`, `RDS_ACCESORIOS_DB`, `RDS_ACCESORIOS_USER`, `RDS_ACCESORIOS_PASSWORD` |
| Gestión | `RDS_GESTION_HOST`, `RDS_GESTION_PORT`, `RDS_GESTION_DB`, `RDS_GESTION_USER`, `RDS_GESTION_PASSWORD` |

`RDS_*_SSL` está en `true` por defecto (RDS firma con la CA de AWS). Ponlo en
`false` solo si tu instancia no acepta conexiones SSL.

`.env` está en `.gitignore`: **nunca se sube a git**.

---

## 4. Despliegue automático (GitHub Actions)

En cada push a `master`/`main`, el workflow `.github/workflows/deploy.yml`:

1. **Checkout** del código y verificación de que existan los archivos críticos
   (`docker-compose.yml`, `Caddyfile`, `.env.example`, Dockerfiles).
2. Valida el `docker-compose.yml` y el `Caddyfile`.
3. Compila `api-videojuegos` y `api-accesorios` y los sube a Docker Hub.
4. Copia todo el proyecto al EC2 por SCP (limpiando el directorio para evitar
   archivos huérfanos) y **genera el `.env` en el servidor** con los secrets.
5. Ejecuta `docker compose pull && docker compose up -d --remove-orphans`.

### Secrets requeridos en el repositorio

**Acceso y servidor**

| Secret | Descripción |
| --- | --- |
| `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` | Login en Docker Hub |
| `SERVER_HOST` | IP o dominio del EC2 |
| `SERVER_USER` | Usuario SSH (p. ej. `ubuntu` o `ec2-user`) |
| `SERVER_SSH_KEY` | Clave privada SSH en formato PEM |
| `SERVER_PORT` | Puerto SSH (opcional, por defecto `22`) |

**Amazon RDS** (uno por cada variable `RDS_*` del punto 3)

`RDS_VIDEOJUEGOS_HOST`, `RDS_VIDEOJUEGOS_PORT`, `RDS_VIDEOJUEGOS_DB`,
`RDS_VIDEOJUEGOS_USER`, `RDS_VIDEOJUEGOS_PASSWORD`,
`RDS_ACCESORIOS_HOST`, `RDS_ACCESORIOS_PORT`, `RDS_ACCESORIOS_DB`,
`RDS_ACCESORIOS_USER`, `RDS_ACCESORIOS_PASSWORD`,
`RDS_GESTION_HOST`, `RDS_GESTION_PORT`, `RDS_GESTION_DB`,
`RDS_GESTION_USER`, `RDS_GESTION_PASSWORD`

**Servicios**

| Secret | Descripción |
| --- | --- |
| `PGADMIN_EMAIL` / `PGADMIN_PASSWORD` | Acceso a pgAdmin |
| `ARCANE_ENCRYPTION_KEY` | Clave de cifrado de Arcane |
| `CADDY_ACME_EMAIL` | Correo de la cuenta ACME (opcional) |

### Despliegue manual (fallback)

```bash
# En tu máquina
rsync -av --exclude .git --exclude .env ./ usuario@EC2:~/electiva-profesional-iii/
ssh usuario@EC2
cd ~/electiva-profesional-iii
cp .env.example .env && nano .env   # completar credenciales RDS
docker compose pull
docker compose up -d --remove-orphans
docker compose logs -f caddy
```

---

## 5. Desarrollo local

```bash
cp .env.example .env      # completa al menos RDS_* (o déjalos vacíos)
docker compose up -d
```

- Panel: <http://localhost>
- API videojuegos: <http://localhost/api/videojuegos> · <http://videojuegos.localhost>
- API accesorios: <http://localhost/api/accesorios> · <http://accesorios.localhost>
- pgAdmin: <http://pgadmin.localhost> (o <http://localhost:5050>)
- Arcane: <http://arcane.localhost>

Si RDS no está configurado, las APIs responden `503` con el detalle de las
variables que faltan (el contenedor sigue vivo y el sitio funciona).

---

## 6. Endpoints de las APIs

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/salud` · `/api/<recurso>/salud` | Estado del servicio y de la conexión a RDS |
| GET | `/api/videojuegos?q=&limite=50` | Catálogo con búsqueda |
| GET | `/api/videojuegos/resumen` | Totales, stock e inventario |
| GET | `/api/videojuegos/:id` | Un videojuego |
| POST | `/api/videojuegos` | Crea un videojuego (`titulo`, `plataforma`, `genero`, `precio`, `stock`) |
| GET | `/api/accesorios?q=&limite=50` | Catálogo con búsqueda |
| GET | `/api/accesorios/resumen` | Totales, stock e inventario |
| GET | `/api/accesorios/:id` | Un accesorio |
| POST | `/api/accesorios` | Crea un accesorio (`nombre_producto`, `categoria`, `marca`, `precio`, `stock`) |

Las vistas de prueba consumen estas rutas en el mismo dominio
(`/videojuegos/` y `/accesorios/`), por lo que no hay problemas de CORS.

---

## 7. Limpieza una vez migrado a RDS

Los contenedores antiguos se eliminan solos con `--remove-orphans`. Los volúmenes
anteriores (que ya no se usan) pueden borrarse con:

```bash
docker volume ls --filter name=electivaprofesionaliii
docker volume rm \
  electivaprofesionaliii_pgdata_videojuegos \
  electivaprofesionaliii_pgdata_accesorios \
  electivaprofesionaliii_mssql_data
# conserva electivaprofesionaliii_pgadmin_data (sigue en uso)
```

> En el EC2, si el directorio se llama distinto, el prefijo del volumen cambia
> según el nombre del proyecto (`docker compose ls`).

---

## 8. Notas sobre las bases en RDS

- `init-db-videojuegos/01-esquema-videojuegos.sql` y
  `init-db-accesorios/02-esquema-accesorios.sql` quedan como **referencia del
  esquema** (tablas `videojuegos`, `accesorios`, `clientes`, `ordenes`, …).
- `backups/respaldo_videojuegos.backup` es un respaldo de `pg_restore`
  utilizable para restaurar la base de videojuegos en RDS.
