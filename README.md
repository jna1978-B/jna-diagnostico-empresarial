# Diagnóstico Empresarial JNA

Aplicación web del Informe Ejecutivo de Diagnóstico Empresarial de **JNA Gestión y Negocios SAC**.

## Arquitectura

- Tally: formulario y redirección con `Submission ID`.
- Google Sheets: base de respuestas y motor de evaluación.
- Google Apps Script: API de resultados.
- Netlify: publicación del frontend.

## Estructura

- `frontend/`: sitio web publicado en Netlify.
- `apps-script/Code.gs`: respaldo del código de la API.
- `netlify.toml`: configuración de despliegue.

## Desarrollo local

Abrir `frontend/index.html` con un servidor local. Ejemplo:

```bash
python -m http.server 8000 --directory frontend
```

Luego visitar `http://localhost:8000/?id=SUBMISSION_ID`.

## Despliegue en Netlify

1. Crear un repositorio en GitHub y subir este proyecto.
2. En Netlify, seleccionar **Add new project → Import an existing project**.
3. Conectar GitHub y elegir el repositorio.
4. Netlify leerá `netlify.toml` y publicará la carpeta `frontend`.

## URLs vigentes

- Sitio: https://polite-florentine-490f2a.netlify.app
- API: https://script.google.com/macros/s/AKfycbxX9dcj5yPH3uxK5PT3JI10BQjA95VSwq0NYhW56CR_jfEthLhJFKRucIsvirZzg4y3Gw/exec


## Versión V6.2.1 - Informe PDF

La interfaz incorpora el botón **Descargar Informe Ejecutivo (PDF)**. El documento se genera en el navegador con los datos dinámicos del diagnóstico, conserva el diseño del informe, incorpora numeración de páginas y se descarga con el formato:

`Informe Ejecutivo - Empresa ABC - 2026-07-29.pdf`

La generación utiliza html2canvas y jsPDF cargados desde CDN.
