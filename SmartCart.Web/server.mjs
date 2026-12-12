import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { secureUrl } from './comparison.mjs';
import { dataDir, initializeDatabase } from './database.mjs';
import { openSmartCartOnAndroid } from './open-android.mjs';
import { createSmartCartHandler } from './web-app.mjs';

const preferredPort = Number(process.env.PORT || 4173);
if (!Number.isInteger(preferredPort) || preferredPort < 1 || preferredPort > 65535) {
  console.error('Set PORT to a number between 1 and 65535.');
  process.exit(1);
}
const openBrowser = process.argv.includes('--open-browser');
const openAndroid = process.argv.includes('--open-android');
const canChoosePort = (openBrowser || openAndroid) && !process.env.PORT;
let port = preferredPort;
const lan = process.argv.includes('--lan') || process.env.SMARTCART_LAN === '1';
const tls = !openAndroid && process.env.SMARTCART_TLS_CERT && process.env.SMARTCART_TLS_KEY ? {
  cert: readFileSync(process.env.SMARTCART_TLS_CERT), key: readFileSync(process.env.SMARTCART_TLS_KEY),
} : null;
const scheme = tls ? 'https' : 'http';
const publicUrl = process.env.SMARTCART_PUBLIC_URL ? secureUrl(process.env.SMARTCART_PUBLIC_URL) : null;
if (process.env.SMARTCART_PUBLIC_URL && !publicUrl) throw new Error('SMARTCART_PUBLIC_URL must be a valid HTTPS URL.');
function getPhoneUrl() {
  if (publicUrl || !lan) return publicUrl;
  const addresses = Object.entries(networkInterfaces()).flatMap(([name, items]) =>
    items.filter(item => item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
      .map(({ address }) => ({ name, address })));
  const privateAddresses = addresses.filter(({ address }) =>
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address));
  const localAddress = process.env.SMARTCART_LAN_IP || privateAddresses.find(({ name }) => /wi[- ]?fi|wlan|wireless/i.test(name))?.address
    || privateAddresses.find(({ name }) => !/vethernet|virtual|vmware|docker|vpn|wsl/i.test(name))?.address
    || privateAddresses[0]?.address || addresses[0]?.address;
  return localAddress ? `${scheme}://${localAddress}:${port}/` : null;
}

await initializeDatabase();
const listener = createSmartCartHandler({ getPhoneUrl });
const server = tls ? createHttpsServer(tls, listener) : createHttpServer(listener);
const host = lan ? '0.0.0.0' : '127.0.0.1';

function openSmartCartInBrowser(url) {
  if (process.platform !== 'win32') return;
  const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore', windowsHide: true });
  browser.on('error', () => console.error('Open SmartCart at ' + url));
  browser.unref();
}

server.on('error', error => {
  if (canChoosePort && port !== 0 && ['EADDRINUSE', 'EACCES'].includes(error.code)) {
    const nextPort = port < preferredPort + 10 && port < 65535 ? port + 1 : 0;
    console.log(`Port ${port} is unavailable. Trying ${nextPort || 'an automatically assigned port'}.`);
    port = nextPort;
    server.listen(port, host);
    return;
  }
  if (error.code === 'EADDRINUSE') {
    console.error('SmartCart could not start because port ' + port + ' is in use. Stop the other server or set PORT to a free port.');
  } else {
    console.error('SmartCart could not start: ' + error.message);
  }
  process.exitCode = 1;
});
server.once('listening', () => {
  port = server.address().port;
  const phoneUrl = getPhoneUrl();
  const url = scheme + '://127.0.0.1:' + port;
  console.log('SmartCart is running at ' + url);
  if (phoneUrl) console.log('Phone URL: ' + phoneUrl);
  if (openAndroid) {
    openSmartCartOnAndroid(port, dataDir).catch(error => {
      console.error('Could not open SmartCart on Android: ' + error.message);
      console.log('Opening the SmartCart web preview at ' + url);
      openSmartCartInBrowser(url);
    });
  } else if (openBrowser) {
    openSmartCartInBrowser(url);
  }
});
server.listen(port, host);
