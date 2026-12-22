# Canva integration: what Canva review needs

Secrets: `CANVA_CLIENT_ID`, `CANVA_CLIENT_SECRET`, `CANVA_REDIRECT_URI`. Public flag: `NEXT_PUBLIC_CANVA_ENABLED=true`.

1. Create an integration at canva.com/developers (Connect API, public). Add the redirect URL (must equal `CANVA_REDIRECT_URI`, the page `/canva/callback`).
2. Scopes: `design:content:read`, `design:content:write`, `design:meta:read`.
3. Until review is passed only the integration owner's Canva account can connect. For public use Canva asks for:
   privacy policy and terms URLs, a description with screenshots of the flow, a test account, a short screen recording, and a statement of what data is kept.
4. Data kept: none. The access token (about 4 h) lives in the browser tab only; exported files are copied to our storage via `media-import`.
5. Not built yet: refresh tokens (needs an encrypted table), a design list, Canva "Return Navigation".
