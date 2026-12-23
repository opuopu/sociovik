import {
  BarChart3, Briefcase, Building2, CalendarDays, CheckCheck, FileText, GraduationCap, HeartHandshake,
  HeartPulse, Home, Images, Inbox, LineChart, Link2, Rss, Send, ShoppingBag, Sparkles, Store, Upload,
  UsersRound, type LucideIcon,
} from 'lucide-react';

export interface MarketingPage {
  slug: string;
  /** Name in menus and the footer. */
  label: string;
  /** One short line for menu cards. */
  text: string;
  icon: LucideIcon;
  color: string;
  title: string;
  intro: string;
  benefits: { title: string; text: string }[];
  /** Slugs of the SocioVik features this page relies on. */
  uses: string[];
}

export const PRODUCTS: MarketingPage[] = [
  {
    slug: 'publish-schedule', label: 'Publish & schedule', text: 'Plan posts and publish them on time',
    icon: Send, color: 'bg-pink-100 text-pink-700',
    title: 'Publish and schedule your social posts',
    intro: 'Write a post once, choose the accounts and pick a time. SocioVik keeps it on your calendar and publishes it.',
    benefits: [
      { title: 'One composer', text: 'Prepare a post for several connected accounts from the same screen.' },
      { title: 'Scheduled publishing', text: 'Set a date and time, or add the post to your queue.' },
      { title: 'Calendar view', text: 'See what is planned and move posts when plans change.' },
      { title: 'Bulk import', text: 'Bring in many posts at once instead of creating them one by one.' },
    ],
    uses: ['content-calendar', 'bulk-scheduling', 'media-library'],
  },
  {
    slug: 'social-inbox', label: 'Social inbox', text: 'Read and answer messages in one place',
    icon: Inbox, color: 'bg-sky-100 text-sky-700',
    title: 'A social inbox for your team',
    intro: 'Keep the conversations from your supported accounts together, so your team can follow up without switching tabs.',
    benefits: [
      { title: 'One place to look', text: 'Messages and comments from supported accounts are listed together.' },
      { title: 'Reply from SocioVik', text: 'Answer from the same workspace where you plan your posts.' },
      { title: 'Team access', text: 'Give the people who answer customers access to the workspace they need.' },
    ],
    uses: ['team-collaboration', 'approvals-teams'],
  },
  {
    slug: 'analytics-reports', label: 'Analytics & reports', text: 'See how posts perform and share it',
    icon: BarChart3, color: 'bg-blue-100 text-blue-700',
    title: 'Analytics and reports',
    intro: 'Look at how your posts are doing and turn the numbers into a report you can send.',
    benefits: [
      { title: 'Post performance', text: 'Compare published posts using the figures supported networks make available.' },
      { title: 'PDF reports', text: 'Save a report as a PDF to send to your team or client.' },
      { title: 'White label reports', text: 'Put your own branding on the reports you share.' },
    ],
    uses: ['social-media-analytics', 'white-label-reports'],
  },
  {
    slug: 'ai-content', label: 'AI content', text: 'Captions and images made with AI',
    icon: Sparkles, color: 'bg-orange-100 text-orange-700',
    title: 'AI captions and images',
    intro: 'Start from an idea and let AI draft the caption or create the image. You edit and decide what gets published.',
    benefits: [
      { title: 'Captions and post copy', text: 'Generate text in different tones and fit it to each platform.' },
      { title: 'Image generation', text: 'Create visuals for your posts from a short description.' },
      { title: 'Token balance', text: 'AI generation draws on the tokens in your account.' },
      { title: 'Saved for later', text: 'Keep the media you want to reuse in your library.' },
    ],
    uses: ['publish-schedule', 'media-library'],
  },
  {
    slug: 'approvals-teams', label: 'Approvals & teams', text: 'Review posts before they go out',
    icon: CheckCheck, color: 'bg-emerald-100 text-emerald-700',
    title: 'Approvals and teams',
    intro: 'Invite your team, give each person a role and review posts before they are published.',
    benefits: [
      { title: 'Review queue', text: 'Posts waiting for a decision are collected in one place.' },
      { title: 'Roles', text: 'Choose what each team member is able to do.' },
      { title: 'Comments', text: 'Discuss changes next to the post itself.' },
    ],
    uses: ['team-collaboration', 'client-approvals'],
  },
  {
    slug: 'client-agency-tools', label: 'Client & agency tools', text: 'Separate workspaces for each client',
    icon: Briefcase, color: 'bg-violet-100 text-violet-700',
    title: 'Tools for client and agency work',
    intro: 'Keep every client apart, with their own accounts, calendar, media and reports.',
    benefits: [
      { title: 'Client workspaces', text: 'Switch between clients without mixing their content.' },
      { title: 'Client approvals', text: 'Let clients review posts before publishing.' },
      { title: 'White label reports', text: 'Send reports with your branding.' },
      { title: 'Watermark', text: 'Add a watermark to images as you upload them.' },
    ],
    uses: ['client-approvals', 'white-label-reports', 'media-library'],
  },
];

export const SOLUTIONS: MarketingPage[] = [
  {
    slug: 'social-media-scheduling', label: 'Social media scheduling', text: 'Publish at the time you choose',
    icon: CalendarDays, color: 'bg-pink-100 text-pink-700',
    title: 'Social media scheduling',
    intro: 'Prepare your posts ahead of time and let SocioVik publish them on schedule.',
    benefits: [
      { title: 'Pick a date and time', text: 'Schedule each post for the moment you want it to go out.' },
      { title: 'Use a queue', text: 'Add posts to your posting times without choosing a slot every time.' },
      { title: 'Several accounts', text: 'Send one post to more than one connected account.' },
    ],
    uses: ['publish-schedule', 'ai-content'],
  },
  {
    slug: 'bulk-scheduling', label: 'Bulk scheduling', text: 'Import many posts at once',
    icon: Upload, color: 'bg-amber-100 text-amber-700',
    title: 'Bulk scheduling',
    intro: 'Plan a campaign or a whole month in one go by importing your posts together.',
    benefits: [
      { title: 'Spreadsheet import', text: 'Bring posts in from a CSV file.' },
      { title: 'Check before saving', text: 'Look over the imported posts and fix problems first.' },
      { title: 'Edit afterwards', text: 'Scheduled imports can still be changed on the calendar.' },
    ],
    uses: ['publish-schedule', 'approvals-teams'],
  },
  {
    slug: 'content-calendar', label: 'Content calendar', text: 'See your whole plan at a glance',
    icon: CalendarDays, color: 'bg-teal-100 text-teal-700',
    title: 'Content calendar',
    intro: 'One calendar for your scheduled posts, published posts and dated drafts.',
    benefits: [
      { title: 'Spot the gaps', text: 'See which days are full and which have nothing planned.' },
      { title: 'Change plans quickly', text: 'Open a post from the calendar to edit or reschedule it.' },
      { title: 'Shared view', text: 'Your team works from the same plan.' },
    ],
    uses: ['publish-schedule', 'approvals-teams'],
  },
  {
    slug: 'rss-automation', label: 'RSS automation', text: 'Turn feed items into posts',
    icon: Rss, color: 'bg-orange-100 text-orange-700',
    title: 'RSS automation',
    intro: 'Follow your blog or news feed and use new items as the starting point for posts.',
    benefits: [
      { title: 'Add your feeds', text: 'Save the RSS feeds you want to share from.' },
      { title: 'Less copying', text: 'Start a post from a feed item instead of copying the title and link by hand.' },
      { title: 'Stay in control', text: 'Edit the text and timing to suit each account.' },
    ],
    uses: ['publish-schedule', 'ai-content'],
  },
  {
    slug: 'link-shortening', label: 'Link shortening', text: 'Shorter links in your posts',
    icon: Link2, color: 'bg-cyan-100 text-cyan-700',
    title: 'Link shortening',
    intro: 'Turn on shortening while you write, and long web addresses are swapped for short ones when the post goes out.',
    benefits: [
      { title: 'Short links', text: 'Swap a long address for a short one.' },
      { title: 'Part of your workflow', text: 'No separate shortening service to open while writing.' },
      { title: 'Your choice per post', text: 'Turn shortening on or off for each post.' },
    ],
    uses: ['publish-schedule', 'analytics-reports'],
  },
  {
    slug: 'social-media-analytics', label: 'Social media analytics', text: 'Learn which posts work',
    icon: LineChart, color: 'bg-blue-100 text-blue-700',
    title: 'Social media analytics',
    intro: 'Follow the results of your published posts and use them to plan the next ones.',
    benefits: [
      { title: 'Post results', text: 'See the figures supported networks make available.' },
      { title: 'Compare', text: 'Find the posts and accounts that are doing better.' },
      { title: 'Share', text: 'Turn what you see into a PDF report.' },
    ],
    uses: ['analytics-reports'],
  },
  {
    slug: 'white-label-reports', label: 'White label reports', text: 'Reports with your own branding',
    icon: FileText, color: 'bg-indigo-100 text-indigo-700',
    title: 'White label reports',
    intro: 'Send clients a performance report that carries your brand.',
    benefits: [
      { title: 'Your branding', text: 'Add your own name and logo to reports.' },
      { title: 'PDF download', text: 'Save the report and send it any way you like.' },
      { title: 'Per client', text: 'Report on each client workspace separately.' },
    ],
    uses: ['analytics-reports', 'client-agency-tools'],
  },
  {
    slug: 'team-collaboration', label: 'Team collaboration', text: 'Work on content together',
    icon: UsersRound, color: 'bg-violet-100 text-violet-700',
    title: 'Team collaboration',
    intro: 'Bring writers, designers and managers into the same workspace.',
    benefits: [
      { title: 'Invite your team', text: 'Everyone signs in with their own account.' },
      { title: 'Roles', text: 'Decide who can create, approve and manage.' },
      { title: 'Comments', text: 'Keep feedback beside the post instead of in separate chats.' },
    ],
    uses: ['approvals-teams', 'social-inbox'],
  },
  {
    slug: 'client-approvals', label: 'Client approvals', text: 'Get a yes before you publish',
    icon: CheckCheck, color: 'bg-emerald-100 text-emerald-700',
    title: 'Client approvals',
    intro: 'Let clients look at posts and approve them or ask for changes before anything goes out.',
    benefits: [
      { title: 'Clear status', text: 'See which posts are waiting, approved or sent back.' },
      { title: 'Feedback in context', text: 'Changes are requested on the post they belong to.' },
      { title: 'Fewer mix-ups', text: 'Each client has a separate workspace.' },
    ],
    uses: ['approvals-teams', 'client-agency-tools'],
  },
  {
    slug: 'media-library', label: 'Media library', text: 'Keep images and videos together',
    icon: Images, color: 'bg-rose-100 text-rose-700',
    title: 'Media library',
    intro: 'Store the images and videos you use and pick them while you write.',
    benefits: [
      { title: 'Upload once', text: 'Reuse the same file in as many posts as you need.' },
      { title: 'Ready while composing', text: 'Choose media without leaving the composer.' },
      { title: 'Watermark', text: 'Add your watermark to images as you upload them.' },
    ],
    uses: ['publish-schedule', 'ai-content'],
  },
];

export const INDUSTRIES: MarketingPage[] = [
  {
    slug: 'agencies', label: 'Agencies', text: 'Manage many clients',
    icon: Briefcase, color: 'bg-violet-100 text-violet-700',
    title: 'Social media management for agencies',
    intro: 'Run several clients from one login while keeping their content, approvals and reports apart.',
    benefits: [
      { title: 'A workspace per client', text: 'Accounts, calendar and media stay separate.' },
      { title: 'Client sign-off', text: 'Collect approval before posts are published.' },
      { title: 'Branded reports', text: 'Send white label PDF reports.' },
    ],
    uses: ['client-agency-tools', 'client-approvals', 'white-label-reports'],
  },
  {
    slug: 'small-business', label: 'Small business', text: 'Stay active with less effort',
    icon: Store, color: 'bg-orange-100 text-orange-700',
    title: 'Social media for small businesses',
    intro: 'Plan your posts in one sitting and get back to running the business.',
    benefits: [
      { title: 'Plan ahead', text: 'Schedule posts for the days you will be busy.' },
      { title: 'Help with writing', text: 'Ask AI for a first draft of a caption.' },
      { title: 'One dashboard', text: 'Publish to your connected accounts from one place.' },
    ],
    uses: ['publish-schedule', 'ai-content', 'content-calendar'],
  },
  {
    slug: 'ecommerce', label: 'Ecommerce', text: 'Promote products and offers',
    icon: ShoppingBag, color: 'bg-pink-100 text-pink-700',
    title: 'Social media for ecommerce',
    intro: 'Keep new products, offers and restocks visible with a planned posting schedule.',
    benefits: [
      { title: 'Campaigns in bulk', text: 'Import a whole set of product posts together.' },
      { title: 'Product media', text: 'Keep photos in the library and reuse them.' },
      { title: 'Short links', text: 'Send people to product pages with tidy links.' },
    ],
    uses: ['bulk-scheduling', 'media-library', 'link-shortening'],
  },
  {
    slug: 'education', label: 'Education', text: 'Share news and events',
    icon: GraduationCap, color: 'bg-blue-100 text-blue-700',
    title: 'Social media for education',
    intro: 'Announce admissions, events and results on time, with a review step before anything is public.',
    benefits: [
      { title: 'Term planning', text: 'Put important dates on the content calendar early.' },
      { title: 'Review first', text: 'Have a second person approve posts.' },
      { title: 'News from your site', text: 'Start posts from your RSS feed.' },
    ],
    uses: ['content-calendar', 'approvals-teams', 'rss-automation'],
  },
  {
    slug: 'healthcare', label: 'Healthcare', text: 'Review before you publish',
    icon: HeartPulse, color: 'bg-rose-100 text-rose-700',
    title: 'Social media for healthcare',
    intro: 'Plan health information and clinic updates, and have the right person check them before they go out.',
    benefits: [
      { title: 'Approval step', text: 'Route posts to a reviewer before publishing.' },
      { title: 'Roles', text: 'Limit who is able to publish.' },
      { title: 'Planned updates', text: 'Schedule opening hours, camps and announcements ahead of time.' },
    ],
    uses: ['approvals-teams', 'social-media-scheduling', 'content-calendar'],
  },
  {
    slug: 'real-estate', label: 'Real estate', text: 'Keep listings in view',
    icon: Home, color: 'bg-teal-100 text-teal-700',
    title: 'Social media for real estate',
    intro: 'Share new listings, open days and project updates without posting by hand each time.',
    benefits: [
      { title: 'Listings in bulk', text: 'Import several listing posts at once.' },
      { title: 'Watermarked photos', text: 'Add your watermark to property images.' },
      { title: 'Follow-ups', text: 'Answer enquiries from the social inbox.' },
    ],
    uses: ['bulk-scheduling', 'media-library', 'social-inbox'],
  },
  {
    slug: 'nonprofit', label: 'Nonprofit', text: 'Tell your story regularly',
    icon: HeartHandshake, color: 'bg-emerald-100 text-emerald-700',
    title: 'Social media for nonprofits',
    intro: 'Share your work and campaigns steadily, even with a small team and volunteers.',
    benefits: [
      { title: 'Campaign calendar', text: 'Lay out drives and events in advance.' },
      { title: 'Volunteer access', text: 'Invite helpers with a role that suits them.' },
      { title: 'Results to share', text: 'Send a PDF report to supporters or your board.' },
    ],
    uses: ['content-calendar', 'team-collaboration', 'analytics-reports'],
  },
  {
    slug: 'enterprise-teams', label: 'Enterprise teams', text: 'Roles and approvals for larger teams',
    icon: Building2, color: 'bg-indigo-100 text-indigo-700',
    title: 'Social media for enterprise teams',
    intro: 'Organise brands and departments into workspaces, with clear roles and a review step.',
    benefits: [
      { title: 'Workspaces', text: 'Separate each brand or department.' },
      { title: 'Roles and approvals', text: 'Control who drafts, reviews and publishes.' },
      { title: 'Reporting', text: 'Produce reports for each workspace.' },
    ],
    uses: ['approvals-teams', 'team-collaboration', 'analytics-reports'],
  },
];

export const SOLUTION_GROUPS = [
  { title: 'Plan and publish', slugs: ['social-media-scheduling', 'bulk-scheduling', 'content-calendar', 'rss-automation', 'link-shortening'] },
  { title: 'Measure', slugs: ['social-media-analytics', 'white-label-reports'] },
  { title: 'Work together', slugs: ['team-collaboration', 'client-approvals', 'media-library'] },
].map((group) => ({ title: group.title, pages: group.slugs.map((slug) => SOLUTIONS.find((page) => page.slug === slug)!) }));

/** Everything served under /features. */
export const FEATURE_PAGES = [...PRODUCTS, ...SOLUTIONS];

export const featureHref = (page: MarketingPage) => `/features/${page.slug}`;
export const industryHref = (page: MarketingPage) => `/industries/${page.slug}`;
