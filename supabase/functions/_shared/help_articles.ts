// Help articles for the Resources page and the support assistant. Shared by the app and the server,
// so keep this file free of imports.
export type HelpArea = 'accounts' | 'compose' | 'calendar' | 'queue' | 'analytics' | 'inbox' | 'team' | 'billing';

export interface HelpArticle {
  id: string;
  area: HelpArea;
  title: string;
  summary: string;
  steps: string[];
  /** Where in the app to do it. */
  href?: string;
}

export const HELP_AREAS: { id: HelpArea; label: string }[] = [
  { id: 'accounts', label: 'Social accounts' },
  { id: 'compose', label: 'Create posts' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'queue', label: 'Queues' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'team', label: 'Team and approvals' },
  { id: 'billing', label: 'Billing and tokens' },
];

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'connect-account', area: 'accounts', title: 'Connect a social account',
    summary: 'Link a profile or page so you can publish to it.', href: '/dashboard/accounts',
    steps: [
      'Open Social accounts.',
      'Pick the network you want to add and follow the sign-in window.',
      'Allow the permissions it asks for. They are needed to publish and read replies.',
      'When you return, the account shows in the list. Check that its status says connected.',
    ],
  },
  {
    id: 'reconnect-account', area: 'accounts', title: 'Fix an account that needs to be reconnected',
    summary: 'Networks end a sign-in from time to time. Reconnecting takes a minute.', href: '/dashboard/accounts',
    steps: [
      'Open Social accounts and find the account with a warning.',
      'Choose Reconnect and sign in to the network again.',
      'Use the same profile as before, so scheduled posts keep their account.',
    ],
  },
  {
    id: 'share-account', area: 'accounts', title: 'Decide who can use an account',
    summary: 'An account is private to you, or shared with chosen team members.', href: '/dashboard/accounts',
    steps: [
      'Open Social accounts and open the account.',
      'Choose who may use it. Members only see accounts that were given to them.',
      'Use brands to group the accounts of one client together.',
    ],
  },
  {
    id: 'create-post', area: 'compose', title: 'Write and schedule a post',
    summary: 'One post for several accounts, with its own text for each network if you want.', href: '/dashboard/publish/compose',
    steps: [
      'Choose Create post at the top of the page.',
      'Pick one or more accounts.',
      'Write the text and add images or video from your computer or the media library.',
      'Choose Schedule, pick the date and time, and confirm. Choose Publish now to send it straight away.',
      'To keep it for later, save it as a draft.',
    ],
  },
  {
    id: 'bulk-import', area: 'compose', title: 'Import many posts from a file',
    summary: 'Upload a CSV and get a post for every row.', href: '/dashboard/publish/import',
    steps: [
      'Open Publish hub, then Bulk import.',
      'Download the sample file and fill it in: one row for each post.',
      'Upload the file and fix any row that is marked with an error.',
      'Confirm to create the posts. They are scheduled for the times in your file.',
    ],
  },
  {
    id: 'ai-studio', area: 'compose', title: 'Draft with AI Studio',
    summary: 'Get a first version of a caption or image, then edit it.', href: '/dashboard/generate',
    steps: [
      'Open AI Studio and describe what the post is about.',
      'Choose the network and the tone.',
      'Generate, read the result and edit it. Each generation uses tokens from your balance.',
      'Send the result to a draft or straight into a new post.',
    ],
  },
  {
    id: 'calendar-view', area: 'calendar', title: 'See and move scheduled posts',
    summary: 'The calendar shows every post by day, week or month.', href: '/dashboard/schedule',
    steps: [
      'Open Calendar and choose day, week or month.',
      'Open a post to read or change it.',
      'Drag a post to another day to move it. Past dates cannot be used.',
      'Use the filters to show one account or one status only.',
    ],
  },
  {
    id: 'failed-posts', area: 'calendar', title: 'Find out why a post failed',
    summary: 'A failed post keeps its text and shows the reason from the network.', href: '/dashboard/publish/failed',
    steps: [
      'Open Publish hub, then Failed.',
      'Read the reason next to the post. Most are expired sign-ins or media a network does not accept.',
      'Fix the cause, for example reconnect the account, then retry the post.',
    ],
  },
  {
    id: 'queue-setup', area: 'queue', title: 'Set up a posting queue',
    summary: 'A queue gives each new post the next free time slot, so you do not pick times by hand.', href: '/dashboard/setup/queue-templates',
    steps: [
      'Open Setup, then Queue templates.',
      'Create a template: choose the weekdays and the times of day. Times use the workspace time zone.',
      'Assign the template to the accounts that should use it.',
      'In Create post, choose Add to queue. The post takes the next free slot.',
    ],
  },
  {
    id: 'queue-manage', area: 'queue', title: 'Reorder or empty a queue',
    summary: 'See what is waiting and in what order.', href: '/dashboard/publish/queue',
    steps: [
      'Open Publish hub, then Queue.',
      'Choose a queue on the left to see its posts and slots.',
      'Move a post to another slot, or remove it to return it to drafts.',
    ],
  },
  {
    id: 'analytics-read', area: 'analytics', title: 'Read your analytics',
    summary: 'See how posts and accounts perform over a period.', href: '/dashboard/analytics',
    steps: [
      'Open Analytics and choose a date range.',
      'Pick an account, or all accounts.',
      'Look at the totals first, then at the posts that did best.',
      'Some networks do not share every number. Those are shown as not available.',
    ],
  },
  {
    id: 'reports', area: 'analytics', title: 'Make a report for a client',
    summary: 'Turn the numbers into a file you can send.', href: '/dashboard/reports',
    steps: [
      'Open Reports.',
      'Choose the client or accounts and the date range.',
      'Create the report and download it.',
    ],
  },
  {
    id: 'inbox-reply', area: 'inbox', title: 'Reply to comments and messages',
    summary: 'Comments and messages from your connected accounts arrive in one place.', href: '/dashboard/inbox',
    steps: [
      'Open Unified inbox. New items are at the top.',
      'Open an item to read the conversation.',
      'Type your reply and send it. It is posted on the network under your account name.',
      'Mark the item as done when you finish with it.',
    ],
  },
  {
    id: 'reviews', area: 'inbox', title: 'Answer reviews',
    summary: 'Read the reviews your business gets and reply from the app.', href: '/dashboard/reviews',
    steps: [
      'Open Review center.',
      'Pick a review that has no reply yet.',
      'Write your answer and send it.',
    ],
  },
  {
    id: 'invite-member', area: 'team', title: 'Invite a team member',
    summary: 'Give someone a role and the accounts they may use.', href: '/dashboard/team',
    steps: [
      'Open Team and choose Invite.',
      'Enter the email address and choose a role: admin, manager, content creator or client.',
      'Choose the accounts they may use. Members only see accounts that were given to them.',
      'Send the invite. They get an email with a link to join.',
    ],
  },
  {
    id: 'approvals', area: 'team', title: 'Approve posts before they go out',
    summary: 'Let a client or manager check posts first.', href: '/dashboard/approvals',
    steps: [
      'Create the post and send it for approval.',
      'The approver gets a notice and opens Approvals.',
      'They approve it, or ask for changes with a comment.',
      'An approved post goes out at its scheduled time.',
    ],
  },
  {
    id: 'client-link', area: 'team', title: 'Share a post with a client by link',
    summary: 'The client does not need an account to look at the post.', href: '/dashboard/collaboration/approvals',
    steps: [
      'Open the post you want checked and create a client link.',
      'Copy the link and send it to the client.',
      'Their answer shows up in Approvals.',
    ],
  },
  {
    id: 'tokens', area: 'billing', title: 'How tokens work',
    summary: 'AI features use tokens. The bar at the top shows what is left.', href: '/billing',
    steps: [
      'Each AI action takes tokens from your balance.',
      'The top bar shows tokens left out of your plan total. Select it to open billing.',
      'When the balance is low, move to a bigger plan.',
    ],
  },
  {
    id: 'change-plan', area: 'billing', title: 'Change your plan or see invoices',
    summary: 'Only the person who bought the subscription sees billing.', href: '/billing',
    steps: [
      'Open the account menu at the top right and choose Billing.',
      'Compare the plans under Available plans and choose one.',
      'Pay on the secure payment page.',
      'Your payments are listed under billing history.',
      'Each payment has a tax invoice under Invoices. Select Download PDF to save it. It is also sent to you by email.',
    ],
  },
];

/** Articles that match every word typed. Empty text gives all of them. */
export function searchArticles(articles: HelpArticle[], text: string): HelpArticle[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return articles;
  return articles.filter((a) => {
    const hay = `${a.title} ${a.summary} ${a.steps.join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
