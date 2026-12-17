'use client';

import { useEffect, useState } from 'react';
import { callEdge } from './social';

export const EMAIL_NOT_CONNECTED = 'Email is not connected yet';

// True only when the server says that email can be sent. Stays false while loading and on any error.
export function useEmailConnected(): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let active = true;
    callEdge<{ connected?: boolean }>('send-email', { action: 'status' }).then((res) => {
      if (active) setConnected(!res.error && res.connected === true);
    });
    return () => { active = false; };
  }, []);
  return connected;
}

// Emails a saved invitation. Returns an error text, or null when it was sent.
export async function emailInvitation(invitationId: string, token: string): Promise<string | null> {
  const res = await callEdge('send-email', { action: 'invitation', invitationId, token });
  return res.error ?? null;
}

export interface CampaignSendResult {
  sent: number;
  failed: number;
  ended: 'done' | 'stopped' | 'limit' | 'refused' | 'time';
}

export function sendReviewCampaign(campaignId: string) {
  return callEdge<CampaignSendResult>('send-email', { action: 'campaign', campaignId });
}
