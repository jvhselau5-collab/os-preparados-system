import {createClient} from '@supabase/supabase-js';
import {createAdminUsersHandler} from '../../../../src/server/admin-users.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const handler=createAdminUsersHandler({
 createClient,
 getConfig:()=>({
  url:process.env.NEXT_PUBLIC_SUPABASE_URL,
  publicKey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  secretKey:process.env.SUPABASE_SECRET_KEY
 })
});
export const GET=handler;
export const POST=handler;
