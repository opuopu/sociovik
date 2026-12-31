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
    title: '5. How do we handle Google user data (YouTube and Google sign-in)?',
    content: 'What we access. If you sign in with Google, we receive your name, email address and profile picture. If you connect a YouTube channel, we access your channel ID, name, picture and public counts (subscribers, views, videos), and the IDs, titles and view, like and comment counts of videos you publish through SocioVik. We request only two YouTube permissions: youtube.upload (to upload the videos and thumbnails you choose) and youtube.readonly (to show your channel and video statistics).\n\nHow we use it. We use Google user data only to provide the features you use: signing you in, uploading and scheduling your videos on your own channel, and showing your channel and video statistics in SocioVik. We do not use it for advertising, to build user profiles, or to determine credit-worthiness, and we do not use it to train AI or machine learning models.\n\nSharing. We do not sell Google user data or transfer it to advertising platforms, data brokers or information resellers. We do not send Google user data to AI providers. It is shared only with Google (to carry out the actions you request on YouTube) and with the infrastructure providers that host our service and database, who process it on our behalf. Our staff do not read your Google user data unless you ask us for support, it is needed for security or abuse investigations, or the law requires it.\n\nProtection. Data is sent over HTTPS (TLS). Google access and refresh tokens are encrypted with AES-256-GCM before they are stored, the database is encrypted at rest, and database access rules limit each workspace to its own data.\n\nRetention and deletion. We keep YouTube data while the channel is connected. When you disconnect a channel in Social Accounts, its Google tokens are deleted at once, and the remaining YouTube data is deleted within 30 days or when you delete your account. You can also revoke SocioVik\u2019s access at any time at https://myaccount.google.com/permissions, and you can ask us to delete your data by emailing privacy@sociovik.com.\n\nLimited Use. SocioVik\u2019s use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. SocioVik uses YouTube API Services; by connecting YouTube you also agree to the YouTube Terms of Service (https://www.youtube.com/t/terms), and Google\u2019s Privacy Policy (https://policies.google.com/privacy) applies to Google\u2019s handling of your data.',
  },
  {
    title: '6. How do AI features use your content?',
    content: 'Third-party AI providers may process your prompts and generated content to provide the requested output. Their own privacy terms may apply. We do not train our own models on your content without your explicit consent.\n\nAvoid including private customer records or confidential client information in prompts.',
  },
  {
    title: '7. Which providers support SocioVik?',
    content: 'We use Namecheap for hosting, Razorpay for payments and AI providers for content generation. We use database access rules to limit access to workspace data.\n\nWhere live chat is enabled and you allow it, tawk.to receives your messages, IP address, browser details and current page. It stores cookies in your browser. When you are signed in, we also share your name and email address with the chat service.',
  },
  {
    title: '8. What cookies do we use?',
    content: 'Necessary cookies and browser storage keep you signed in (sign-in session) and remember your cookie choice (sv_consent, kept for one year). They are always on.\n\nAnalytics cookies are used only if you allow them. They include those set through a Google Tag Manager container that a workspace administrator has added.\n\nSupport chat cookies are set by tawk.to, where live chat is enabled, only if you allow marketing and support chat.\n\nTo change your choice, select Cookie settings at the bottom of our public pages. Reload the page after turning analytics off. You can also delete stored cookies in your browser. Blocking necessary cookies may affect sign-in.',
  },
  {
    title: '9. Where is information processed?',
    content: 'Our hosting provider is Namecheap.',
  },
  {
    title: '10. How long do we keep information?',
    content: 'We keep account data while your account is active. After account deletion, we delete personal data within 30 days unless we must keep it by law or have a legitimate business reason to retain it.',
  },
  {
    title: '11. How can you exercise your rights?',
    content: 'Depending on where you live, you may be able to access, correct, delete or export your information. Email privacy@sociovik.com with your request and the email associated with your account. Do not send a password.\n\nSocioVik sets no general minimum age. Where the law requires parental or guardian consent, that consent must be obtained before the relevant data is processed.',
  },
  {
    title: '12. Questions or concerns',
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
