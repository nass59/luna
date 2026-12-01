// Every Better Auth endpoint (/api/auth/sign-in/email, /api/auth/passkey/..., etc.)
// lands here and is dispatched by auth.handler. Written out instead of
// toNextJsHandler(auth) because that needs the instance at import time (see getAuth).
import { getAuth } from '@/modules/auth/server/auth';

export const GET = (request: Request) => getAuth().handler(request);
export const POST = (request: Request) => getAuth().handler(request);
