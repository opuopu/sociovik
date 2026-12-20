import {
  BarChart3, FolderOpen, Layers, LayoutDashboard, MessageSquare, Send, PenLine,
  type LucideIcon,
} from 'lucide-react';
import type { WorkspaceRole } from '@/lib/workspace-context';

export interface NavItem {
  href: string;
  label: string;
  /** Another route that this item also stands for. */
  also?: string;
}

/** A group with one item is shown as a plain link, without a heading. */
export interface NavGroup {
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

const DASHBOARD: NavGroup = {
  label: 'Overview',
  icon: LayoutDashboard,
  items: [{ href: '/dashboard', label: 'Dashboard' }],
};

const INSIGHTS: NavGroup = {
  label: 'Insights',
  icon: BarChart3,
  items: [
    { href: '/dashboard/analytics', label: 'Analytics' },
    { href: '/dashboard/reports',   label: 'Reports' },
  ],
};

const PUBLISHING: NavGroup = {
  label: 'Publishing',
  icon: Send,
  items: [
    { href: '/dashboard/schedule',  label: 'Calendar' },
    { href: '/dashboard/publish',   label: 'Publish hub' },
    { href: '/dashboard/approvals', label: 'Approvals', also: '/dashboard/collaboration/approvals' },
  ],
};

const ENGAGEMENT: NavGroup = {
  label: 'Engagement',
  icon: MessageSquare,
  items: [
    { href: '/dashboard/inbox',   label: 'Unified inbox' },
    { href: '/dashboard/reviews', label: 'Review center' },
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
      { href: '/admin/ai-settings', label: 'AI Studio' },
    ],
  },
  {
    label: 'Content',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/projects', label: 'Projects' },
      { href: '/dashboard/schedule', label: 'Calendar' },
      { href: '/dashboard/library',  label: 'Content' },
      { href: '/dashboard/accounts', label: 'Social accounts' },
      { href: '/dashboard/publish',  label: 'Publish hub' },
    ],
  },
  INSIGHTS,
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
      { href: '/dashboard/library',  label: 'Content' },
      { href: '/dashboard/media',    label: 'Media library' },
    ],
  },
  PUBLISHING,
  ENGAGEMENT,
  INSIGHTS,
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
      { href: '/dashboard/library',  label: 'Content' },
    ],
  },
  PUBLISHING,
  ENGAGEMENT,
  INSIGHTS,
];

const NAV_CONTENT_CREATOR: NavGroup[] = [
  DASHBOARD,
  {
    label: 'AI Engine',
    icon: PenLine,
    items: [
      { href: '/dashboard/generate', label: 'AI Studio' },
      { href: '/dashboard/library',  label: 'Content' },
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
      { href: '/dashboard/media',                   label: 'Media library' },
      { href: '/dashboard/collaboration/approvals', label: 'Client links' },
      { href: '/dashboard/inbox',                   label: 'Inbox' },
    ],
  },
];

const NAV_CLIENT: NavGroup[] = [
  DASHBOARD,
  {
    label: 'My content',
    icon: FolderOpen,
    items: [
      { href: '/dashboard/accounts',  label: 'Accounts' },
      { href: '/dashboard/approvals', label: 'Approvals' },
    ],
  },
];

/** While the role is loading or unknown, only the link that every role has is shown. */
const NAV_UNKNOWN: NavGroup[] = [DASHBOARD];

export function getNavGroups(role: WorkspaceRole | null): NavGroup[] {
  switch (role) {
    case 'master_admin':    return NAV_MASTER_ADMIN;
    case 'admin':           return NAV_ADMIN;
    case 'manager':         return NAV_MANAGER;
    case 'content_creator': return NAV_CONTENT_CREATOR;
    case 'client':          return NAV_CLIENT;
    default:                return NAV_UNKNOWN;
  }
}

/** Which links the top bar shows. An unknown role gets none of them. */
export function getTopBarLinks(role: WorkspaceRole | null) {
  return {
    notifications:     role !== null && role !== 'master_admin' && role !== 'client',
    billing:           role !== null && role !== 'client',
    createPost:        role !== null && role !== 'client',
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
