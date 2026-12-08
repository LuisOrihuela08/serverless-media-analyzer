# Serverless Media Analyzer

Aplicación web **100% Serverless en AWS** orientada a la **moderación automática de imágenes** (UGC) y **clasificación de urgencia en notas de voz** de soporte/clientes.

Los usuarios autenticados con Amazon Cognito suben imágenes (`.jpg`, `.jpeg`, `.png`) y audios (`.mp3`, `.wav`) directamente a S3 mediante **Pre-signed URLs**. Un pipeline orientado a eventos ejecuta servicios nativos de IA de AWS (**Rekognition**, **Transcribe** y **Comprehend**), almacena los resultados en **DynamoDB** y actualiza la interfaz en vivo.

---

## Arquitectura

```mermaid
flowchart TB
    User["Usuario (Navegador)"]
    Amplify["AWS Amplify Hosting (React + Vite + Tailwind)"]
    Cognito["Amazon Cognito (User Pool + SRP)"]
    APIGW["API Gateway HTTP API v2 (JWT Authorizer)"]

    L_Upload["Lambda: generate_upload_url"]
    L_Get["Lambda: get_results"]
    L_Delete["Lambda: delete_media"]
    L_Proc["Lambda: media_processor"]

    S3_Up["Amazon S3 — uploads/{userId}/{mediaId}/"]
    S3_Tr["Amazon S3 — transcripts/{userId}_{mediaId}.json"]
    DDB["Amazon DynamoDB (MediaAnalysisResults)"]

    Rek["Amazon Rekognition (Labels, Moderation, Text)"]
    Tr["Amazon Transcribe"]
    EB["Amazon EventBridge (COMPLETED | FAILED)"]
    Comp["Amazon Comprehend (Sentiment, Key Phrases)"]

    User --> Amplify
    User <--> Cognito
    Amplify -->|"JWT Bearer"| APIGW

    APIGW -->|"POST /upload-url"| L_Upload
    APIGW -->|"GET /media"| L_Get
    APIGW -->|"DELETE /media/{mediaId}"| L_Delete

    L_Upload --> DDB
    L_Upload -.->|"Pre-signed PUT"| User
    User -->|"PUT directo"| S3_Up

    L_Get --> DDB
    L_Get -.->|"Pre-signed GET (15 min)"| User
    L_Delete --> DDB
    L_Delete --> S3_Up
    L_Delete --> S3_Tr

    S3_Up -->|"S3 Event (prefix: uploads/)"| L_Proc
    L_Proc -->|"Imágenes"| Rek
    L_Proc -->|"Audios"| Tr
    Tr --> S3_Tr
    Tr --> EB
    EB --> L_Proc
    L_Proc --> S3_Tr
    L_Proc --> Comp
    L_Proc --> DDB
```

---

## Stack Tecnológico

| Capa | Tecnología |
| --- | --- |
| **Backend Serverless** | AWS Lambda (Python 3.12, `arm64`, `boto3` nativo, empaquetado `.zip` con Terraform `archive_file`, sin Docker ni ECR) |
| **IA nativa de AWS** | Amazon Rekognition (`detect_labels`, `detect_moderation_labels`, `detect_text`), Amazon Transcribe, Amazon Comprehend (`detect_sentiment`, `detect_key_phrases`) |
| **API y Autenticación** | Amazon API Gateway (HTTP API v2) + Amazon Cognito User Pool (JWT Authorizer) |
| **Almacenamiento y Eventos** | Amazon S3 (Pre-signed URLs + Event Notifications + Lifecycle) + Amazon EventBridge |
| **Base de Datos** | Amazon DynamoDB (`PAY_PER_REQUEST`, PK `userId`, SK `mediaId`, sin GSI) |
| **Frontend** | React 19 + Vite + Tailwind CSS v4 (modo claro/oscuro) alojado en AWS Amplify Hosting |
| **IaC y CI/CD** | Terraform modular (`>= 1.10`, `use_lockfile = true`) + GitHub Actions (`ci.yml` y `cd.yml` con AWS OIDC) |

---

## Reglas de Negocio

### Moderación y análisis de imágenes (Rekognition)
- `detect_moderation_labels` con `MinConfidence = 70` → si devuelve `[]`, `moderationStatus = "APPROVED"`; con 1 o más etiquetas, `moderationStatus = "FLAGGED"` (la UI difumina la imagen por defecto con botón para revelar).
- `detect_labels` con `MaxLabels = 10`, `MinConfidence = 75`.
- `detect_text` filtrando únicamente `Type == "LINE"` y `Confidence >= 80`.

### Clasificación de urgencia en audios (Transcribe + Comprehend)
- Nombre del job de Transcribe: `{userId}_{mediaId}` con salida en `transcripts/{userId}_{mediaId}.json` (permite actualizar DynamoDB sin GSI y evita loops en S3).
- El texto se recorta de forma segura a un máximo de **4,900 bytes UTF-8** antes de llamar a Comprehend (`LanguageCode = "es"`).
- Si la transcripción llega vacía (audio en silencio), no se llama a Comprehend y se asigna `sentiment = "NEUTRAL"`, `urgency = "LOW"`, `moderationStatus = "APPROVED"`.

| Condición de Comprehend | `urgency` | `moderationStatus` |
| --- | --- | --- |
| `Sentiment == "NEGATIVE"` y `Negative >= 0.75` | `HIGH` | `FLAGGED` |
| `Sentiment == "MIXED"` o (`NEGATIVE` con `< 0.75`) | `MEDIUM` | `APPROVED` |
| `Sentiment` en `["NEUTRAL", "POSITIVE"]` | `LOW` | `APPROVED` |

### Manejo de errores y anti-loop
- El trigger S3 escucha **exclusivamente** el prefijo `uploads/`. Las salidas de Transcribe viven en `transcripts/` (y expiran automáticamente a los 7 días vía S3 Lifecycle).
- EventBridge escucha tanto `COMPLETED` como `FAILED`; cualquier fallo de Rekognition, Transcribe o Comprehend marca el registro en DynamoDB como `status = "FAILED"` con su `errorMessage`.

---

## Contrato de API

Todos los endpoints requieren `Authorization: Bearer <Cognito JWT>` y aíslan los datos por `claims.sub`.

| Método y Ruta | Lambda | Descripción |
| --- | --- | --- |
| `POST /upload-url` | `generate_upload_url` | Valida `{ fileName, contentType, mediaType }`, crea ítem `PROCESSING` y devuelve `{ mediaId, uploadUrl, s3Key }`. |
| `GET /media` | `get_results` | Lista los ítems del usuario (filtros opcionales: `mediaType`, `moderationStatus`, `urgency`, `status`) con `previewUrl` válida por 15 min. |
| `DELETE /media/{mediaId}` | `delete_media` | Verifica pertenencia por `userId`, elimina los objetos en S3 (archivo + transcripción si es audio) y el registro en DynamoDB. |

---

## Estructura del Repositorio

```text
serverless-media-analyzer/
├── lambdas/
│   ├── generate_upload_url/handler.py
│   ├── media_processor/handler.py
│   ├── get_results/handler.py
│   ├── delete_media/handler.py
│   ├── tests/                     # 82 tests unitarios (pytest + mocks boto3)
│   ├── pytest.ini
│   └── requirements-dev.txt
├── frontend/
│   ├── src/
│   │   ├── components/            # AuthCognito, MediaUploader, ImageGallery, AudioAnalysis, Badges
│   │   ├── config/amplify.js
│   │   ├── hooks/useTheme.js
│   │   ├── services/api.js
│   │   └── App.jsx
│   ├── amplify.yml
│   ├── .env.example
│   └── package.json
├── infra/terraform/
│   ├── modules/
│   │   ├── amplify/
│   │   ├── api_gateway/
│   │   ├── cognito/
│   │   ├── dynamodb/
│   │   ├── lambdas/
│   │   └── s3/
│   ├── main.tf
│   ├── variables.tf
│   ├── outputs.tf
│   ├── versions.tf
│   ├── backend.hcl.example
│   └── terraform.tfvars.example
└── .github/workflows/
    ├── ci.yml                     # Tests Python 3.12 + Terraform validate + Vite build
    └── cd.yml                     # workflow_dispatch unificado (deploy / destroy) con OIDC
```

---

## Desarrollo y Pruebas Locales

### 1. Tests de Lambdas (Python 3.12+)
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
pip install -r lambdas/requirements-dev.txt
cd lambdas && pytest --cov=. --cov-report=term-missing
```

### 2. Validación de Terraform
```bash
cd infra/terraform
terraform fmt -check -recursive
terraform init -backend=false
terraform validate
```

### 3. Frontend en local
```bash
cd frontend
cp .env.example .env.local   # Completa con los valores de `terraform output`
npm install
npm run dev
```

---

## Despliegue y Destrucción con GitHub Actions (AWS OIDC)

El proyecto usa un único pipeline [`.github/workflows/cd.yml`](.github/workflows/cd.yml) accionado manualmente (`workflow_dispatch`) con dos selectores:
- **`action`**: `deploy` | `destroy`
- **`environment`**: `dev` | `staging` | `prod`

### Prerrequisitos en AWS (una sola vez)
1. **Proveedor OIDC de GitHub en IAM** (`https://token.actions.githubusercontent.com`, audiencia `sts.amazonaws.com`) y un **Rol de IAM** con política de confianza acotada a este repositorio:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Principal": {
           "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com"
         },
         "Action": "sts:AssumeRoleWithWebIdentity",
         "Condition": {
           "StringEquals": {
             "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
           },
           "StringLike": {
             "token.actions.githubusercontent.com:sub": "repo:<OWNER>/<REPO>:*"
           }
         }
       }
     ]
   }
   ```
2. **Secrets y Variables en GitHub** (`Settings → Secrets and variables → Actions`):
   - **Secret** `AWS_ROLE_ARN`: ARN del rol IAM OIDC *(único secreto obligatorio)*.
   - **Secret** `TF_STATE_BUCKET` *(opcional)*: si no se define, el workflow crea automáticamente `tf-state-media-analyzer-<ACCOUNT_ID>-<REGION>` con cifrado AES256, versionado y bloqueo de acceso público (sin tabla DynamoDB de locks gracias a `use_lockfile = true`).
   - **Variable** `AWS_REGION` *(opcional)*: Región AWS (por defecto `us-east-1`).

### Ejecutar Deploy o Destroy
1. Ve a **Actions → CD (Deploy / Destroy) → Run workflow**.
2. Selecciona `deploy` (crea la infraestructura, compila el frontend con los outputs de Terraform y lo publica en Amplify) o `destroy` (elimina todos los recursos para dejar el costo en $0).

---

## Seguridad y Buenas Prácticas (FinOps)

- **IAM Least Privilege:** cada una de las 4 Lambdas tiene su propio rol IAM limitado estrictamente a sus acciones y ARNs (`uploads/*`, `transcripts/*`, su propio Log Group y la tabla DynamoDB).
- **Aislamiento multiusuario:** `userId` siempre se extrae del claim `sub` del JWT verificado por API Gateway; nunca se confía en parámetros del cliente.
- **S3 endurecido:** `BlockPublicAccess` completo, cifrado SSE-S3, política `DenyInsecureTransport` (solo HTTPS) y URLs firmadas con SigV4.
- **Costo optimizado:** 100% pago por uso (`PAY_PER_REQUEST`, Lambda `arm64`, sin NAT Gateways, sin ECR/contenedores, retención de logs a 14 días y expiración de `transcripts/` a 7 días).
