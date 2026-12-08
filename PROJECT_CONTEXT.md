# PROJECT_CONTEXT.md: Serverless Media Analyzer - Moderación y Análisis Multimedia en AWS

## 1. Visión General del Proyecto
Serverless Media Analyzer es una aplicación web 100% Serverless en AWS orientada a un caso real de moderación automática de contenido generado por usuarios (UGC) y análisis de notas de voz de clientes/soporte. Permite a usuarios autenticados subir imágenes y audios para obtener moderación y etiquetado automático (Amazon Rekognition), transcripción de voz a texto (Amazon Transcribe) y análisis de sentimiento/frases clave (Amazon Comprehend).

## 2. Objetivo Principal
Construir una arquitectura Cloud-Native Serverless pura que demuestre:
- Uso nativo de AWS Lambda (empaquetado en `.zip` vía Terraform `archive_file`, sin Docker ni ECR) en patrones síncronos (API Gateway) y asíncronos (S3 Events y EventBridge).
- Autenticación segura con Amazon Cognito User Pools y JWT Authorizer en API Gateway HTTP API.
- Patrón de subida directa a S3 mediante Pre-signed URLs.
- Integración de servicios nativos de IA de AWS con capa gratuita (Rekognition, Transcribe, Comprehend) sin dependencia de Bedrock ni APIs externas de pago.
- Infraestructura como Código (IaC) modular en Terraform y CI/CD con GitHub Actions (`ci.yml` y `cd.yml` unificado con selector `deploy` / `destroy`).

## 3. Stack Tecnológico Estricto
- **Backend Serverless:** AWS Lambda (Python 3.12, `boto3` nativo del runtime, empaquetado `.zip` con Terraform).
- **Autenticación:** Amazon Cognito (User Pool + App Client + JWT Authorizer en API Gateway).
- **Servicios de IA Nativos de AWS:**
  - Amazon Rekognition (`detect_labels`, `detect_moderation_labels`, `detect_text`).
  - Amazon Transcribe (`start_transcription_job`).
  - Amazon Comprehend (`detect_sentiment`, `detect_key_phrases`).
- **Almacenamiento & Eventos:**
  - Amazon S3 (bucket con CORS, Pre-signed URLs y S3 Event Notifications).
  - Amazon EventBridge (regla para eventos `Transcribe Job State Change` con `TranscriptionJobStatus` en `["COMPLETED", "FAILED"]`).
- **Base de Datos NoSQL:** Amazon DynamoDB (Tabla `MediaAnalysisResults` con PK `userId` y SK `mediaId`).
- **API:** Amazon API Gateway (HTTP API v2).
- **Frontend / Cliente:** React (Vite + Tailwind CSS) con integración de Cognito Auth.
- **Alojamiento Frontend:** AWS Amplify Hosting.
- **DevOps & IaC:** Terraform modular y GitHub Actions (`ci.yml` y `cd.yml` unificado con `workflow_dispatch` para `deploy` / `destroy`).

## 4. Arquitectura y Funciones Lambda
1. **`generate_upload_url` (Síncrona - API Gateway `POST /upload-url`):**
   - Extrae `userId` de los claims del JWT de Cognito.
   - Crea ítem inicial en DynamoDB con `status: PROCESSING`.
   - Genera y devuelve una Pre-signed URL de S3 para subida directa `PUT`.
2. **`media_processor` (Asíncrona - S3 Event Notification & EventBridge):**
   - **Trigger S3 (imagen `.jpg/.jpeg/.png`):** Llama a Rekognition (`detect_labels`, `detect_moderation_labels`, `detect_text`), determina `moderationStatus` (`APPROVED` o `FLAGGED`) y actualiza DynamoDB a `COMPLETED`.
   - **Trigger S3 (audio `.mp3/.wav`):** Inicia trabajo en Amazon Transcribe con nombre `{userId}_{mediaId}` guardando salida en `transcripts/{userId}_{mediaId}.json`.
   - **Trigger EventBridge (Transcribe `COMPLETED` | `FAILED`):** Obtiene `userId` y `mediaId` del nombre del job. Si `COMPLETED`, lee el JSON de transcripción desde S3, llama a Amazon Comprehend (`detect_sentiment`, `detect_key_phrases`) y actualiza DynamoDB con el texto, sentimiento, frases clave, urgencia y `status: COMPLETED`. Si `FAILED`, marca el ítem como `FAILED` con el `FailureReason` del job.
3. **`get_results` (Síncrona - API Gateway `GET /media`):**
   - Consulta DynamoDB filtrando por `userId` del JWT.
   - Genera Pre-signed URLs de lectura (`GET`) para previsualizar imágenes/audios en el frontend.
4. **`delete_media` (Síncrona - API Gateway `DELETE /media/{mediaId}`):**
   - Verifica que el ítem pertenezca al `userId` del JWT, elimina el objeto en S3 (y la transcripción si existe) y el registro en DynamoDB.

## 5. Reglas de Negocio: Moderación, Urgencia y Modelo de Datos

### 5.1 Moderación de Imágenes (Amazon Rekognition)
- Ejecutar `detect_moderation_labels` con `MinConfidence=70` y `detect_labels` (`MaxLabels=10`, `MinConfidence=75`).
- Ejecutar `detect_text` y guardar en `detectedText` solo las detecciones con `Type == "LINE"` y `Confidence >= 80`.
- Si `ModerationLabels` está vacío (`[]`) → `moderationStatus = "APPROVED"`, `moderationReasons = []`.
- Si contiene 1 o más etiquetas → `moderationStatus = "FLAGGED"`, `moderationReasons = [lbl["Name"] ...]` (guardar nombres y confianza para mostrarlos en la UI).

### 5.2 Clasificación de Urgencia en Audios (Amazon Transcribe + Comprehend)
- Usar `LanguageCode="es"` en `detect_sentiment` y `detect_key_phrases` sobre el texto transcrito.
- Recortar el texto de forma segura a un máximo de 4,900 bytes UTF-8 (sin cortar caracteres multibyte) antes de llamar a Comprehend.
- Si la transcripción viene vacía (audio en silencio), NO llamar a Comprehend: asignar `sentiment = "NEUTRAL"`, `urgency = "LOW"`, `keyPhrases = []`.
- Regla de `urgency`:
  - **`HIGH`:** `Sentiment == "NEGATIVE"` y `SentimentScore["Negative"] >= 0.75`.
  - **`MEDIUM`:** `Sentiment == "MIXED"` o (`Sentiment == "NEGATIVE"` con score `< 0.75`).
  - **`LOW`:** `Sentiment` en `["NEUTRAL", "POSITIVE"]`.
- Si `urgency == "HIGH"` → `moderationStatus = "FLAGGED"`; de lo contrario `"APPROVED"`. (No se usa `detect_pii_entities` porque solo soporta inglés.)

### 5.3 Esquema de DynamoDB (`MediaAnalysisResults`)
- **Claves:** `userId` (Partition Key, String — extraído del claim `sub` del JWT de Cognito), `mediaId` (Sort Key, String UUID).
- **Atributos comunes:** `mediaType` (`"IMAGE"` | `"AUDIO"`), `fileName`, `contentType`, `s3Key`, `status` (`"PROCESSING"` | `"COMPLETED"` | `"FAILED"`), `moderationStatus` (`"APPROVED"` | `"FLAGGED"`), `createdAt`, `updatedAt`, `errorMessage` (si falla).
- **Atributos de imagen:** `labels` (lista `{ name, confidence }`), `moderationReasons` (lista de strings), `moderationLabels` (lista `{ name, parentName, confidence }`), `detectedText` (lista `{ text, confidence }`).
- **Atributos de audio:** `transcript` (string), `sentiment` (`"POSITIVE"` | `"NEUTRAL"` | `"NEGATIVE"` | `"MIXED"`), `sentimentScores` (mapa), `keyPhrases` (lista de strings), `urgency` (`"HIGH"` | `"MEDIUM"` | `"LOW"`).

### 5.4 Contrato de Endpoints (API Gateway HTTP API + Cognito JWT)
- `POST /upload-url`: Recibe `{ fileName, contentType, mediaType }`. Valida extensiones permitidas (`.jpg`, `.jpeg`, `.png`, `.mp3`, `.wav`), crea registro `PROCESSING` en DynamoDB y devuelve `{ mediaId, uploadUrl, s3Key }`.
- `GET /media`: Devuelve los ítems del usuario autenticado (con soporte de filtros en frontend o query params por `mediaType`, `moderationStatus` y `urgency`) incluyendo `previewUrl` (Pre-signed `GET` URL válida por 15 minutos).
- `DELETE /media/{mediaId}`: Elimina el objeto en S3 y el registro en DynamoDB verificando que pertenezca al `userId` autenticado.

### 5.5 Convención de Prefijos en S3 (Anti-Loop)
- Subidas de usuarios: `uploads/{userId}/{mediaId}/{fileName}`. El trigger S3 Event Notification hacia `media_processor` debe filtrar **exclusivamente** por `prefix = "uploads/"`.
- Salidas de Transcribe: `transcripts/{userId}_{mediaId}.json` (fuera de `uploads/` para evitar invocaciones recursivas). El nombre del job de Transcribe es `{userId}_{mediaId}`, lo que permite resolver la clave de DynamoDB sin GSI.

## 6. Estructura del Repositorio (Monorepo)
~~~text
serverless-media-analyzer/
├── lambdas/
│   ├── generate_upload_url/
│   │   └── handler.py
│   ├── media_processor/
│   │   └── handler.py
│   ├── get_results/
│   │   └── handler.py
│   ├── delete_media/
│   │   └── handler.py
│   └── tests/ (pytest + mocks de boto3)
├── frontend/
│   ├── src/ (AuthCognito, MediaUploader, ImageGallery, AudioAnalysis)
│   ├── package.json
│   └── amplify.yml
├── infra/
│   └── terraform/
│       ├── modules/
│       │   ├── amplify/
│       │   ├── cognito/
│       │   ├── s3/
│       │   ├── dynamodb/
│       │   ├── lambdas/
│       │   └── api_gateway/
│       ├── main.tf
│       ├── variables.tf
│       └── outputs.tf
├── .github/workflows/
│   ├── ci.yml
│   └── cd.yml (workflow_dispatch con selector deploy / destroy)
└── README.md
~~~

## 7. Fases de Implementación para el Agente
- **Fase 1 (Lambdas & Tests):** Implementar las 4 funciones en `lambdas/` usando Python 3.12 + `boto3` (aplicando las reglas de la Sección 5 y manejo de errores con estado `FAILED`) y crear tests unitarios con `pytest` y mocks.
- **Fase 2 (Terraform):** Crear módulos en `infra/terraform/modules/` (`cognito`, `s3`, `dynamodb`, `lambdas` con `data "archive_file"`, `api_gateway`) aplicando IAM Least Privilege y filtro `prefix = "uploads/"` en S3.
- **Fase 3 (Frontend):** Crear la SPA en `frontend/` (React + Vite + Tailwind) con login de Cognito, subida directa a S3, filtros por estado (`APPROVED`/`FLAGGED`) y urgencia (`HIGH`/`MEDIUM`/`LOW`), y polling ligero mientras haya ítems en `PROCESSING`.
- **Fase 4 (CI/CD):** Crear `ci.yml` (tests + validación Terraform + build frontend) y un único pipeline `cd.yml` con `workflow_dispatch` y un input `choice` (`action`: `deploy` | `destroy`) para ejecutar OIDC + Terraform apply/destroy + Amplify desde el mismo workflow.

## 8. Reglas de Desarrollo para la IA
- NO usar Docker ni ECR para las Lambdas; empaquetar exclusivamente con `archive_file` en Terraform y usar `boto3` incluido en el runtime Python 3.12.
- Aplicar IAM Least Privilege estricto: cada Lambda solo debe tener permisos para las acciones y recursos (ARNs) que realmente usa.
- Validar siempre el `userId` desde `event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]` para garantizar aislamiento entre usuarios.
- Envolver la lógica de `media_processor` en `try/except`: ante cualquier fallo de Rekognition/Transcribe/Comprehend, registrar el error estructurado en CloudWatch y actualizar el ítem en DynamoDB a `status = "FAILED"` con `errorMessage`.
- Usar `Decimal` al guardar scores numéricos (confianzas/sentimiento) en DynamoDB con `boto3` para evitar errores de serialización de `float`.
- Configurar CORS correctamente en S3 (para `PUT` desde el navegador) y en API Gateway.
- Unificar despliegue y destrucción en un solo archivo `.github/workflows/cd.yml` usando `on.workflow_dispatch.inputs.action` (`type: choice`, opciones `["deploy", "destroy"]`) en lugar de separar `deploy.yml` y `destroy.yml`.