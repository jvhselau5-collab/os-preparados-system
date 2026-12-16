export const getPushConfig=()=>({
 url:process.env.NEXT_PUBLIC_SUPABASE_URL,
 publicKey:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
 secretKey:process.env.SUPABASE_SECRET_KEY,
 vapidPublic:process.env.VAPID_PUBLIC_KEY,
 vapidPrivate:process.env.VAPID_PRIVATE_KEY,
 subject:process.env.VAPID_SUBJECT,
 webhookSecret:process.env.PUSH_WEBHOOK_SECRET
});
