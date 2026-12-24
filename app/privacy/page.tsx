'use client';

import { LegalPage } from '@/components/legal/legal-page';
import { Button } from '@/components/ui/button';

const details = [
  { label: 'Service operator', value: 'Edworld Advertising Private Limited' },
  { label: 'Principal place of business', value: '1104, Tower 3J, Orris Aster Court, Narsinghpur, Sector 85, Gurugram, Haryana 122012, India' },
  { label: 'GSTIN', value: '06AAICE2238D1Z0' },
  { label: 'Privacy contact', value: 'privacy@sociovik.com' },
];

const sections = [
  {
    title: '1. What information do we collect?',
    content: 'We collect the name, email address and profile details you provide. When you use SocioVik, we process material such as prompts, drafts, media, generated content and scheduling details.\n\nWe also record usage logs, AI token consumption and technical details such as your IP address, device and browser. If you contact us, we receive the information you choose to share.',
  },
  {
    title: '2. Why do we use this information?',
    content: 'We use account details to provide access, process subscriptions and send service messages. We use content and scheduling details to carry out your instructions. We analyze usage patterns to improve the service and our AI features.\n\nWe do not sell personal data.',
  },
  {
    title: '3. Who can see workspace content?',
    content: 'Workspace access depends on the roles assigned to members and reviewers. Check the workspace and each person’s role before inviting them. If your employer or agency manages your workspace, contact its administrator about their use of your information.',
  },
  {
    title: '4. What happens when you connect a social account?',
    content: 'We store encrypted authorization tokens that let us publish on your behalf. We do not store your social network password. You can revoke access through Social Accounts.\n\nWhen you publish, the selected network receives your content and handles it under its own policies.',
  },
  {
    title: '5. How do AI features use your content?',
    content: 'Third-party AI providers may process your prompts and generated content to provide the requested output. Their own privacy terms may apply. We do not train our own models on your content without your explicit consent.\n\nAvoid including private customer records or confidential client information in prompts.',
  },
  {
    title: '6. Which providers support SocioVik?',
    content: 'We use Namecheap for hosting, Razorpay for payments and AI providers for content generation. We use database access rules to limit access to workspace data.\n\nWhere live chat is enabled and you allow it, tawk.to receives your messages, IP address, browser details and current page. It stores cookies in your browser. When you are signed in, we also share your name and email address with the chat service.',
  },
  {
    title: '7. What cookies do we use?',
    content: 'Necessary cookies and browser storage keep you signed in (sign-in session) and remember your cookie choice (sv_consent, kept for one year). They are always on.\n\nAnalytics cookies are used only if you allow them. They include those set through a Google Tag Manager container that a workspace administrator has added.\n\nSupport chat cookies are set by tawk.to, where live chat is enabled, only if you allow marketing and support chat.\n\nTo change your choice, select Cookie settings at the bottom of our public pages. Reload the page after turning analytics off. You can also delete stored cookies in your browser. Blocking necessary cookies may affect sign-in.',
  },
  {
    title: '8. Where is information processed?',
    content: 'Our hosting provider is Namecheap.',
  },
  {
    title: '9. How long do we keep information?',
    content: 'We keep account data while your account is active. After account deletion, we delete personal data within 30 days unless we must keep it by law or have a legitimate business reason to retain it.',
  },
  {
    title: '10. How can you exercise your rights?',
    content: 'Depending on where you live, you may be able to access, correct, delete or export your information. Email privacy@sociovik.com with your request and the email associated with your account. Do not send a password.\n\nSocioVik sets no general minimum age. Where the law requires parental or guardian consent, that consent must be obtained before the relevant data is processed.',
  },
  {
    title: '11. Questions or concerns',
    content: 'Write to privacy@sociovik.com about this policy or how we handle personal information.\n\nFor grievances, contact DEEPAK SINGH RAWAT, Grievance Officer, at legal@sociovik.com or write to him at our principal place of business listed above.',
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="SocioVik Privacy Policy"
      details={details}
      lead="This policy explains how we handle information when you visit SocioVik, create content, connect social accounts or ask us for help."
      sections={sections}
    >
      <div className="mt-12 border-t border-border pt-8">
        <Button size="lg" asChild>
          <a href="mailto:privacy@sociovik.com">Contact the Privacy Team</a>
        </Button>
      </div>
    </LegalPage>
  );
}
