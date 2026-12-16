import {createClient} from '@supabase/supabase-js';
import * as webpush from 'web-push';
import {createDispatchHandler} from '../../../../src/server/push.mjs';
import {getPushConfig} from '../../../../src/server/push-config.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export const POST=createDispatchHandler({createClient,getConfig:getPushConfig,webpush});
