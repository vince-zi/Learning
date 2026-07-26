// ============================================================
// Lib: User ID helper
// localStorage is only a UI cache. Server authorization uses an httpOnly signed cookie.
// ============================================================

const KEY = 'learniny_user_id';

export function getUserId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(KEY) || null;
}

export function setUserId(id: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(KEY, id);
}

export async function ensureUserIdentity(): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const cached = getUserId();
  try {
    const res = await fetch('/api/identity', { method: 'GET', credentials: 'same-origin' });
    if (!res.ok) return cached;
    const data = await res.json();
    if (data.userId) {
      setUserId(data.userId);
      return data.userId;
    }
  } catch (error) {
    console.error('Failed to initialize identity:', error);
  }

  return cached;
}
