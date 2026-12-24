import {
  BarChart3, FolderOpen, Layers, LayoutDashboard, MessageSquare, Send, PenLine, SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import type { WorkspaceRole, Permission } from '@/lib/workspace-context';

export interface NavItem {
  href: string;
  label: string;
  /** Another route that this item also stands for. */
  also?: string;
  /** The item is hidden without this permission. */
  require?: Permission;
}

/** A group with one item is shown as a plain link, without a heading. */
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

const POST_PAGES: NavItem[] = [
  { href: '/dashboard/publish/posts',  label: 'All posts', require: 'create_content' },
  { href: '/dashboard/publish/import', label: 'Bulk import', require: 'create_content' },
];

const DASHBOARD: NavGroup = {
  label: 'Overview',
  icon: LayoutDashboard,
  items: [
    { href: '/dashboard', label: 'Dashboard' },
    { href: '/dashboard/resources', label: 'Resources' },
  ],
};

const INSIGHTS: NavGroup = {
  label: 'Insights',
  icon: BarChart3,
  items: [
    { href: '/dashboard/analytics', label: 'Analytics', require: 'view_analytics' },
    { href: '/dashboard/reports',   label: 'Reports', require: 'view_reports' },
  ],
};

const PUBLISHING: NavGroup = {
  label: 'Publishing',
  icon: Send,
  items: [
    { href: '/dashboard/schedule',  label: 'Calendar' },
    { href: '/dashboard/publish',   label: 'Publish hub', require: 'create_content' },
    ...POST_PAGES,
    { href: '/dashboard/feeds',     label: 'RSS feeds', require: 'create_content' },
    { href: '/dashboard/approvals', label: 'Approvals', also: '/dashboard/collaboration/approvals' },
  ],
};

const ENGAGEMENT: NavGroup = {
  label: 'Engagement',
  icon: MessageSquare,
  items: [
    { href: '/dashboard/inbox',   label: 'Unified inbox', require: 'view_inbox' },
    { href: '/dashboard/reviews', label: 'Review center' },
  ],
};

const SETUP: NavGroup = {
  label: 'Setup',
  icon: SlidersHorizontal,
  items: [
    { href: '/dashboard/setup/queue-templates', label: 'Queue templates' },
    { href: '/dashboard/setup/custom-fields',   label: 'Custom fields', also: '/dashboard/setup/mention-groups' },
    { href: '/dashboard/setup/tags',            label: 'Post tags' },
  ],
};

const NAV_MASTER_ADMIN: NavGroup[] = [
  DASHBOARD,
  {
    label: 'Platform',
    icon: Layers,
    items: [
      { href: '/admin/workspaces',  label: 'Workspaces' },
      { href: '/admin/users',       label: 'Users' },
      { href: '/admin/messages',    label: 'Messages' },
      { href: '/admin/feature-requests', label: 'Feature requests' },
      { href: '/admin/demo-requests', label: 'Demo requests' },
      { href: '/admin/ai-settings', label: 'AI Studio' },
    ],
  },
  {
    label: 'Content',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/projects', label: 'Projects' },
      { href: '/dashboard/schedule', label: 'Calendar' },
      { href: '/dashboard/library',  label: 'Content', require: 'view_library' },
      { href: '/dashboard/accounts', label: 'Social accounts' },
      { href: '/dashboard/publish',  label: 'Publish hub', require: 'create_content' },
      ...POST_PAGES,
    ],
  },
  INSIGHTS,
  SETUP,
];

const NAV_ADMIN: NavGroup[] = [
  DASHBOARD,
  {
    label: 'Workspace',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/accounts',            label: 'Social accounts' },
      { href: '/dashboard/clients',             label: 'Clients' },
      { href: '/dashboard/team',                label: 'Team' },
      { href: '/dashboard/projects',            label: 'Projects' },
      { href: '/dashboard/collaboration/tasks', label: 'Tasks' },
      { href: '/dashboard/collaboration',       label: 'Activity' },
    ],
  },
  {
    label: 'AI Engine',
    icon: PenLine,
    items: [
      { href: '/dashboard/generate', label: 'AI Studio' },
      { href: '/dashboard/library',  label: 'Content', require: 'view_library' },
      { href: '/dashboard/media',    label: 'Media library' },
    ],
  },
  PUBLISHING,
  ENGAGEMENT,
  INSIGHTS,
  SETUP,
];

const NAV_MANAGER: NavGroup[] = [
  DASHBOARD,
  {
    label: 'Workspace',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/accounts',            label: 'Social accounts' },
      { href: '/dashboard/clients',             label: 'Clients' },
      { href: '/dashboard/projects',            label: 'Projects' },
      { href: '/dashboard/collaboration/tasks', label: 'Tasks' },
      { href: '/dashboard/collaboration',       label: 'Activity' },
    ],
  },
  {
    label: 'AI Engine',
    icon: PenLine,
    items: [
      { href: '/dashboard/generate', label: 'AI Studio' },
      { href: '/dashboard/library',  label: 'Content', require: 'view_library' },
      { href: '/dashboard/media',    label: 'Media library', require: 'upload_media' },
    ],
  },
  PUBLISHING,
  ENGAGEMENT,
  INSIGHTS,
  SETUP,
];

const NAV_CONTENT_CREATOR: NavGroup[] = [
  DASHBOARD,
  {
    label: 'AI Engine',
    icon: PenLine,
    items: [
      { href: '/dashboard/generate', label: 'AI Studio' },
      { href: '/dashboard/library',  label: 'Content', require: 'view_library' },
      { href: '/dashboard/drafts',   label: 'Drafts' },
      { href: '/dashboard/history',  label: 'History' },
    ],
  },
  {
    label: 'Work',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/projects',                label: 'Projects' },
      { href: '/dashboard/schedule',                label: 'Calendar' },
      ...POST_PAGES,
      { href: '/dashboard/media',                   label: 'Media library' },
      { href: '/dashboard/collaboration/approvals', label: 'Client links' },
      { href: '/dashboard/inbox',                   label: 'Inbox', require: 'view_inbox' },
    ],
  },
  INSIGHTS,
];

const NAV_CLIENT: NavGroup[] = [
  DASHBOARD,
  {
    label: 'My content',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/accounts',  label: 'Accounts' },
      { href: '/dashboard/approvals', label: 'Approvals', require: 'approve_content' },
      { href: '/dashboard/inbox',     label: 'Inbox', require: 'view_inbox' },
      { href: '/dashboard/library',   label: 'Content', require: 'view_library' },
      // Only a client who may publish works with media files.
      { href: '/dashboard/media',     label: 'Media library', require: 'upload_media' },
      { href: '/dashboard/publish',   label: 'Publish hub', require: 'create_content' },
      ...POST_PAGES,
    ],
  },
  INSIGHTS,
];

/** While the role is loading or unknown, only the link that every role has is shown. */
const NAV_UNKNOWN: NavGroup[] = [DASHBOARD];

function groupsFor(role: WorkspaceRole | null): NavGroup[] {
  switch (role) {
    case 'master_admin':    return NAV_MASTER_ADMIN;
    case 'admin':           return NAV_ADMIN;
    case 'manager':         return NAV_MANAGER;
    case 'content_creator': return NAV_CONTENT_CREATOR;
    case 'client':          return NAV_CLIENT;
    default:                return NAV_UNKNOWN;
  }
}

/** With `access`, items that the member's options do not allow are left out, and so are empty groups. */
export function getNavGroups(role: WorkspaceRole | null, can?: (action: Permission) => boolean): NavGroup[] {
  const groups = groupsFor(role);
  if (!can) return groups;
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.require || can(i.require)) }))
    .filter((g) => g.items.length > 0);
}

export interface TopBarAccess {
  /** The person who bought the subscription. */
  isOwner: boolean;
  /** The user belongs to no workspace, so there is nobody else to hide billing from. */
  noWorkspace?: boolean;
  /** The member may create posts (canDo('create_content')). */
  canCreate: boolean;
  /** A client who writes or approves posts, or connects accounts, gets news about them. */
  getsNews?: boolean;
}

/** Which links the top bar shows. An unknown role gets none of them. */
export function getTopBarLinks(role: WorkspaceRole | null, access: TopBarAccess) {
  return {
    notifications:     role !== null && (role !== 'client' || access.getsNews === true),
    billing:           access.noWorkspace === true || (role !== null && access.isOwner),
    createPost:        role !== null && access.canCreate,
    workspaceSettings: role === 'admin' || role === 'master_admin',
  };
}

interface ActiveItem {
  group: string;
  href: string;
}

/** The item for the current page. The closest match wins, so only one is ever marked. */
export function findActive(groups: NavGroup[], pathname: string): ActiveItem | null {
  let best: ActiveItem | null = null;
  let bestLength = 0;
  for (const group of groups) {
    for (const item of group.items) {
      for (const route of item.also ? [item.href, item.also] : [item.href]) {
        const matches = pathname === route || (route !== '/dashboard' && pathname.startsWith(route));
        if (matches && route.length > bestLength) {
          best = { group: group.label, href: item.href };
          bestLength = route.length;
        }
      }
    }
  }
  return best;
}
