import { auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirebaseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed === 'object') {
      const errText = typeof parsed.error === 'string' ? parsed.error : '';
      const lower = errText.toLowerCase();

      if (lower.includes('quota exceeded')) {
        return 'Daily Firestore quota exceeded. Quota resets tomorrow or can be upgraded in Firebase Console.';
      }
      if (lower.includes('permission') || lower.includes('permission_denied')) {
        if (!parsed.authInfo?.userId) {
          return 'Your session expired. Please sign in with Google and try again.';
        }
        if (parsed.authInfo?.emailVerified === false) {
          return 'Your account email is not verified. Please sign in with a verified Google account.';
        }
        return `Permission denied while trying to ${parsed.operationType || 'access'} ${parsed.path ? `"${parsed.path}"` : 'Firestore'}. Verify you are signed in and own this project.`;
      }
      if (lower.includes('offline') || lower.includes('unavailable')) {
        return 'Unable to reach Cloud Firestore right now. Please check your connection and try again.';
      }
      if (errText) {
        return errText;
      }
      return 'A database operation failed. Please try again.';
    }
  } catch {
    // Not a JSON FirestoreErrorInfo string
  }

  const rawLower = raw.toLowerCase();
  if (rawLower.includes('storage/unauthorized')) {
    return 'Firebase Storage upload unauthorized. Please check Storage security rules in Firebase Console.';
  }
  if (rawLower.includes('storage/canceled') || rawLower.includes('upload canceled')) {
    return 'File upload canceled.';
  }
  if (rawLower.includes('storage/bucket-not-found')) {
    return 'Firebase Storage bucket was not found. Please check your Firebase Storage setup.';
  }
  if (rawLower.includes('storage/retry-limit-exceeded')) {
    return 'Upload timed out due to a network or Firebase Storage error. Please try again.';
  }
  if (rawLower.includes('quota exceeded') || rawLower.includes('resource-exhausted')) {
    return 'Firebase quota exceeded. Please try a smaller file or try again later.';
  }
  if (rawLower.includes('auth/user-token-expired') || rawLower.includes('auth/requires-recent-login')) {
    return 'Your authentication session expired. Please sign in again.';
  }
  if (rawLower.includes('auth/network-request-failed') || rawLower.includes('network error')) {
    return 'Network error while uploading. Please check your internet connection and try again.';
  }
  if (rawLower.includes('permission') || rawLower.includes('permission_denied')) {
    return 'Permission denied by Firestore security rules. Please verify you are signed in with a verified email.';
  }
  return raw || 'An unexpected Firebase error occurred.';
}
