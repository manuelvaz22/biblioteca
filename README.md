# 📚 Mi Biblioteca

Una app web instalable (PWA) para llevar tu biblioteca personal en el iPhone.

- Dos secciones, cada una con su propio tema (se cambia arriba a la derecha):
  - 📜 **Libros**, con el tema de biblioteca antigua: verde, dorado y pergamino.
  - ⛩️ **Manga**, con el tema japonés tradicional: papel washi, rojo, tinta y sellos hanko.
- El manga se organiza por **series con tomos**. Al escanear un tomo, la app detecta la serie y el número (p. ej., «One Piece, Vol. 3»). Dentro de la serie tocas cada tomo para marcarlo como leído, o añades varios de golpe («del 1 al 20, ya leídos»).
- Escanea el código ISBN con la cámara y trae el título, el autor y la portada (Open Library / Google Books).
- Estado de cada libro o serie: pendiente, leyendo/en curso, leído/completada o abandonado.
- Cronómetro por sesión de lectura: suma las horas reales que tardas en leer cada libro.
- Valoración con estrellas y reseña.
- 📖 **Página donde te quedas:** al parar el cronómetro de un libro, la app te pregunta la página. Así ves el progreso, tu velocidad (págs/hora) y cuánto te falta.
- 🎁 **Lista de deseos:** libros o tomos que quieres. Al escanear en una tienda algo que ya tienes o que está en tu lista, la app te avisa.
- 💬 **Citas favoritas** en cada libro o serie, con su página.
- Toda la app usa la letra del sistema de Apple (San Francisco); en el PC se ve con Inter.
- 🔥 Racha de días seguidos leyendo y **recordatorio diario** dentro de la app: a partir de la hora que elijas en Ajustes, si aún no has leído ese día, aparece un aviso con un botón para empezar a leer tu libro actual.
- Animaciones suaves (respetan la opción «Reducir movimiento» del iPhone).
- Estadísticas por sección (libros terminados o tomos leídos por mes, con un reto anual propio) y un total conjunto.
- Copia de seguridad: exporta e importa un archivo `.json`.
- Funciona sin conexión. Los datos se guardan solo en tu iPhone.

## Archivos

| Archivo | Qué hace |
|---|---|
| `index.html` | Estructura de las pantallas |
| `styles.css` | Diseño (modo claro y oscuro automático) |
| `app.js` | Toda la lógica: libros, escáner, cronómetro, estadísticas, copias |
| `sw.js` | Service worker: hace que la app abra sin internet |
| `manifest.json` + `icons/` | Nombre e icono al instalarla |
| `servidor.ps1` | Servidor para probar en el PC |

## Probar en el PC

```powershell
powershell -ExecutionPolicy Bypass -File servidor.ps1
```

Abre <http://localhost:8080>. En el PC la cámara funciona si tienes webcam; también puedes escribir un ISBN a mano.

## Publicarla gratis con GitHub Pages (para usarla en el iPhone)

El iPhone solo deja usar la cámara en páginas con **HTTPS**, así que hay que publicarla. GitHub Pages es gratis:

1. Crea una cuenta en <https://github.com> si no tienes.
2. Crea un repositorio nuevo, por ejemplo `biblioteca`, **público** (Pages gratis requiere público; tus libros NO se suben, solo el código).
3. En esta carpeta, ejecuta (cambia `TU_USUARIO`):

   ```powershell
   git init
   git add .
   git commit -m "Primera versión de Mi Biblioteca"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/biblioteca.git
   git push -u origin main
   ```

4. En GitHub: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
5. En un par de minutos estará en `https://TU_USUARIO.github.io/biblioteca/`.

## Instalarla en el iPhone

1. Abre la dirección en **Safari**.
2. Pulsa **Compartir** → **Añadir a pantalla de inicio**.
3. Ábrela desde el icono. La primera vez que escanees, acepta el permiso de cámara.

## Hacer cambios

Puedes actualizar la app todas las veces que quieras **sin perder tus libros**: el código vive en GitHub y tus datos solo en el iPhone.

1. Edita los archivos y pruébalos en el PC.
2. **Sube el número de versión en los dos sitios** (deben coincidir):
   - `sw.js` → `const VERSION = 'v6';`
   - `app.js` → `const APP_VERSION = 'v6';`
3. Súbelos:

   ```powershell
   git add .
   git commit -m "Describe el cambio"
   git push
   ```

4. Al abrir la app en el iPhone aparecerá **«✨ Hay una versión nueva — Actualizar»**. Púlsalo y listo.

Al arrancar una versión nueva, la app guarda sola una copia de tus datos. Las encontrarás en **Ajustes → Copias automáticas** (se conservan las 3 últimas). Desde ahí puedes volver a cualquiera con **Restaurar**.

Si algún cambio modifica cómo se guardan los datos, hay que adaptarlo en la función `migrate()` de `app.js`, que convierte los datos antiguos al formato nuevo.

## ⚠️ Sobre tus datos

- Tus datos van ligados a la **dirección web exacta** (`https://TU_USUARIO.github.io/biblioteca/`). No renombres el repositorio ni tu usuario de GitHub. Si lo haces, exporta antes una copia e impórtala en la dirección nueva.
- No cambies nunca `STORAGE_KEY` en `app.js`.
- Si **borras la app de la pantalla de inicio, se borran también sus datos**.
- Usa la app siempre desde el icono: en iPhone, Safari y la app instalada guardan los datos por separado.
- Las copias automáticas están dentro del propio iPhone. Para estar a salvo si pierdes el móvil, **exporta** una copia de vez en cuando desde **Ajustes**.
