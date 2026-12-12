import { secureUrl } from '../comparison.mjs';
import { createSmartCartHandler } from '../web-app.mjs';

const hostname = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const publicUrl = secureUrl(process.env.SMARTCART_PUBLIC_URL || (hostname && `https://${hostname}/`));

export default createSmartCartHandler({ hosted: true, getPhoneUrl: () => publicUrl });
