import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import type {
  FontPairId,
  ThemePresetId,
  WebsiteProject,
  WebsiteSectionId,
} from './src/types.ts';
import {
  analyzeBusinessInformation,
  generateFullWebsite,
  isSafePublicHttpUrl,
  regenerateWebsiteSection,
} from './server/gemini.ts';

interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  idToken: string;
}

interface FirebaseAuthenticatedRequest extends Request {
  verifiedUser?: VerifiedFirebaseUser;
}

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function loadFirebaseProjectId(): string {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return parsed.projectId;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && Object.keys(cachedCerts).length > 0 && Date.now() < certsExpiresAt) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) {
    throw new Error(`Unable to fetch Firebase verification certificates (${resp.status}).`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + Math.max(60, maxAgeSeconds) * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(jsonStr) as T;
}

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email: string | null }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm.');
  }

  let certs = await getGooglePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getGooglePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Firebase signing certificate not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const signature = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (!verifier.verify(cert, signature)) {
    throw new Error('Invalid Firebase token signature.');
  }

  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIssuer) {
    throw new Error('Firebase token audience or issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase token missing subject.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase session expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid Firebase token issued-at timestamp.');
  }
  if (payload.email_verified !== true) {
    throw new Error('Verified email address required.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
  };
}

async function requireFirebaseAuth(
  req: FirebaseAuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sign in with Google to use AI features.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Sign in with Google to use AI features.' });
    return;
  }
  try {
    const verified = await verifyFirebaseIdToken(token);
    req.verifiedUser = {
      ...verified,
      idToken: token,
    };
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Firebase authentication failed.',
    });
  }
}

const BusinessInfoSchema = z.object({
  businessName: z.string().max(140).default(''),
  city: z.string().max(100).default(''),
  category: z.string().max(100).default(''),
  description: z.string().max(4000).default(''),
  phone: z.string().max(50).default(''),
  email: z.string().max(160).default(''),
  address: z.string().max(300).default(''),
  hours: z.string().max(400).default(''),
  googleBusinessUrl: z.string().max(500).default(''),
  websiteLinks: z.array(z.string().max(500)).max(15).default([]),
  socialLinks: z
    .object({
      instagram: z.string().max(300).optional(),
      facebook: z.string().max(300).optional(),
      linkedin: z.string().max(300).optional(),
      x: z.string().max(300).optional(),
      youtube: z.string().max(300).optional(),
      website: z.string().max(500).optional(),
    })
    .default({}),
  customNotes: z.string().max(4000).default(''),
});

const ProjectPayloadSchema = z.object({
  id: z.string().min(1).max(128),
  ownerId: z.string().min(1).max(128),
  title: z.string().max(200).optional().default(''),
  description: z.string().max(4000).optional().default(''),
  slug: z.string().max(80).default('business-site'),
  status: z.enum(['draft', 'published']).default('draft'),
  publishedUrl: z.string().max(300).optional().default(''),
  businessInfo: BusinessInfoSchema,
  files: z.array(z.any()).max(50).default([]),
  analysis: z.any().nullable().optional().default(null),
  website: z.any().nullable().optional().default(null),
  publishedSnapshot: z.any().nullable().optional().default(null),
  inquiries: z.array(z.any()).optional().default([]),
  createdAt: z.string().optional().default(''),
  updatedAt: z.string().optional().default(''),
  publishedAt: z.string().nullable().optional().default(null),
});

function sanitizeProjectForAi(rawProject: z.infer<typeof ProjectPayloadSchema>): WebsiteProject {
  const info = rawProject.businessInfo;
  const safeGoogle = info.googleBusinessUrl.trim()
    ? isSafePublicHttpUrl(info.googleBusinessUrl.trim()) || ''
    : '';
  const safeLinks = info.websiteLinks
    .map((u) => u.trim())
    .filter((u) => Boolean(u) && isSafePublicHttpUrl(u) !== null);

  return {
    ...(rawProject as unknown as WebsiteProject),
    businessInfo: {
      ...info,
      googleBusinessUrl: safeGoogle,
      websiteLinks: safeLinks,
    },
  };
}

async function startServer(): Promise<void> {
  const app = express();

  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // --- Protected Server-Side Gemini AI Routes ---
  app.post('/api/ai/analyze', requireFirebaseAuth, async (req: FirebaseAuthenticatedRequest, res) => {
    const parsed = ProjectPayloadSchema.safeParse(req.body?.project);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    if (parsed.data.ownerId !== req.verifiedUser?.uid) {
      res.status(403).json({ error: 'You do not have access to this project.' });
      return;
    }
    const enableWebSearch = Boolean(req.body?.enableWebSearch ?? true);

    try {
      const sanitizedProject = sanitizeProjectForAi(parsed.data);
      const analysis = await analyzeBusinessInformation(sanitizedProject, {
        enableWebSearch,
        idToken: req.verifiedUser?.idToken,
      });
      res.json({ analysis });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI analysis failed.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/generate', requireFirebaseAuth, async (req: FirebaseAuthenticatedRequest, res) => {
    const parsed = ProjectPayloadSchema.safeParse(req.body?.project);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    if (parsed.data.ownerId !== req.verifiedUser?.uid) {
      res.status(403).json({ error: 'You do not have access to this project.' });
      return;
    }

    const presetId = (req.body?.presetId || 'studio-light') as ThemePresetId;
    const fontPair = req.body?.fontPair as FontPairId | undefined;

    try {
      const sanitizedProject = sanitizeProjectForAi(parsed.data);
      const website = await generateFullWebsite(
        sanitizedProject,
        presetId,
        fontPair,
        req.verifiedUser?.idToken
      );
      res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Website generation failed.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/regenerate-section', requireFirebaseAuth, async (req: FirebaseAuthenticatedRequest, res) => {
    const parsed = ProjectPayloadSchema.safeParse(req.body?.project);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    if (parsed.data.ownerId !== req.verifiedUser?.uid) {
      res.status(403).json({ error: 'You do not have access to this project.' });
      return;
    }

    const sectionId = req.body?.sectionId as WebsiteSectionId;
    const instruction = String(req.body?.instruction || '');
    const validSections: WebsiteSectionId[] = [
      'hero',
      'about',
      'services',
      'products',
      'gallery',
      'contact',
    ];
    if (!validSections.includes(sectionId)) {
      res.status(400).json({ error: 'Invalid section ID.' });
      return;
    }

    try {
      const sanitizedProject = sanitizeProjectForAi(parsed.data);
      const website = await regenerateWebsiteSection(
        sanitizedProject,
        sectionId,
        instruction,
        req.verifiedUser?.idToken
      );
      res.json({ website });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Section regeneration failed.';
      res.status(502).json({ error: message });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error.';
    res.status(500).json({ error: message });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Builds My Website server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
