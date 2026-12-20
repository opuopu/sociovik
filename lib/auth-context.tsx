'use client';

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, UserProfile } from './supabase';
import { logger } from './logger';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  /** True until the session is known. The profile can arrive later: see profileSettledFor. */
  loading: boolean;
  /** The user whose profile fetch has finished, whether or not it succeeded. */
  profileSettledFor: string | null;
  profileFailed: boolean;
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

  const refreshProfile = async () => (user ? fetchProfile(user.id) : false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) logger.error('Auth', 'getSession error', error.message);
      applySession(session);
      if (session?.user) fetchProfile(session.user.id);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      applySession(session);
      if (session?.user) {
        (async () => {
          await fetchProfile(session.user.id);
        })();
      } else {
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
    <AuthContext.Provider value={{ user, session, profile, loading, profileSettledFor, profileFailed, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
