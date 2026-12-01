# AgendaWeb

Agenda personal en línea para **registrar, buscar y organizar tus eventos** (reuniones, clases, citas, entrenamientos…). Cada persona crea su propia cuenta y **solo ve y modifica sus propios eventos**.

🔗 **App en línea:** https://david.domcloud.dev/login.php

## ¿Qué hace y para quién?

Está pensada para estudiantes, profesionales o cualquier persona que quiera una agenda sencilla, rápida y sin distracciones, accesible desde el navegador.

**Funciones principales**

- **Cuentas de usuario:** registro, inicio y cierre de sesión. Las contraseñas se guardan cifradas (nunca en texto plano).
- **Gestión de eventos (CRUD):** crear, ver, editar y eliminar eventos con título, fecha, hora (opcional), categoría y descripción (opcional).
- **Categorías:** Trabajo, Personal, Estudio y Ocio / Deporte.
- **Mis eventos:** listado ordenado por fecha y hora, resumen con el total de eventos por categoría, búsqueda por texto (título o descripción) y filtro por categoría.
- **Explorar:** búsqueda en vivo, sin recargar la página, que consulta una API en JSON con JavaScript (`fetch`).
- **Validación en el servidor** con mensajes de error junto a cada campo y avisos de confirmación (guardado, actualizado, eliminado).
- **Diseño responsivo** con estilo neo-brutalista.

## Tecnologías

| Capa | Tecnología |
|---|---|
| Backend | PHP 7.4+ (extensiones `mysqli` y `mbstring`), sesiones nativas |
| Base de datos | MySQL / MariaDB (`utf8mb4`) |
| Frontend | HTML5, CSS3, JavaScript sin librerías (`fetch`, `async/await`) |
| Tipografías | Plus Jakarta Sans e Inter (Google Fonts) |
| Hosting | **DomCloud** |

## Estructura del proyecto

```
/
├── index.php               # Mis eventos: listado, búsqueda y resumen por categoría
├── explorar.php            # Búsqueda en vivo (usa js/explorar.js + api.php)
├── registrar.php           # Formulario para crear un evento
├── editar.php              # Formulario para editar un evento (?id=)
├── borrar.php              # Elimina un evento (solo por POST)
├── login.php               # Inicio de sesión
├── registro.php            # Crear cuenta
├── logout.php              # Cerrar sesión
├── api.php                 # API JSON de solo lectura (GET)
├── conexion.php            # Credenciales de MySQL  ← NO se versiona (.gitignore)
├── conexion.ejemplo.php    # Plantilla de conexion.php
├── db.sql                  # Esquema de la base de datos desde cero
├── migracion_p8.sql        # Migración para bases de datos ya existentes
├── prueba.html             # Archivo de prueba para comprobar que el servidor responde
├── LEEME_DOMCLOUD.txt      # Notas de despliegue en DomCloud
├── partes/
│   └── sesion.php          # Protege las páginas: sin sesión → login.php
├── css/
│   └── estilos.css
└── js/
    └── explorar.js
```

## Cómo correrla

### 1. Crear la base de datos con el script SQL

Importa `db.sql` desde MySQL Workbench, phpMyAdmin o la terminal:

```bash
mysql -u root -p < db.sql
```

Esto crea la base `agenda` con las tablas `usuarios`, `categorias` (ya con las 4 categorías) y `eventos`.

> **En DomCloud (o cualquier hosting):** crea primero la base de datos y su usuario desde el panel, borra las líneas `CREATE DATABASE` y `USE agenda;` del inicio de `db.sql` e impórtalo dentro de la base que creaste.

### 2. Configurar `conexion.php` (no se versiona)

`conexion.php` contiene credenciales, así que está en `.gitignore` y no se sube a GitHub. Crea el tuyo a partir de la plantilla:

```bash
cp conexion.ejemplo.php conexion.php
```

Y edita los datos de conexión:

```php
$mysqli = new mysqli("localhost", "TU_USUARIO", "TU_CONTRASEÑA", "NOMBRE_DE_TU_BD");
```

> **En DomCloud** usa el usuario, la contraseña y el nombre de base de datos exactos que te dio el panel. Como el archivo no está en GitHub, súbelo directamente al servidor (SFTP o administrador de archivos), en la misma carpeta que `index.php`.

### 3. Abrir la URL pública

- **En producción:** abre la URL pública de tu sitio en DomCloud y entra a `/login.php`.
- **En local:** desde la carpeta del proyecto ejecuta

  ```bash
  php -S localhost:8000
  ```

  y abre <http://localhost:8000/login.php>.

La primera vez, pulsa **Crear cuenta**, regístrate e inicia sesión.

## Base de datos

```
usuarios (id, nombre, correo UNIQUE, clave_hash, creado_en)
    │ 1
    │
    │ N
eventos (id, usuario_id → usuarios, titulo, fecha, hora NULL,
         categoria_id → categorias, descripcion NULL, creado_en)
    │ N
    │
    │ 1
categorias (id, nombre UNIQUE)
```

- Al borrar un usuario se borran sus eventos (`ON DELETE CASCADE`).
- No se puede borrar una categoría que tenga eventos (`ON DELETE RESTRICT`).

**¿Ya tenías datos de antes de que existieran los usuarios?** No uses `db.sql`: ejecuta `migracion_p8.sql`, que hace un respaldo de `eventos`, crea `usuarios` y asigna los eventos antiguos a tu cuenta (cambia el `1` por tu `id` de usuario antes de correr esa parte).

## API

`GET api.php` devuelve los eventos **del usuario con sesión activa**.

| Parámetro | Descripción |
|---|---|
| `q` | Texto a buscar en título o descripción (máx. 60 caracteres) |
| `categoria` | Id de categoría para filtrar (`0` = todas) |

**Respuesta `200`**

```json
{
  "usuario": "Ana",
  "total": 1,
  "filtros": { "q": "reunión", "categoria": 1 },
  "eventos": [
    {
      "id": 7,
      "titulo": "Reunión de proyecto",
      "fecha": "2026-11-20",
      "hora": "10:30",
      "categoria": "Trabajo",
      "descripcion": "Llevar avances"
    }
  ]
}
```

| Código | Cuándo |
|---|---|
| `401` | No hay sesión iniciada |
| `405` | Se usó un método distinto de `GET` |

## Seguridad

- Contraseñas con `password_hash()` / `password_verify()` y `session_regenerate_id()` al iniciar sesión.
- Consultas preparadas en todas las operaciones con la base de datos (protección contra inyección SQL).
- Salida escapada con `htmlspecialchars()` en PHP y `textContent` en JavaScript (protección contra XSS).
- Cada consulta, edición o eliminación filtra por `usuario_id`: nadie puede ver ni tocar los eventos de otra persona.
- Las credenciales de la base de datos quedan fuera del repositorio.

## Posibles mejoras

- Token CSRF en los formularios (sobre todo en el borrado).
- Límite de intentos fallidos de inicio de sesión.
- Paginación en el listado de eventos.

## Autor

<!-- Tu nombre · 2026 -->
