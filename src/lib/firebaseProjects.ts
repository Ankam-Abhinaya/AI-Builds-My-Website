import {
  FieldValue,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import type {
  AnalysisResult,
  BusinessInfo,
  SiteInquiry,
  UploadedFileCategory,
  UploadedFileRecord,
  WebsiteContent,
  WebsiteProject,
} from '../types';
import { OperationType, handleFirestoreError } from './firestoreErrors';

export interface UploadProgressInfo {
  percent: number;
  fileName: string;
  fileIndex: number;
  totalFiles: number;
  bytesTransferred: number;
  totalBytes: number;
  phase: 'validating' | 'uploading' | 'saving';
}

export class UploadCanceledError extends Error {
  constructor(message = 'File upload canceled.') {
    super(message);
    this.name = 'UploadCanceledError';
  }
}

export function isUploadCanceledError(error: unknown): boolean {
  if (error instanceof UploadCanceledError) return true;
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('upload canceled') || msg.includes('storage/canceled');
}

const CHUNK_RAW_BYTES = 540 * 1024; // Divisible by 3 -> 737,280 base64 chars (< 850,000 limit)

const ALLOWED_BY_CATEGORY: Record<
  UploadedFileCategory,
  { mimes: Set<string>; exts: Set<string>; maxBytes: number; label: string }
> = {
  pdf: {
    mimes: new Set(['application/pdf']),
    exts: new Set(['.pdf']),
    maxBytes: 15 * 1024 * 1024,
    label: 'PDF documents (.pdf, max 15 MB)',
  },
  pricelist: {
    mimes: new Set([
      'application/pdf',
      'text/csv',
      'text/plain',
      'text/markdown',
      'application/json',
    ]),
    exts: new Set(['.pdf', '.csv', '.txt', '.md', '.json']),
    maxBytes: 10 * 1024 * 1024,
    label: 'price lists or menus (.pdf, .csv, .txt, .md, .json, max 10 MB)',
  },
  photo: {
    mimes: new Set(['image/jpeg', 'image/png', 'image/webp']),
    exts: new Set(['.jpg', '.jpeg', '.png', '.webp']),
    maxBytes: 10 * 1024 * 1024,
    label: 'business photos (.jpg, .png, .webp, max 10 MB)',
  },
};

const EXT_FALLBACK_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (
    value instanceof Date ||
    value instanceof Timestamp ||
    value instanceof FieldValue
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'business-site';
}

function createEmptyBusinessInfo(partial?: Partial<BusinessInfo>): BusinessInfo {
  return {
    businessName: (partial?.businessName || '').trim().slice(0, 140),
    city: (partial?.city || '').trim().slice(0, 100),
    category: (partial?.category || '').trim().slice(0, 100),
    description: (partial?.description || '').trim().slice(0, 4000),
    phone: (partial?.phone || '').trim().slice(0, 50),
    email: (partial?.email || '').trim().slice(0, 160),
    address: (partial?.address || '').trim().slice(0, 300),
    hours: (partial?.hours || '').trim().slice(0, 400),
    googleBusinessUrl: (partial?.googleBusinessUrl || '').trim().slice(0, 500),
    websiteLinks: Array.isArray(partial?.websiteLinks) ? partial.websiteLinks.slice(0, 15) : [],
    socialLinks: partial?.socialLinks || {},
    customNotes: (partial?.customNotes || '').trim().slice(0, 4000),
  };
}

function mapDocToProject(data: Record<string, unknown>): WebsiteProject {
  const info = createEmptyBusinessInfo((data.businessInfo as Partial<BusinessInfo>) || {});
  const slug = typeof data.slug === 'string' && data.slug ? data.slug : 'business-site';
  const website = (data.website as WebsiteContent | null) || null;
  const title =
    typeof data.title === 'string' && data.title
      ? data.title
      : info.businessName || website?.siteTitle || 'Untitled Business';
  const description =
    typeof data.description === 'string' ? data.description : info.description || '';

  return {
    id: String(data.id),
    ownerId: String(data.ownerId),
    title,
    description,
    slug,
    status: data.status === 'published' ? 'published' : 'draft',
    publishedUrl: typeof data.publishedUrl === 'string' ? data.publishedUrl : `/site/${slug}`,
    businessInfo: info,
    files: Array.isArray(data.files) ? (data.files as UploadedFileRecord[]) : [],
    analysis: (data.analysis as AnalysisResult | null) || null,
    website,
    publishedSnapshot: (data.publishedSnapshot as WebsiteContent | null) || null,
    inquiries: [],
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    publishedAt: data.publishedAt ? toIsoString(data.publishedAt) : null,
  };
}

async function resolveAvailableSlug(
  desired: string,
  projectId: string,
  existingProjects: WebsiteProject[]
): Promise<string> {
  const base = slugify(desired);
  let candidate = base;
  let counter = 2;

  while (counter < 100) {
    const takenLocally = existingProjects.some(
      (p) => p.slug === candidate && p.id !== projectId
    );
    if (!takenLocally) {
      try {
        const snap = await getDoc(doc(db, 'publishedSites', candidate));
        if (!snap.exists() || snap.data()?.projectId === projectId) {
          return candidate;
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `publishedSites/${candidate}`);
      }
    }
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return `${base}-${projectId.slice(-4).toLowerCase()}`;
}

export function subscribeUserProjects(
  ownerId: string,
  onProjects: (projects: WebsiteProject[]) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(collection(db, 'projects'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToProject(d.data() as Record<string, unknown>))
        .sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
      onProjects(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'projects');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeProjectInquiries(
  slug: string,
  ownerId: string,
  onInquiries: (inquiries: SiteInquiry[]) => void,
  onError?: (error: Error) => void
): () => void {
  const path = `publishedSites/${slug}/inquiries`;
  const q = query(collection(db, 'publishedSites', slug, 'inquiries'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SiteInquiry[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
            name: String(data.name || ''),
            email: String(data.email || ''),
            phone: typeof data.phone === 'string' ? data.phone : undefined,
            message: String(data.message || ''),
            createdAt: toIsoString(data.createdAt),
          };
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      onInquiries(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    }
  );
}

function generateProjectId(): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `prj_${raw.slice(0, 12)}`;
}

export async function createFirestoreProject(
  ownerId: string,
  initialInfo: Partial<BusinessInfo>,
  existingProjects: WebsiteProject[]
): Promise<WebsiteProject> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google before creating a project.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Your Google account email must be verified before creating a project.');
  }
  const resolvedOwnerId = currentUser.uid || ownerId;

  const id = generateProjectId();
  const businessInfo = createEmptyBusinessInfo(initialInfo);
  const title = (businessInfo.businessName || 'Untitled Business').slice(0, 200);
  const description = (businessInfo.description || '').slice(0, 4000);
  const slug = await resolveAvailableSlug(
    businessInfo.businessName || `site-${id.slice(4, 10)}`,
    id,
    existingProjects
  );
  const publishedUrl = `/site/${slug}`;

  const docData = stripUndefined({
    id,
    ownerId: resolvedOwnerId,
    title,
    description,
    slug,
    status: 'draft',
    publishedUrl,
    businessInfo,
    files: [],
    analysis: null,
    website: null,
    publishedSnapshot: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const path = `projects/${id}`;
  try {
    await setDoc(doc(db, 'projects', id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const now = new Date().toISOString();
  return {
    id,
    ownerId: resolvedOwnerId,
    title,
    description,
    slug,
    status: 'draft',
    publishedUrl,
    businessInfo,
    files: [],
    analysis: null,
    website: null,
    publishedSnapshot: null,
    inquiries: [],
    createdAt: now,
    updatedAt: now,
    publishedAt: null,
  };
}

export async function updateFirestoreProject(
  project: WebsiteProject,
  patch: {
    businessInfo?: BusinessInfo;
    website?: WebsiteContent;
    analysis?: AnalysisResult | null;
    slug?: string;
    files?: UploadedFileRecord[];
  },
  existingProjects: WebsiteProject[] = []
): Promise<WebsiteProject> {
  const nextBusinessInfo = patch.businessInfo
    ? createEmptyBusinessInfo(patch.businessInfo)
    : project.businessInfo;
  const nextWebsite = patch.website !== undefined ? patch.website : project.website;
  const nextAnalysis = patch.analysis !== undefined ? patch.analysis : project.analysis;
  const nextFiles = patch.files !== undefined ? patch.files : project.files;

  const nextSlug = patch.slug
    ? await resolveAvailableSlug(patch.slug, project.id, existingProjects)
    : project.slug;

  const nextTitle = (
    nextBusinessInfo.businessName ||
    nextWebsite?.siteTitle ||
    project.title ||
    'Untitled Business'
  ).slice(0, 200);

  const nextDescription = (
    nextBusinessInfo.description ||
    project.description ||
    ''
  ).slice(0, 4000);

  const nextPublishedUrl = `/site/${nextSlug}`;

  const updatePayload: Record<string, unknown> = {
    title: nextTitle,
    description: nextDescription,
    slug: nextSlug,
    publishedUrl: nextPublishedUrl,
    updatedAt: serverTimestamp(),
  };

  if (patch.businessInfo !== undefined) {
    updatePayload.businessInfo = stripUndefined(nextBusinessInfo);
  }
  if (patch.website !== undefined) {
    updatePayload.website = stripUndefined(nextWebsite);
  }
  if (patch.analysis !== undefined) {
    updatePayload.analysis = stripUndefined(nextAnalysis);
  }
  if (patch.files !== undefined) {
    updatePayload.files = stripUndefined(nextFiles);
  }

  const path = `projects/${project.id}`;
  try {
    await updateDoc(doc(db, 'projects', project.id), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return {
    ...project,
    title: nextTitle,
    description: nextDescription,
    slug: nextSlug,
    publishedUrl: nextPublishedUrl,
    businessInfo: nextBusinessInfo,
    website: nextWebsite,
    analysis: nextAnalysis,
    files: nextFiles,
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeBrowserMimeType(rawMime: string, ext: string): string {
  const lowerMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (!lowerMime || lowerMime === 'application/octet-stream') {
    return EXT_FALLBACK_MIME[ext] || '';
  }
  if (
    ext === '.csv' &&
    (lowerMime === 'application/vnd.ms-excel' ||
      lowerMime === 'application/csv' ||
      lowerMime === 'text/comma-separated-values' ||
      lowerMime === 'text/plain')
  ) {
    return 'text/csv';
  }
  if ((ext === '.jpg' || ext === '.jpeg') && lowerMime === 'image/jpg') {
    return 'image/jpeg';
  }
  if (ext === '.md' && (lowerMime === 'text/x-markdown' || lowerMime === 'text/plain')) {
    return 'text/markdown';
  }
  if (ext === '.json' && (lowerMime === 'text/json' || lowerMime === 'text/plain')) {
    return 'application/json';
  }
  return lowerMime;
}

export async function validateBrowserFile(
  file: File,
  category: UploadedFileCategory
): Promise<string> {
  const rules = ALLOWED_BY_CATEGORY[category];
  const extMatch = file.name.toLowerCase().match(/\.[a-z0-9]+$/);
  const ext = extMatch ? extMatch[0] : '';
  const normalizedMime = normalizeBrowserMimeType(file.type, ext);

  if (!rules.exts.has(ext) || !rules.mimes.has(normalizedMime)) {
    throw new Error(`File "${file.name}" is not supported. Allowed: ${rules.label}.`);
  }
  if (file.size === 0) {
    throw new Error(`File "${file.name}" is empty (0 bytes).`);
  }
  if (file.size > rules.maxBytes) {
    const maxMb = Math.round(rules.maxBytes / (1024 * 1024));
    throw new Error(`File "${file.name}" exceeds the ${maxMb} MB size limit.`);
  }

  const slice = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (normalizedMime === 'application/pdf') {
    const header = String.fromCharCode(...slice.slice(0, 5));
    if (header !== '%PDF-') {
      throw new Error(`File "${file.name}" is not a valid PDF document.`);
    }
  } else if (normalizedMime === 'image/jpeg') {
    if (slice.length < 3 || slice[0] !== 0xff || slice[1] !== 0xd8 || slice[2] !== 0xff) {
      throw new Error(`File "${file.name}" is not a valid JPG/JPEG image.`);
    }
  } else if (normalizedMime === 'image/png') {
    if (
      slice.length < 8 ||
      slice[0] !== 0x89 ||
      slice[1] !== 0x50 ||
      slice[2] !== 0x4e ||
      slice[3] !== 0x47
    ) {
      throw new Error(`File "${file.name}" is not a valid PNG image.`);
    }
  } else if (normalizedMime === 'image/webp') {
    const riff = String.fromCharCode(...slice.slice(0, 4));
    const webp = String.fromCharCode(...slice.slice(8, 12));
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      throw new Error(`File "${file.name}" is not a valid WebP image.`);
    }
  } else if (normalizedMime === 'application/json') {
    const text = await file.text();
    if (!text.trim()) {
      throw new Error(`JSON file "${file.name}" is empty.`);
    }
    try {
      JSON.parse(text);
    } catch {
      throw new Error(`File "${file.name}" does not contain valid JSON.`);
    }
  } else if (
    normalizedMime === 'text/csv' ||
    normalizedMime === 'text/plain' ||
    normalizedMime === 'text/markdown'
  ) {
    const sample = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    for (let i = 0; i < sample.length; i += 1) {
      if (sample[i] === 0) {
        throw new Error(`File "${file.name}" appears to be binary rather than plain text or CSV.`);
      }
    }
    const textSample = new TextDecoder('utf-8', { fatal: false }).decode(sample);
    if (!textSample.trim()) {
      throw new Error(`File "${file.name}" does not contain readable text.`);
    }
  }

  return normalizedMime;
}

export function encodeBytesToBase64(bytes: Uint8Array): string {
  const blockSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += blockSize) {
    const sub = bytes.subarray(i, Math.min(i + blockSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function makeChunkDocId(index: number): string {
  return `chk_${String(index).padStart(4, '0')}`;
}

class StorageFallbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageFallbackError';
  }
}

function isStorageBucketUnavailableError(err: unknown): boolean {
  if (err instanceof StorageFallbackError) return true;
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code === 'storage/bucket-not-found' ||
    code === 'storage/retry-limit-exceeded' ||
    code === 'storage/unknown' ||
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('bucket') ||
    msg.includes('retry-limit-exceeded')
  );
}

async function tryUploadToFirebaseStorage(
  ownerId: string,
  projectId: string,
  category: UploadedFileCategory,
  storagePath: string,
  file: File,
  normalizedMime: string,
  onBytesProgress: (bytesTransferred: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) {
    throw new UploadCanceledError();
  }

  const storageRef = ref(storage, storagePath);
  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType: normalizedMime,
    customMetadata: {
      projectId,
      ownerId,
      category,
    },
  });

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let stalledFallback = false;
    let lastBytes = -1;

    const cleanup = () => {
      if (stallTimer) window.clearTimeout(stallTimer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      uploadTask.cancel();
      reject(new UploadCanceledError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    // If Firebase Storage stalls with 0 bytes transferred (e.g. unprovisioned bucket / 404 retry),
    // abort quickly and allow persistent Firestore asset fallback rather than hanging on "Uploading...".
    const stallTimer = window.setTimeout(() => {
      if (settled || lastBytes > 0) return;
      stalledFallback = true;
      settled = true;
      cleanup();
      uploadTask.cancel();
      reject(
        new StorageFallbackError(
          'Firebase Storage bucket unavailable or unresponsive; switching to persistent Firestore asset storage.'
        )
      );
    }, 5500);

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (settled) return;
        lastBytes = snapshot.bytesTransferred;
        if (snapshot.bytesTransferred > 0) {
          window.clearTimeout(stallTimer);
        }
        onBytesProgress(snapshot.bytesTransferred, snapshot.totalBytes || file.size);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (stalledFallback) {
          reject(new StorageFallbackError('Firebase Storage stalled.'));
          return;
        }
        if (signal?.aborted || err.code === 'storage/canceled') {
          reject(new UploadCanceledError());
          return;
        }
        reject(err);
      },
      async () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          const url = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

async function deleteFirestoreProjectAsset(
  projectId: string,
  assetId: string,
  chunkCountHint?: number
): Promise<void> {
  const assetRef = doc(db, 'projects', projectId, 'assets', assetId);
  let chunkCount = chunkCountHint ?? 0;
  if (!chunkCount) {
    try {
      const snap = await getDoc(assetRef);
      if (snap.exists()) {
        chunkCount = Number(snap.data()?.chunkCount || 0);
      }
    } catch {
      // Best-effort cleanup
    }
  }
  for (let i = 0; i < chunkCount; i += 1) {
    try {
      await deleteDoc(doc(db, 'projects', projectId, 'assets', assetId, 'chunks', makeChunkDocId(i)));
    } catch {
      // Ignore missing chunk
    }
  }
  try {
    await deleteDoc(assetRef);
  } catch {
    // Ignore missing asset doc
  }
}

async function deletePublishedSiteMedia(
  slug: string,
  mediaId: string,
  chunkCountHint?: number
): Promise<void> {
  const mediaRef = doc(db, 'publishedSites', slug, 'media', mediaId);
  let chunkCount = chunkCountHint ?? 0;
  if (!chunkCount) {
    try {
      const snap = await getDoc(mediaRef);
      if (snap.exists()) {
        chunkCount = Number(snap.data()?.chunkCount || 0);
      }
    } catch {
      // Ignore
    }
  }
  for (let i = 0; i < chunkCount; i += 1) {
    try {
      await deleteDoc(doc(db, 'publishedSites', slug, 'media', mediaId, 'chunks', makeChunkDocId(i)));
    } catch {
      // Ignore
    }
  }
  try {
    await deleteDoc(mediaRef);
  } catch {
    // Ignore
  }
}

async function uploadFileToFirestoreAssets(
  ownerId: string,
  projectId: string,
  fileId: string,
  category: UploadedFileCategory,
  file: File,
  normalizedMime: string,
  onBytesProgress: (bytesTransferred: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<{ storagePath: string; url: string }> {
  if (signal?.aborted) {
    throw new UploadCanceledError();
  }

  const rawBuffer = await file.arrayBuffer();
  if (signal?.aborted) {
    throw new UploadCanceledError();
  }

  const bytes = new Uint8Array(rawBuffer);
  const chunkCount = Math.max(1, Math.ceil(bytes.length / CHUNK_RAW_BYTES));
  const assetPath = `projects/${projectId}/assets/${fileId}`;

  const assetDocData = {
    id: fileId,
    projectId,
    ownerId,
    category,
    originalName: file.name.slice(0, 140),
    mimeType: normalizedMime,
    sizeBytes: file.size,
    chunkCount,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'projects', projectId, 'assets', fileId), assetDocData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, assetPath);
  }

  let writtenChunks = 0;
  try {
    for (let index = 0; index < chunkCount; index += 1) {
      if (signal?.aborted) {
        throw new UploadCanceledError();
      }
      const start = index * CHUNK_RAW_BYTES;
      const end = Math.min(start + CHUNK_RAW_BYTES, bytes.length);
      const chunkBytes = bytes.subarray(start, end);
      const base64Chunk = encodeBytesToBase64(chunkBytes);
      const chunkId = makeChunkDocId(index);
      const chunkPath = `${assetPath}/chunks/${chunkId}`;

      try {
        await setDoc(doc(db, 'projects', projectId, 'assets', fileId, 'chunks', chunkId), {
          id: chunkId,
          ownerId,
          projectId,
          assetId: fileId,
          index,
          data: base64Chunk,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, chunkPath);
      }

      writtenChunks = index + 1;
      onBytesProgress(end, bytes.length);
    }
  } catch (err) {
    await deleteFirestoreProjectAsset(projectId, fileId, writtenChunks);
    throw err;
  }

  return {
    storagePath: `firestore:${assetPath}`,
    url: `abmw-asset://${assetPath}`,
  };
}

export async function uploadProjectFilesToStorage(
  ownerId: string,
  project: WebsiteProject,
  category: UploadedFileCategory,
  fileList: FileList | File[],
  options?: {
    onProgress?: (progress: UploadProgressInfo) => void;
    signal?: AbortSignal;
  }
): Promise<{ files: UploadedFileRecord[]; project: WebsiteProject }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with Google before uploading files.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Your Google account email must be verified before uploading files.');
  }
  const resolvedOwnerId = currentUser.uid || ownerId;

  const rawFiles = Array.from(fileList);
  if (rawFiles.length === 0) {
    throw new Error('Please select at least one file to upload.');
  }

  // Re-read current file count from project to avoid stale overwrite if multiple uploads occur
  let currentFiles = project.files;
  try {
    const freshSnap = await getDoc(doc(db, 'projects', project.id));
    if (freshSnap.exists()) {
      const freshData = freshSnap.data();
      if (Array.isArray(freshData?.files)) {
        currentFiles = freshData.files as UploadedFileRecord[];
      }
    }
  } catch {
    // Fall back to passed project.files if snapshot fetch fails transiently
  }

  if (currentFiles.length + rawFiles.length > 50) {
    throw new Error('Maximum of 50 files per project reached.');
  }

  const totalBytesAll = rawFiles.reduce((sum, f) => sum + Math.max(f.size, 1), 0);
  let completedBytesBeforeFile = 0;

  const emitProgress = (
    fileIndex: number,
    fileName: string,
    bytesInFile: number,
    fileSize: number,
    phase: UploadProgressInfo['phase']
  ) => {
    if (!options?.onProgress) return;
    const totalTransferred = Math.min(totalBytesAll, completedBytesBeforeFile + bytesInFile);
    const percent = Math.min(
      100,
      Math.max(1, Math.round((totalTransferred / Math.max(totalBytesAll, 1)) * 100))
    );
    options.onProgress({
      percent,
      fileName,
      fileIndex,
      totalFiles: rawFiles.length,
      bytesTransferred: totalTransferred,
      totalBytes: totalBytesAll,
      phase,
    });
  };

  const uploadedRecords: UploadedFileRecord[] = [];

  try {
    for (let i = 0; i < rawFiles.length; i += 1) {
      const file = rawFiles[i];
      if (options?.signal?.aborted) {
        throw new UploadCanceledError();
      }

      emitProgress(i, file.name, 0, file.size, 'validating');
      const normalizedMime = await validateBrowserFile(file, category);

      const extMatch = file.name.toLowerCase().match(/\.[a-z0-9]+$/);
      const ext = extMatch ? extMatch[0] : '';
      const fileId = `fil_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const storedFilename = `${fileId}${ext}`;
      const defaultStoragePath = `projects/${resolvedOwnerId}/${project.id}/${storedFilename}`;

      emitProgress(i, file.name, 0, file.size, 'uploading');

      let finalStoragePath = defaultStoragePath;
      let finalUrl = '';

      try {
        finalUrl = await tryUploadToFirebaseStorage(
          resolvedOwnerId,
          project.id,
          category,
          defaultStoragePath,
          file,
          normalizedMime,
          (transferred, total) => {
            emitProgress(i, file.name, transferred, total, 'uploading');
          },
          options?.signal
        );
      } catch (storageErr) {
        if (isUploadCanceledError(storageErr) || options?.signal?.aborted) {
          throw new UploadCanceledError();
        }
        if (!isStorageBucketUnavailableError(storageErr)) {
          throw storageErr;
        }
        // Storage bucket not provisioned or unreachable -> store persistently in Firestore assets
        const fallbackResult = await uploadFileToFirestoreAssets(
          resolvedOwnerId,
          project.id,
          fileId,
          category,
          file,
          normalizedMime,
          (transferred, total) => {
            emitProgress(i, file.name, transferred, total, 'uploading');
          },
          options?.signal
        );
        finalStoragePath = fallbackResult.storagePath;
        finalUrl = fallbackResult.url;
      }

      completedBytesBeforeFile += Math.max(file.size, 1);

      uploadedRecords.push({
        id: fileId,
        originalName: file.name.slice(0, 140),
        category,
        mimeType: normalizedMime,
        sizeBytes: file.size,
        storedFilename,
        storagePath: finalStoragePath,
        url: finalUrl,
        uploadedAt: new Date().toISOString(),
      });
    }

    if (options?.signal?.aborted) {
      throw new UploadCanceledError();
    }

    const lastFile = rawFiles[rawFiles.length - 1];
    emitProgress(rawFiles.length - 1, lastFile.name, lastFile.size, lastFile.size, 'saving');

    const nextFiles = [...currentFiles, ...uploadedRecords];
    const updated = await updateFirestoreProject(
      { ...project, files: currentFiles },
      { files: nextFiles }
    );
    return { files: uploadedRecords, project: updated };
  } catch (err) {
    // Roll back any already-created records if batch failed or was canceled before saving to project
    for (const rec of uploadedRecords) {
      if (rec.storagePath?.startsWith('firestore:projects/')) {
        const match = rec.storagePath.match(/^firestore:projects\/([^/]+)\/assets\/([^/]+)$/);
        if (match) {
          await deleteFirestoreProjectAsset(match[1], match[2]);
        }
      } else if (rec.storagePath) {
        try {
          await deleteObject(ref(storage, rec.storagePath));
        } catch {
          // Ignore rollback failure
        }
      }
    }
    throw err;
  }
}

export function isInternalAssetUrl(url?: string): boolean {
  if (!url) return false;
  return url.startsWith('abmw-asset://') || url.startsWith('abmw-public-media://');
}

const resolvedBlobUrlCache = new Map<string, Promise<string>>();

async function loadAssetBytesFromFirestore(assetUrl: string): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}> {
  const privateMatch = assetUrl.match(/^abmw-asset:\/\/projects\/([^/]+)\/assets\/([^/]+)$/);
  if (privateMatch) {
    const [, projectId, assetId] = privateMatch;
    const assetPath = `projects/${projectId}/assets/${assetId}`;
    let assetSnap;
    try {
      assetSnap = await getDoc(doc(db, 'projects', projectId, 'assets', assetId));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, assetPath);
    }
    if (!assetSnap.exists()) {
      throw new Error('Asset record not found.');
    }
    const meta = assetSnap.data() as {
      chunkCount?: number;
      mimeType?: string;
      originalName?: string;
    };
    const chunkCount = Number(meta.chunkCount || 0);
    const decodedChunks: Uint8Array[] = [];
    let totalLen = 0;

    for (let i = 0; i < chunkCount; i += 1) {
      const chunkId = makeChunkDocId(i);
      const chunkPath = `${assetPath}/chunks/${chunkId}`;
      let chunkSnap;
      try {
        chunkSnap = await getDoc(doc(db, 'projects', projectId, 'assets', assetId, 'chunks', chunkId));
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, chunkPath);
      }
      if (!chunkSnap.exists()) {
        throw new Error('Asset chunk missing.');
      }
      const b64 = String(chunkSnap.data()?.data || '');
      const decoded = decodeBase64ToBytes(b64);
      decodedChunks.push(decoded);
      totalLen += decoded.length;
    }

    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of decodedChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    return {
      bytes: merged,
      mimeType: String(meta.mimeType || 'application/octet-stream'),
      fileName: String(meta.originalName || assetId),
    };
  }

  const publicMatch = assetUrl.match(/^abmw-public-media:\/\/([^/]+)\/([^/]+)$/);
  if (publicMatch) {
    const [, slug, mediaId] = publicMatch;
    const mediaPath = `publishedSites/${slug}/media/${mediaId}`;
    let mediaSnap;
    try {
      mediaSnap = await getDoc(doc(db, 'publishedSites', slug, 'media', mediaId));
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, mediaPath);
    }
    if (!mediaSnap.exists()) {
      throw new Error('Published media record not found.');
    }
    const meta = mediaSnap.data() as { chunkCount?: number; mimeType?: string };
    const chunkCount = Number(meta.chunkCount || 0);
    const decodedChunks: Uint8Array[] = [];
    let totalLen = 0;

    for (let i = 0; i < chunkCount; i += 1) {
      const chunkId = makeChunkDocId(i);
      const chunkPath = `${mediaPath}/chunks/${chunkId}`;
      let chunkSnap;
      try {
        chunkSnap = await getDoc(doc(db, 'publishedSites', slug, 'media', mediaId, 'chunks', chunkId));
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, chunkPath);
      }
      if (!chunkSnap.exists()) {
        throw new Error('Published media chunk missing.');
      }
      const b64 = String(chunkSnap.data()?.data || '');
      const decoded = decodeBase64ToBytes(b64);
      decodedChunks.push(decoded);
      totalLen += decoded.length;
    }

    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of decodedChunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    return {
      bytes: merged,
      mimeType: String(meta.mimeType || 'image/jpeg'),
      fileName: mediaId,
    };
  }

  throw new Error('Unsupported internal asset URL.');
}

export async function resolveProjectAssetBlobUrl(assetUrl: string): Promise<string> {
  if (!isInternalAssetUrl(assetUrl)) {
    return assetUrl;
  }
  const cached = resolvedBlobUrlCache.get(assetUrl);
  if (cached) {
    return cached;
  }
  const loader = loadAssetBytesFromFirestore(assetUrl)
    .then(({ bytes, mimeType }) => {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: mimeType });
      return URL.createObjectURL(blob);
    })
    .catch((err) => {
      resolvedBlobUrlCache.delete(assetUrl);
      throw err;
    });
  resolvedBlobUrlCache.set(assetUrl, loader);
  return loader;
}

export async function downloadUploadedFile(file: UploadedFileRecord): Promise<void> {
  const resolvedUrl = isInternalAssetUrl(file.url)
    ? await resolveProjectAssetBlobUrl(file.url)
    : file.url;
  const anchor = document.createElement('a');
  anchor.href = resolvedUrl;
  anchor.download = file.originalName || file.storedFilename;
  anchor.rel = 'noopener noreferrer';
  if (!isInternalAssetUrl(file.url)) {
    anchor.target = '_blank';
  }
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function deleteProjectFileFromStorageAndFirestore(
  project: WebsiteProject,
  fileId: string
): Promise<WebsiteProject> {
  const target = project.files.find((f) => f.id === fileId);
  if (!target) {
    throw new Error('File not found.');
  }

  if (target.storagePath?.startsWith('firestore:projects/')) {
    const match = target.storagePath.match(/^firestore:projects\/([^/]+)\/assets\/([^/]+)$/);
    if (match) {
      await deleteFirestoreProjectAsset(match[1], match[2]);
      if (project.slug) {
        await deletePublishedSiteMedia(project.slug, match[2]);
      }
    }
  } else if (target.storagePath) {
    try {
      await deleteObject(ref(storage, target.storagePath));
    } catch (err) {
      if (!isStorageBucketUnavailableError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('object-not-found')) {
          throw err;
        }
      }
    }
  }

  if (isInternalAssetUrl(target.url)) {
    resolvedBlobUrlCache.delete(target.url);
  }

  const nextFiles = project.files.filter((f) => f.id !== fileId);
  return updateFirestoreProject(project, { files: nextFiles });
}

function collectReferencedAssetIds(
  website: WebsiteContent,
  projectId: string
): Map<string, string> {
  const assetIdsToPublicUrl = new Map<string, string>();
  const pattern = new RegExp(`^abmw-asset://projects/${projectId}/assets/([a-zA-Z0-9_-]+)$`);

  const inspect = (url?: string) => {
    if (!url) return;
    const match = url.match(pattern);
    if (match) {
      assetIdsToPublicUrl.set(url, match[1]);
    }
  };

  inspect(website.hero?.imageUrl);
  inspect(website.about?.imageUrl);
  for (const item of website.products?.items || []) {
    inspect(item.imageUrl);
  }
  for (const item of website.gallery?.items || []) {
    inspect(item.imageUrl);
  }
  return assetIdsToPublicUrl;
}

function rewriteSnapshotAssetUrls(
  snapshot: WebsiteContent,
  urlReplacements: Map<string, string>
): WebsiteContent {
  if (urlReplacements.size === 0) return snapshot;
  const mapUrl = (url?: string) => (url && urlReplacements.get(url)) || url;

  return {
    ...snapshot,
    hero: {
      ...snapshot.hero,
      imageUrl: mapUrl(snapshot.hero.imageUrl),
    },
    about: {
      ...snapshot.about,
      imageUrl: mapUrl(snapshot.about.imageUrl),
    },
    products: {
      ...snapshot.products,
      items: (snapshot.products.items || []).map((item) => ({
        ...item,
        imageUrl: mapUrl(item.imageUrl),
      })),
    },
    gallery: {
      ...snapshot.gallery,
      items: (snapshot.gallery.items || []).map((item) => ({
        ...item,
        imageUrl: mapUrl(item.imageUrl) || item.imageUrl,
      })),
    },
  };
}

async function syncAssetToPublishedMedia(
  projectId: string,
  assetId: string,
  slug: string,
  ownerId: string
): Promise<void> {
  const assetPath = `projects/${projectId}/assets/${assetId}`;
  const assetSnap = await getDoc(doc(db, 'projects', projectId, 'assets', assetId));
  if (!assetSnap.exists()) return;
  const assetData = assetSnap.data() as {
    mimeType?: string;
    sizeBytes?: number;
    chunkCount?: number;
  };
  const chunkCount = Number(assetData.chunkCount || 0);
  const mediaPath = `publishedSites/${slug}/media/${assetId}`;
  const mediaRef = doc(db, 'publishedSites', slug, 'media', assetId);
  const existingMedia = await getDoc(mediaRef);

  const mediaPayload = {
    id: assetId,
    slug,
    ownerId,
    mimeType: String(assetData.mimeType || 'image/jpeg'),
    sizeBytes: Number(assetData.sizeBytes || 1),
    chunkCount,
    publishedAt: serverTimestamp(),
  };

  try {
    if (existingMedia.exists()) {
      await updateDoc(mediaRef, {
        mimeType: mediaPayload.mimeType,
        sizeBytes: mediaPayload.sizeBytes,
        chunkCount: mediaPayload.chunkCount,
        publishedAt: serverTimestamp(),
      });
    } else {
      await setDoc(mediaRef, mediaPayload);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingMedia.exists() ? OperationType.UPDATE : OperationType.CREATE,
      mediaPath
    );
  }

  for (let i = 0; i < chunkCount; i += 1) {
    const chunkId = makeChunkDocId(i);
    const srcChunk = await getDoc(doc(db, 'projects', projectId, 'assets', assetId, 'chunks', chunkId));
    if (!srcChunk.exists()) continue;
    const chunkDataStr = String(srcChunk.data()?.data || '');
    const destChunkRef = doc(db, 'publishedSites', slug, 'media', assetId, 'chunks', chunkId);
    const existingChunk = await getDoc(destChunkRef);
    const chunkPath = `${mediaPath}/chunks/${chunkId}`;

    try {
      if (existingChunk.exists()) {
        await updateDoc(destChunkRef, {
          index: i,
          data: chunkDataStr,
          publishedAt: serverTimestamp(),
        });
      } else {
        await setDoc(destChunkRef, {
          id: chunkId,
          slug,
          mediaId: assetId,
          ownerId,
          index: i,
          data: chunkDataStr,
          publishedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        existingChunk.exists() ? OperationType.UPDATE : OperationType.CREATE,
        chunkPath
      );
    }
    void assetPath;
  }
}

export async function publishFirestoreProject(
  project: WebsiteProject,
  desiredSlug?: string,
  existingProjects: WebsiteProject[] = []
): Promise<WebsiteProject> {
  if (!project.website) {
    throw new Error('Generate a website before publishing.');
  }

  const finalSlug = await resolveAvailableSlug(
    desiredSlug || project.slug,
    project.id,
    existingProjects
  );
  const baseSnapshot = stripUndefined(structuredClone(project.website));
  const assetIdsByUrl = collectReferencedAssetIds(baseSnapshot, project.id);
  const urlReplacements = new Map<string, string>();
  for (const [assetUrl, assetId] of assetIdsByUrl.entries()) {
    urlReplacements.set(assetUrl, `abmw-public-media://${finalSlug}/${assetId}`);
  }
  const publicSnapshot = stripUndefined(rewriteSnapshotAssetUrls(baseSnapshot, urlReplacements));
  const publishedUrl = `/site/${finalSlug}`;

  const siteRef = doc(db, 'publishedSites', finalSlug);
  const existingSiteSnap = await (async () => {
    try {
      return await getDoc(siteRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `publishedSites/${finalSlug}`);
    }
  })();

  const sitePayload = stripUndefined({
    slug: finalSlug,
    projectId: project.id,
    ownerId: project.ownerId,
    businessName: (
      project.businessInfo.businessName ||
      publicSnapshot.siteTitle ||
      'Business Website'
    ).slice(0, 200),
    socialLinks: project.businessInfo.socialLinks || {},
    website: publicSnapshot,
    publishedAt: serverTimestamp(),
  });

  try {
    if (existingSiteSnap.exists()) {
      await updateDoc(siteRef, {
        businessName: sitePayload.businessName,
        socialLinks: sitePayload.socialLinks,
        website: sitePayload.website,
        publishedAt: serverTimestamp(),
      });
    } else {
      await setDoc(siteRef, sitePayload);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingSiteSnap.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `publishedSites/${finalSlug}`
    );
  }

  // Sync any Firestore-stored project photo assets to public published media
  for (const assetId of assetIdsByUrl.values()) {
    await syncAssetToPublishedMedia(project.id, assetId, finalSlug, project.ownerId);
  }

  if (project.status === 'published' && project.slug !== finalSlug) {
    for (const assetId of assetIdsByUrl.values()) {
      await deletePublishedSiteMedia(project.slug, assetId);
    }
    try {
      await deleteDoc(doc(db, 'publishedSites', project.slug));
    } catch {
      // Ignore cleanup if old slug document was not present
    }
  }

  try {
    await updateDoc(doc(db, 'projects', project.id), {
      status: 'published',
      slug: finalSlug,
      publishedUrl,
      publishedSnapshot: publicSnapshot,
      website: baseSnapshot,
      publishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${project.id}`);
  }

  const now = new Date().toISOString();
  return {
    ...project,
    status: 'published',
    slug: finalSlug,
    publishedUrl,
    publishedSnapshot: publicSnapshot,
    publishedAt: now,
    updatedAt: now,
  };
}

export async function unpublishFirestoreProject(
  project: WebsiteProject
): Promise<WebsiteProject> {
  if (project.slug) {
    for (const file of project.files) {
      if (file.storagePath?.startsWith('firestore:projects/')) {
        await deletePublishedSiteMedia(project.slug, file.id);
      }
    }
    try {
      await deleteDoc(doc(db, 'publishedSites', project.slug));
    } catch {
      // Ignore if not yet published
    }
  }

  try {
    await updateDoc(doc(db, 'projects', project.id), {
      status: 'draft',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `projects/${project.id}`);
  }

  return {
    ...project,
    status: 'draft',
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteFirestoreProject(
  project: WebsiteProject
): Promise<void> {
  for (const file of project.files) {
    if (file.storagePath?.startsWith('firestore:projects/')) {
      const match = file.storagePath.match(/^firestore:projects\/([^/]+)\/assets\/([^/]+)$/);
      if (match) {
        await deleteFirestoreProjectAsset(match[1], match[2]);
        if (project.slug) {
          await deletePublishedSiteMedia(project.slug, match[2]);
        }
      }
    } else if (file.storagePath) {
      try {
        await deleteObject(ref(storage, file.storagePath));
      } catch {
        // Ignore missing object
      }
    }
  }

  if (project.status === 'published' && project.slug) {
    try {
      await deleteDoc(doc(db, 'publishedSites', project.slug));
    } catch {
      // Ignore if already removed
    }
  }

  try {
    await deleteDoc(doc(db, 'projects', project.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${project.id}`);
  }
}

export async function getPublishedSiteFromFirestore(slug: string): Promise<{
  slug: string;
  ownerId: string;
  businessName: string;
  socialLinks: BusinessInfo['socialLinks'];
  website: WebsiteContent;
  publishedAt: string | null;
} | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(cleanSlug)) return null;
  const path = `publishedSites/${cleanSlug}`;
  try {
    const snap = await getDoc(doc(db, 'publishedSites', cleanSlug));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      slug: String(data.slug || cleanSlug),
      ownerId: String(data.ownerId || ''),
      businessName: String(data.businessName || ''),
      socialLinks: (data.socialLinks as BusinessInfo['socialLinks']) || {},
      website: data.website as WebsiteContent,
      publishedAt: data.publishedAt ? toIsoString(data.publishedAt) : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitPublicInquiryToFirestore(
  slug: string,
  ownerId: string,
  payload: { name: string; email: string; phone?: string; message: string }
): Promise<void> {
  const cleanSlug = slug.trim().toLowerCase();
  const inquiryId = `inq_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const path = `publishedSites/${cleanSlug}/inquiries/${inquiryId}`;

  const docPayload: Record<string, unknown> = {
    id: inquiryId,
    ownerId,
    name: payload.name.trim().slice(0, 120),
    email: payload.email.trim().slice(0, 160),
    message: payload.message.trim().slice(0, 2000),
    createdAt: serverTimestamp(),
  };
  if (payload.phone?.trim()) {
    docPayload.phone = payload.phone.trim().slice(0, 50);
  }

  try {
    await setDoc(doc(db, 'publishedSites', cleanSlug, 'inquiries', inquiryId), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
