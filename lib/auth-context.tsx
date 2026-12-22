'use client';

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, UserProfile } from './supabase';
import { logger } from './logger';
import type { AalState } from './mfa';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  /** True until the session is known. The profile can arrive later: see profileSettledFor. */
  loading: boolean;
  /** The user whose profile fetch has finished, whether or not it succeeded. */
  profileSettledFor: string | null;
  profileFailed: boolean;
  /** Assurance level of this session (two-factor). Null if it could not be read. */
  aal: AalState | null;
  /** The user whose assurance level has been read. */
  aalSettledFor: string | null;
  /** Reads the assurance level again, e.g. after a code was verified. */
  refreshAal: () => Promise<AalState | null>;
  signOut: () => Promise<void>;
  /** Resolves to false if the profile could not be read. */
  refreshProfile: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  profile: null,
  loading: true,
  profileSettledFor: null,
  profileFailed: false,
  aal: null,
  aalSettledFor: null,
  refreshAal: async () => null,
  signOut: async () => {},
  refreshProfile: async () => false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileSettledFor, setProfileSettledFor] = useState<string | null>(null);
  const [profileFailed, setProfileFailed] = useState(false);
  const [aal, setAal] = useState<AalState | null>(null);
  const [aalSettledFor, setAalSettledFor] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);

  const applySession = (next: Session | null) => {
    userIdRef.current = next?.user.id ?? null;
    setSession(next);
    setUser(next?.user ?? null);
  };

  const readProfile = async (userId: string): Promise<{ data: UserProfile | null; failed: boolean }> => {
    try {
      const { data, error } = await supabase
        .from('users_profile')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      return { data: error ? null : data, failed: !!error };
    } catch {
      return { data: null, failed: true };
    }
  };

  const fetchProfile = async (userId: string): Promise<boolean> => {
    const { data, failed } = await readProfile(userId);
    if (userIdRef.current !== userId) return false; // another user signed in, or this one left
    setProfile(data);
    setProfileFailed(failed);
    setProfileSettledFor(userId);

    // Check and reset tokens if needed (daily for free, monthly for paid)
    if (data) {
      supabase.rpc('check_and_reset_tokens', { p_user_id: userId })
        .then(({ data: resetResult, error: resetErr }) => {
          if (resetErr) {
            // Token reset check failed — non-critical
          } else if (resetResult?.reset) {
            // Re-fetch profile to get fresh token count
            supabase.from('users_profile').select('*').eq('id', userId).maybeSingle()
              .then(({ data: fresh }) => { if (fresh && userIdRef.current === userId) setProfile(fresh); });
          }
        });
    }
    return !failed;
  };

  const readAal = async (userId: string): Promise<AalState | null> => {
    let next: AalState | null = null;
    try {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) logger.error('Auth', 'assurance level could not be read', error.code ?? error.status);
      else next = { currentLevel: data.currentLevel, nextLevel: data.nextLevel };
    } catch {
      next = null;
    }
    if (userIdRef.current !== userId) return null;
    setAal(next);
    setAalSettledFor(userId);
    return next;
  };

  const refreshAal = async () => (userIdRef.current ? readAal(userIdRef.current) : null);

  const refreshProfile = async () => (user ? fetchProfile(user.id) : false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) logger.error('Auth', 'getSession error', error.message);
      applySession(session);
      if (session?.user) {
        fetchProfile(session.user.id);
        readAal(session.user.id);
      }
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      applySession(session);
      if (session?.user) {
        const userId = session.user.id;
        (async () => {
          await fetchProfile(userId);
        })();
        // Run after this callback returns: auth calls made inside it can wait on its own lock.
        setTimeout(() => { readAal(userId); }, 0);
      } else {
        setAal(null);
        setAalSettledFor(null);
        setProfile(null);
        setProfileFailed(false);
        setProfileSettledFor(null);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <AuthContext.Provider value={{ user, session, profile, loading, profileSettledFor, profileFailed, aal, aalSettledFor, refreshAal, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
