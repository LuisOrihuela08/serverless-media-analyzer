import { fetchAuthSession } from 'aws-amplify/auth';
import { ENV } from '../config/amplify';

async function getAuthToken() {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString() || session.tokens?.accessToken?.toString();
  if (!token) {
    throw new Error('Tu sesión ha expirado. Inicia sesión nuevamente.');
  }
  return token;
}

async function apiRequest(path, options = {}) {
  const token = await getAuthToken();
  const response = await fetch(`${ENV.apiUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    throw new Error(data?.message || `Error HTTP ${response.status}`);
  }
  return data;
}

export async function requestUploadUrl({ fileName, contentType, mediaType }) {
  return apiRequest('/upload-url', {
    method: 'POST',
    body: JSON.stringify({ fileName, contentType, mediaType }),
  });
}

export function uploadFileToS3(uploadUrl, file, contentType, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Error subiendo a S3 (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Error de red al subir el archivo a S3 (verifica CORS).'));
    xhr.send(file);
  });
}

export async function fetchMedia(filters = {}) {
  const params = new URLSearchParams();
  for (const key of ['mediaType', 'moderationStatus', 'urgency', 'status']) {
    const val = filters[key];
    if (val && val !== 'ALL') {
      params.set(key, val);
    }
  }
  const query = params.toString();
  return apiRequest(`/media${query ? `?${query}` : ''}`, { method: 'GET' });
}

export async function deleteMedia(mediaId) {
  return apiRequest(`/media/${encodeURIComponent(mediaId)}`, { method: 'DELETE' });
}
