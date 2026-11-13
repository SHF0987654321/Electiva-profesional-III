FROM mcr.microsoft.com/mssql/server:2022-latest

# Cambiamos a root para preparar directorios y permisos si es necesario
USER root

# Creamos una carpeta para scripts personalizados o parches de entorno
RUN mkdir -p /opt/mssql/scripts
WORKDIR /opt/mssql/scripts

# Volvemos al usuario no-root por seguridad requerido por la imagen oficial
USER mssql
