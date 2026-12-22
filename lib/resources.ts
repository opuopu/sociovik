/**
 * Links shown on the Resources page. Add an entry and it appears; with none, the page shows
 * a short "nothing yet" note. No other file needs to change.
 */
export interface ResourceLink {
  title: string;
  /** One line about what the video or session covers. */
  description: string;
  /** Full https address. */
  url: string;
  /** For webinars: when it takes place, as an ISO date and time (for example 2027-01-15T11:00:00+05:30). */
  startsAt?: string;
}

export const VIDEO_TUTORIALS: ResourceLink[] = [];

export const WEBINARS: ResourceLink[] = [];

/** Where "Book a live training" goes. */
export const LIVE_TRAINING_HREF = '/request-demo';
