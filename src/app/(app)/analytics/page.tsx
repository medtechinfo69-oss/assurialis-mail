import { Suspense } from 'react';
import { LoaderCircle } from 'lucide-react';
import { AnalyticsWorkspace } from '@/components/analytics/analytics-workspace';

export default function AnalyticsPage() {
  return (
    <Suspense
      fallback={
        <div className="campaign-loading">
          <LoaderCircle size={18} className="campaign-spin" /> Chargement des analyses…
        </div>
      }
    >
      <AnalyticsWorkspace />
    </Suspense>
  );
}
