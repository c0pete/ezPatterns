# Cuenta y "Mis proyectos" (Supabase)

El código ya está en el sitio (`netlify/lib/ezcloud.js`). Mientras `SUPABASE_URL` y `SUPABASE_KEY` estén vacías,
"Mis proyectos" funciona igual pero guarda solo en el navegador. Para activar el login con Google y email:

## 1. Proyecto de Supabase
1. Entrá a <https://supabase.com/dashboard> y creá un proyecto (plan Free alcanza; región: la más cercana, ej. São Paulo).
2. **SQL Editor** → pegá todo `supabase/schema.sql` → Run. Crea las tablas, las reglas por usuario (RLS) y los topes
   (64 KB por receta, sin imágenes embebidas, 2000 recetas por usuario).
3. **Authentication → URL Configuration**
   - Site URL: `https://ezpatterns.app`
   - Redirect URLs: `https://ezpatterns.app/**` (y, si querés probar en las vistas previas de Cloudflare, `https://*.ezpatterns.pages.dev/**`).

## 2. Google
1. <https://console.cloud.google.com> → APIs y servicios → Pantalla de consentimiento de OAuth: tipo Externo, nombre
   "ezPatterns", logo y el email de contacto. Dominio autorizado: `ezpatterns.app`.
2. Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web.
   - Orígenes autorizados de JavaScript: `https://ezpatterns.app`
   - URI de redireccionamiento autorizados: `https://<tu-proyecto>.supabase.co/auth/v1/callback`
     (Supabase te muestra esta URL exacta en Authentication → Sign In / Providers → Google).
3. Copiá el ID de cliente y el secreto en Supabase → Authentication → Sign In / Providers → Google → Enable.

## 3. Email (link mágico)
Viene activado. El envío de mails que trae Supabase tiene un límite bajo por hora y es para pruebas: cuando haya
usuarios reales conviene cargar un SMTP propio (Authentication → Emails → SMTP), por ejemplo Resend o el de tu dominio.
Ahí también se puede traducir el texto del mail al español.

## 4. Pasarme las claves
Project Settings → API: copiá la **Project URL** y la clave pública (**anon** o **publishable**). Las dos son públicas
por diseño (van en el HTML); la seguridad la dan las reglas del paso 1. **No** mandes la `service_role` / secret key.
Van en las dos constantes de arriba de `netlify/lib/ezcloud.js`.

## 5. Antes de publicar con login
- `/privacidad/` ya está actualizada (cuenta opcional, solo recetas).
- El plan Free de Supabase se pausa tras 1 semana sin uso. Con usuarios reales no pasa; si no, Pro (USD 25/mes) o un ping semanal.

## 6. Google Drive para las imágenes (opcional)
Las imágenes del usuario nunca van a Supabase. Siempre quedan en su navegador (IndexedDB "ezmedia") y, si el usuario
lo activa desde el menú de su cuenta, también en **su** Google Drive, carpeta `ezSuite`. La receta guarda solo la
referencia (`recipe.<bloque>.inputs`: huella SHA-256, nombre, tamaño e id del archivo de Drive). El navegador habla
directo con Google (Google Identity Services + Drive API), sin pasar por nuestro servidor.

En el mismo proyecto de Google Cloud del login:
1. **APIs y servicios → Biblioteca** → buscá **Google Drive API** → **Habilitar**.
2. **Google Auth Platform → Acceso a los datos** (antes "Pantalla de consentimiento → Permisos") → **Agregar o quitar
   permisos** → marcá `.../auth/drive.file` ("Ver, editar, crear y borrar solo los archivos de Google Drive que uses con
   esta app") → Actualizar → Guardar. Es un permiso "no sensible": no hace falta la auditoría de seguridad.
3. **Clientes** (o Credenciales) → el ID de cliente web que ya usa Supabase → **Orígenes autorizados de JavaScript**:
   que esté `https://ezpatterns.app`. Para probar en una vista previa de Cloudflare, agregá también esa URL exacta
   (por ejemplo `https://claude-project-thread-5i5m15.ezpatterns.pages.dev`; Google no acepta comodines). Guardar.
4. Pasame el **ID de cliente** (termina en `.apps.googleusercontent.com`). Es público; va en `GOOGLE_CLIENT_ID`, arriba
   de `netlify/lib/ezcloud.js`. **No** hace falta el secreto. Vacío = no se ofrece Drive.
5. Mientras la app esté "En prueba", solo los usuarios de prueba que cargues ahí pueden conectar Drive. Para todos:
   **Público → Publicar app**, y en **Desarrollo de la marca** enviá la verificación (logo, dominio, `/privacidad/`).
   Para `drive.file` es una revisión de marca simple, sin auditoría.

