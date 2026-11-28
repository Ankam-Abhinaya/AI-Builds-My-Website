import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Paintbrush,
  Plus,
  SearchCheck,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import type { SiteInquiry, WebsiteProject } from './types';
import type { DashboardStats } from './lib/api';
import {
  createFirestoreProject,
  deleteFirestoreProject,
  subscribeProjectInquiries,
  subscribeUserProjects,
} from './lib/firebaseProjects';
import { formatFriendlyFirebaseError } from './lib/firestoreErrors';
import { DashboardView } from './components/DashboardView';
import { BusinessInfoView } from './components/BusinessInfoView';
import { AiAnalysisView } from './components/AiAnalysisView';
import { WebsiteEditorView } from './components/WebsiteEditorView';
import { PublishView } from './components/PublishView';
import { SetupGuideView } from './components/SetupGuideView';
import { PublicSiteView } from './components/PublicSiteView';

type NavTab = 'dashboard' | 'business' | 'analysis' | 'editor' | 'publish' | 'setup';

function extractPublicSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/site\/([a-zA-Z0-9_-]+)\/?$/);
  return match ? match[1].toLowerCase() : null;
}

export default function App() {
  const [publicSlug, setPublicSlug] = useState<string | null>(() =>
    extractPublicSlugFromPath(window.location.pathname)
  );
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [rawProjects, setRawProjects] = useState<WebsiteProject[]>([]);
  const [inquiriesBySlug, setInquiriesBySlug] = useState<Record<string, SiteInquiry[]>>({});
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [firestoreError, setFirestoreError] = useState('');
  const [creatingSidebarProject, setCreatingSidebarProject] = useState(false);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setPublicSlug(extractPublicSlugFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthLoading(false);
      if (!nextUser) {
        setRawProjects([]);
        setInquiriesBySlug({});
        setActiveProjectId(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (publicSlug || !firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      setProjectsLoading(false);
      setFirestoreError(
        'Your account email is not verified. Please sign in with a verified Google account to access your projects.'
      );
      return;
    }

    setProjectsLoading(true);
    setFirestoreError('');

    const unsub = subscribeUserProjects(
      firebaseUser.uid,
      (loadedProjects) => {
        setRawProjects(loadedProjects);
        setProjectsLoading(false);
        setFirestoreError('');
      },
      (err) => {
        setFirestoreError(formatFriendlyFirebaseError(err));
        setProjectsLoading(false);
      }
    );

    return () => unsub();
  }, [publicSlug, firebaseUser]);

  // Subscribe to visitor inquiries for every published project owned by the current user
  const publishedSlugKey = useMemo(
    () =>
      rawProjects
        .filter((p) => p.status === 'published' && p.slug)
        .map((p) => p.slug)
        .sort()
        .join(','),
    [rawProjects]
  );

  useEffect(() => {
    if (publicSlug || !firebaseUser || !publishedSlugKey) {
      setInquiriesBySlug({});
      return;
    }
    const slugs = publishedSlugKey.split(',').filter(Boolean);
    const unsubs = slugs.map((slug) =>
      subscribeProjectInquiries(
        slug,
        firebaseUser.uid,
        (items) => {
          setInquiriesBySlug((prev) => ({ ...prev, [slug]: items }));
        },
        () => {
          // Non-fatal if inquiry subcollection is empty or inaccessible
        }
      )
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [publicSlug, firebaseUser, publishedSlugKey]);

  const projects = useMemo(
    () =>
      rawProjects.map((p) => ({
        ...p,
        inquiries: inquiriesBySlug[p.slug] || p.inquiries || [],
      })),
    [rawProjects, inquiriesBySlug]
  );

  const stats: DashboardStats = useMemo(() => {
    const published = projects.filter((p) => p.status === 'published').length;
    const totalInquiries = projects.reduce((sum, p) => sum + p.inquiries.length, 0);
    return {
      total: projects.length,
      published,
      draft: projects.length - published,
      totalInquiries,
    };
  }, [projects]);

  const openPublicSite = (slug: string) => {
    const nextUrl = `/site/${slug}`;
    window.history.pushState({}, '', nextUrl);
    setPublicSlug(slug);
  };

  const backToStudio = () => {
    window.history.pushState({}, '', '/');
    setPublicSlug(null);
  };

  if (publicSlug) {
    return <PublicSiteView slug={publicSlug} onBackToStudio={backToStudio} />;
  }

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before completing.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Your browser blocked the sign-in popup. Please allow popups for this site.');
      } else {
        setAuthError(formatFriendlyFirebaseError(err));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('dashboard');
    setMobileMenuOpen(false);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
          <span>Connecting to workspace...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 shadow-xs space-y-6">
          <div>
            <div className="text-xs font-semibold text-blue-600 tracking-wide uppercase">
              AI Builds My Website
            </div>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
              Sign in to your Studio
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Manage multiple independent business websites, upload brochures and photos to Firebase Storage, and publish live pages backed by Cloud Firestore.
            </p>
          </div>

          {authError && (
            <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleGoogleSignIn}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          <div className="pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Each business project is isolated under your verified account.</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const handleCreateWebsite = async (
    businessName = '',
    city = '',
    category = ''
  ) => {
    setFirestoreError('');
    try {
      const created = await createFirestoreProject(
        firebaseUser.uid,
        { businessName, city, category },
        projects
      );
      setRawProjects((prev) => [
        created,
        ...prev.filter((p) => p.id !== created.id),
      ]);
      setActiveProjectId(created.id);
      setActiveTab('business');
    } catch (err) {
      setFirestoreError(formatFriendlyFirebaseError(err));
      throw err;
    }
  };

  const handleProjectUpdated = (updated: WebsiteProject) => {
    setRawProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((p) => (p.id === updated.id ? updated : p));
    });
  };

  const handleDeleteProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    setFirestoreError('');
    try {
      await deleteFirestoreProject(target);
      setRawProjects((prev) => prev.filter((p) => p.id !== projectId));
      if (activeProjectId === projectId) {
        setActiveProjectId(null);
        setActiveTab('dashboard');
      }
    } catch (err) {
      setFirestoreError(formatFriendlyFirebaseError(err));
      throw err;
    }
  };

  const handleSelectProject = (
    project: WebsiteProject,
    nextTab: 'business' | 'analysis' | 'editor' | 'publish' = 'business'
  ) => {
    setActiveProjectId(project.id);
    setActiveTab(nextTab);
    setMobileMenuOpen(false);
  };

  const projectNavItems: Array<{
    id: Exclude<NavTab, 'dashboard' | 'setup'>;
    label: string;
    icon: typeof Building2;
  }> = [
    { id: 'business', label: 'Business Info & Files', icon: Building2 },
    { id: 'analysis', label: 'AI Analysis', icon: SearchCheck },
    { id: 'editor', label: 'Website Editor', icon: Paintbrush },
    { id: 'publish', label: 'Publish & Inquiries', icon: Globe },
  ];

  const activeProjectTitle = activeProject
    ? activeProject.businessInfo.businessName ||
      activeProject.website?.siteTitle ||
      activeProject.title ||
      'Untitled Business'
    : 'No Project Selected';

  const breadcrumbLabel =
    activeTab === 'dashboard'
      ? 'Dashboard'
      : activeTab === 'setup'
      ? 'Setup Guide'
      : `${activeProjectTitle} / ${
          projectNavItems.find((i) => i.id === activeTab)?.label || ''
        }`;

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white border-r border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setActiveTab('dashboard');
            setMobileMenuOpen(false);
          }}
          className="text-left"
        >
          <span className="text-sm font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
            AI Builds My Website
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900"
          aria-label="Close sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setActiveTab('dashboard');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'dashboard'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span>Dashboard</span>
          </button>
        </div>

        {/* Multi-Business Switcher */}
        <div className="space-y-2">
          <div className="px-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Businesses ({projects.length})
            </span>
            <button
              type="button"
              disabled={creatingSidebarProject}
              onClick={async () => {
                setCreatingSidebarProject(true);
                try {
                  await handleCreateWebsite('', '', '');
                  setMobileMenuOpen(false);
                } catch {
                  // Error is already stored in firestoreError by handleCreateWebsite
                } finally {
                  setCreatingSidebarProject(false);
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creatingSidebarProject ? 'Adding...' : 'New'}</span>
            </button>
          </div>
          {projects.length > 0 ? (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
              {projects.map((p) => {
                const isSelected = activeProject?.id === p.id;
                const name =
                  p.businessInfo.businessName ||
                  p.website?.siteTitle ||
                  p.title ||
                  'Untitled Business';
                const subtitle = [
                  p.businessInfo.category || 'Uncategorized',
                  p.status === 'published' ? 'Published' : 'Draft',
                ].join(' · ');
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActiveProjectId(p.id);
                      if (activeTab === 'dashboard' || activeTab === 'setup') {
                        setActiveTab('business');
                      }
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{name}</div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="px-3 text-xs text-slate-400">Create a business website to start</p>
          )}

          <div className="space-y-1 pt-2 border-t border-slate-100">
            {projectNavItems.map((item) => {
              const Icon = item.icon;
              const disabled = !activeProject;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (!activeProject) return;
                    setActiveProjectId(activeProject.id);
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={() => {
              setActiveTab('setup');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === 'setup'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Setup Guide</span>
          </button>
        </div>
      </div>

      {/* Account Footer */}
      <div className="p-3 border-t border-slate-200">
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {firebaseUser.displayName || 'Workspace Owner'}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {firebaseUser.email || ''}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-6 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-slate-600 truncate">
              {breadcrumbLabel}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeProject && activeProject.status === 'published' && activeTab !== 'dashboard' ? (
              <button
                type="button"
                onClick={() => openPublicSite(activeProject.slug)}
                className="px-3.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                Open Live Site
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                All Websites
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 space-y-6">
          {firestoreError && (
            <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{firestoreError}</span>
            </div>
          )}

          {activeTab === 'dashboard' ? (
            <DashboardView
              projects={projects}
              stats={stats}
              loading={projectsLoading}
              onCreateWebsite={handleCreateWebsite}
              onSelectProject={handleSelectProject}
              onDeleteProject={handleDeleteProject}
              onOpenPublicSite={openPublicSite}
            />
          ) : activeTab === 'setup' ? (
            <SetupGuideView />
          ) : !activeProject ? (
            <DashboardView
              projects={projects}
              stats={stats}
              loading={projectsLoading}
              onCreateWebsite={handleCreateWebsite}
              onSelectProject={handleSelectProject}
              onDeleteProject={handleDeleteProject}
              onOpenPublicSite={openPublicSite}
            />
          ) : activeTab === 'business' ? (
            <BusinessInfoView
              project={activeProject}
              existingProjects={projects}
              onProjectUpdated={handleProjectUpdated}
              onProceedToAnalysis={() => setActiveTab('analysis')}
            />
          ) : activeTab === 'analysis' ? (
            <AiAnalysisView
              project={activeProject}
              existingProjects={projects}
              onProjectUpdated={handleProjectUpdated}
              onWebsiteGenerated={(updated) => {
                handleProjectUpdated(updated);
                setActiveTab('editor');
              }}
            />
          ) : activeTab === 'editor' ? (
            <WebsiteEditorView
              project={activeProject}
              existingProjects={projects}
              onProjectUpdated={handleProjectUpdated}
              onOpenPublishView={() => setActiveTab('publish')}
            />
          ) : (
            <PublishView
              project={activeProject}
              existingProjects={projects}
              onProjectUpdated={handleProjectUpdated}
              onOpenPublicSite={openPublicSite}
            />
          )}
        </main>
      </div>
    </div>
  );
}
