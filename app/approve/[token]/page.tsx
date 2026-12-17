import type { Metadata } from 'next';
import SharedApproval from './shared-approval';

// The URL holds the access token: keep it out of search results and referrers.
export const metadata: Metadata = {
  title: 'Content review',
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
};

export default function SharedApprovalPage({ params }: { params: { token: string } }) {
  return <SharedApproval token={params.token} />;
}
