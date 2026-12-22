import {
  readStorageItem,
  removeStorageItem,
  writeStorageItem,
} from '@/util/storageAccess';
import { ADMIN_TOKEN_STORAGE_KEY as STORAGE_KEY } from '@/util/storageKeys';

export function getAdminToken(): string | null {
  return readStorageItem(STORAGE_KEY);
}

export function setAdminToken(token: string): void {
  writeStorageItem(STORAGE_KEY, token);
}

export function clearAdminToken(): void {
  removeStorageItem(STORAGE_KEY);
}

export function hasAdminToken(): boolean {
  const token = getAdminToken();
  return token !== null && token !== '';
}
