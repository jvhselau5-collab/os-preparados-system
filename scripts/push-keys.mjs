// Execute na sua própria sessão Codespaces. Nunca compartilhe a saída completa.
import * as webpush from 'web-push';
import {randomBytes} from 'node:crypto';
const {publicKey,privateKey}=webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY='+publicKey);
console.log('VAPID_PRIVATE_KEY='+privateKey);
console.log('PUSH_WEBHOOK_SECRET='+randomBytes(32).toString('hex'));
console.log('VAPID_SUBJECT=mailto:SEU_EMAIL_DE_ADMIN');
