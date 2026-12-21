import { send } from '../lib/common.js';

// Says which keys are set (never shows the keys themselves).
export default function handler(req, res) {
  send(res, 200, { ok: true, version: 1, psiKey: !!process.env.PSI_API_KEY, exaKey: !!process.env.EXA_API_KEY, extensionLocked: !!process.env.EXTENSION_ID });
}
