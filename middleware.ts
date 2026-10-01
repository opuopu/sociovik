import { NextResponse, type NextRequest } from 'next/server';

// Auth protection is handled client-side in each protected layout
// (dashboard, admin, settings, billing) via useAuth() + useEffect redirect.
// The Supabase JS client stores sessions in localStorage, not cookies,
// so server-side middleware cannot access the session.
export async function middleware(_req: NextRequest) {
  return NextResponse.next();
}

export const config = {
  matcher: [],
};
