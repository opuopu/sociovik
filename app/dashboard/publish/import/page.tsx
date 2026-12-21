import { PageContainer } from '@/components/ux/page-container';
import { PageHeader } from '@/components/ux/page-header';
import { ImportFlow } from '@/components/publish/import/import-flow';

// The publish layout already requires create_content for every page under /dashboard/publish.
export default function ImportPostsPage() {
  return (
    <PageContainer className="animate-fade-up">
      <PageHeader
        title="Import posts"
        description="Upload a CSV file to schedule many posts at once, or save them as drafts. Nothing is published right away."
      />
      <ImportFlow />
    </PageContainer>
  );
}
