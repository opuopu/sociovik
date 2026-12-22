import { NextResponse } from 'next/server';
import { ASK_SCOPES, oauthIssuer } from '@/lib/mcp-oauth-ask';

// Tells apps how to sign people in to the SocioVik MCP server (RFC 8414, ADR-035).
// People say yes here, on /oauth/authorize; codes and tokens are handled by the edge function `mcp`.
// Keep this the same as serverMetadata in supabase/functions/mcp/oauth.ts.
export const dynamic = 'force-static';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': '*' };

export function GET() {
  const issuer = oauthIssuer();
  const server = `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/mcp`;
  return NextResponse.json({
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${server}/oauth/token`,
    registration_endpoint: `${server}/oauth/register`,
    revocation_endpoint: `${server}/oauth/revoke`,
    scopes_supported: ASK_SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
  }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
