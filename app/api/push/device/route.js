import {createClient} from '@supabase/supabase-js';
import * as webpush from 'web-push';
import {createDeviceHandler} from '../../../../src/server/push.mjs';
import {getPushConfig} from '../../../../src/server/push-config.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const handler=createDeviceHandler({createClient,getConfig:getPushConfig,webpush});
export const GET=handler;
export const POST=handler;
