// ai-reply Edge Function: checks a QuickWai AI code (QA1.), takes one use from today's quota,
// asks Gemini for the best saved replies and a draft, and logs labels only (never chat text).
// Logic lives in lib.ts; this file only wires in env vars and Supabase.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { callGemini, handle, importPublicKey, PUBLIC_KEY_PEM, type Deps } from './lib.ts';

const env = (name: string) => Deno.env.get(name) ?? '';

const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const publicKey = await importPublicKey(PUBLIC_KEY_PEM);

const deps: Deps = {
  publicKey,
  now: () => Date.now(),
  async takeQuota(codeId, day, limit) {
    const { data, error } = await supabase.rpc('ai_take_quota', { p_code: codeId, p_day: day, p_limit: limit });
    if (error) throw error;
    return Number(data);
  },
  ask(body) {
    const apiKey = env('GEMINI_API_KEY');
    const model = env('GEMINI_MODEL');
    if (!apiKey || !model) throw new Error('GEMINI_API_KEY or GEMINI_MODEL is not set');
    return callGemini(fetch, apiKey, model, body);
  },
  async log(row) {
    const { error } = await supabase.from('ai_logs').insert(row);
    if (error) console.error('ai_logs insert failed', error.message);
  },
};

Deno.serve((req) => handle(req, deps));
