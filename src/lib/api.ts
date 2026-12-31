let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'NextGenSocial');
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  return data as T;
}

export async function uploadMediaFile(file: File): Promise<{
  url: string;
  mediaType: 'image' | 'video' | 'voice';
  mimeType: string;
  sizeBytes: number;
}> {
  const formData = new FormData();
  formData.append('file', file);
  const headers = new Headers();
  headers.set('X-Requested-With', 'NextGenSocial');
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers,
    body: formData,
    credentials: 'include',
  });
  const data = (await res.json()) as {
    url?: string;
    mediaType?: 'image' | 'video' | 'voice';
    mimeType?: string;
    sizeBytes?: number;
    error?: string;
  };
  if (!res.ok || !data.url || !data.mediaType) {
    throw new ApiError(data.error || 'Upload failed', res.status);
  }
  return {
    url: data.url,
    mediaType: data.mediaType,
    mimeType: data.mimeType || file.type,
    sizeBytes: data.sizeBytes ?? file.size,
  };
}

export function formatTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.max(1, Math.floor(diff / 1000));
  if (sec < 60) return 'Just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function isSafeHref(raw: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('/')) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export const BACKGROUND_STYLES: Array<{ id: string; label: string; className: string }> = [
  { id: 'none', label: 'Plain', className: '' },
  { id: 'cobalt', label: 'Cobalt', className: 'bg-gradient-to-br from-[#185ADB] to-[#0A2B6B] text-white' },
  { id: 'slate', label: 'Midnight', className: 'bg-gradient-to-br from-slate-800 to-slate-950 text-white' },
  { id: 'ocean', label: 'Ocean', className: 'bg-gradient-to-br from-sky-600 to-blue-800 text-white' },
  { id: 'forest', label: 'Emerald', className: 'bg-gradient-to-br from-emerald-600 to-teal-800 text-white' },
  { id: 'amber', label: 'Sunset', className: 'bg-gradient-to-br from-amber-500 to-rose-600 text-white' },
];

export function getBgClass(styleId: string | null | undefined): string {
  if (!styleId || styleId === 'none') return '';
  return BACKGROUND_STYLES.find((b) => b.id === styleId)?.className || '';
}
