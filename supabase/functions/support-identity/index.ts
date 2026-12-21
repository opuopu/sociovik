import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleIdentity } from "./identity.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve((req: Request) =>
  handleIdentity(req, {
    apiKey: Deno.env.get("TAWK_API_KEY"),
    getUser: async (token) => (await createClient(SUPABASE_URL, ANON_KEY).auth.getUser(token)).data.user,
  })
);
