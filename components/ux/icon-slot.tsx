import * as React from 'react';
import type { LucideIcon } from 'lucide-react';

export type IconProp = LucideIcon | React.ReactElement;

/** Draws an icon given either as a component (icon={Users}) or as an element. */
export function IconSlot({ icon, className }: { icon: IconProp; className?: string }) {
  if (React.isValidElement(icon)) return icon;
  const Icon = icon as LucideIcon;
  return <Icon className={className} aria-hidden="true" />;
}
