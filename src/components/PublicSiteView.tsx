import { useEffect, useState } from 'react';
import { ArrowLeft, Globe } from 'lucide-react';
import type { BusinessInfo, WebsiteContent } from '../types';
import {
  getPublishedSiteFromFirestore,
  submitPublicInquiryToFirestore,
} from '../lib/firebaseProjects';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';
import { WebsiteRenderer } from './WebsiteRenderer';

interface PublicSiteViewProps {
  slug: string;
  onBackToStudio: () => void;
}

export function PublicSiteView({ slug, onBackToStudio }: PublicSiteViewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [siteData, setSiteData] = useState<{
    slug: string;
    ownerId: string;
    businessName: string;
    socialLinks: BusinessInfo['socialLinks'];
    website: WebsiteContent;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    getPublishedSiteFromFirestore(slug)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setError('This website is either unpublished or does not exist.');
        } else {
          setSiteData(res);
        }
      })
      .catch((err) => {
        if (active) {
          setError(formatFriendlyFirebaseError(err));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  useEffect(() => {
    if (siteData?.website?.siteTitle) {
      document.title = siteData.website.siteTitle;
    }
    return () => {
      document.title = 'AI Builds My Website';
    };
  }, [siteData?.website?.siteTitle]);

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading website...</div>
      </div>
    );
  }

  if (error || !siteData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-md w-full text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
            <Globe className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">Website Unavailable</h1>
          <p className="text-sm text-slate-600">
            {error || 'This website is either unpublished or does not exist.'}
          </p>
          <button
            type="button"
            onClick={onBackToStudio}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Studio</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <div className="bg-slate-900 text-slate-200 px-4 py-2 text-xs flex items-center justify-between">
        <span className="font-mono truncate">/site/{siteData.slug}</span>
        <button
          type="button"
          onClick={onBackToStudio}
          className="inline-flex items-center gap-1.5 text-white hover:underline whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Studio</span>
        </button>
      </div>
      <div className="flex-1">
        <WebsiteRenderer
          website={siteData.website}
          socialLinks={siteData.socialLinks}
          isPublic={true}
          editable={false}
          onSubmitInquiry={async (payload) => {
            await submitPublicInquiryToFirestore(
              siteData.slug,
              siteData.ownerId,
              payload
            );
          }}
        />
      </div>
    </div>
  );
}
