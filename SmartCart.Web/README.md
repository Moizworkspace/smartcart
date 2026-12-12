# SmartCart

SmartCart opens at a shopping chooser for Grocery, Phones, and Laptops. Grocery compares active Jeddah offers and supports English and Arabic search without an account. Phones and Laptops help shoppers select an exact configuration before comparing offers in SAR.

## Run in the VS Code terminal

Open a PowerShell terminal and run these commands from a fresh checkout. The Android command starts the server and opens the existing `SmartCart_Galaxy_S23_Ultra` device.

```powershell
Set-Location 'C:\Users\moizd\source\repos\SmartCart\SmartCart.Web'
npm.cmd ci
npm.cmd run dev:android
```

For the desktop web app, run `npm.cmd start` and open the printed URL. Run `npm.cmd test` for the electronics matching, source status, and grocery filtering checks.

## Production deployment on Vercel

Use `SmartCart.Web` as the deployment directory. The hosted app uses Vercel Functions and an HTTPS URL. Its phone QR code uses `SMARTCART_PUBLIC_URL` when configured, otherwise it uses the production domain supplied by Vercel.

1. Link this directory to the SmartCart project in the intended Vercel team via the CLI. CLI deployments can publish from this directory directly.
2. Connect a durable Turso database to that Vercel project. The function reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from its environment. For an existing SmartCart SQLite catalog, set the same two variables securely in the migration terminal and run `node import-database.mjs` from this directory. The tool opens the local file read-only and leaves existing cloud records in place.
3. Set a production `SMARTCART_ADMIN_KEY` of at least 24 random characters in Vercel. Set `SMARTCART_SHOP_KEYS` for any retailer portal accounts you want to enable. Existing optional photo recognition uses `SMARTCART_VISION_KEY`.
4. Deploy with `npx vercel deploy --prod` from this directory. Verify the HTTPS shopper page, `/catalog.json`, and `/api/phone`. The production portal accepts HTTPS requests with a valid access key.

Use `SMARTCART_ELECTRONICS_OFFERS_JSON` for an authorized saved-offer array on Vercel. Keep runtime databases, access keys, and deployment environment files outside source control.

## Run in Visual Studio 2026

Run `npm.cmd ci` in the SmartCart.Web folder on a fresh checkout. Open `SmartCart.slnx`, select **Debug | x64**, and click **Local Windows Debugger** (Run). The startup project starts the Node.js server with phone access on the local network, opens or reuses the `SmartCart_Galaxy_S23_Ultra` emulator, and installs and launches the SmartCart preview. The virtual device uses stock Android 14 (API 34) at 720 × 1544 with 300 logical DPI, preserving the 384 dp layout width. Node.js 24 or later, a JDK, and the Android SDK are required for the emulator. A cold boot can take a minute or more. If port 4173 is unavailable, SmartCart chooses a free port and prints the URL. If Android fails to launch, SmartCart opens the web preview.

## Scan on iPhone or Android

1. Connect your phone and PC to the same private Wi-Fi network and keep SmartCart running.
2. Open the desktop URL printed by SmartCart and select **Open on phone**. Scan the QR code with your phone’s Camera app, then open the link in Safari on iPhone or Chrome on Android. You can also type the full phone URL printed by SmartCart.
3. Tap **Scan barcode**. On the local HTTP link, take a clear photo of the barcode with your phone’s camera. On a trusted HTTPS link, allow camera access and point it at the barcode to scan live. You can also upload a saved photo.

If you want to start the web app without the emulator, run these commands in PowerShell.

```powershell
Set-Location 'C:\Users\moizd\source\repos\SmartCart\SmartCart.Web'
npm.cmd ci
node server.mjs --lan
```

Open the desktop URL at http://127.0.0.1:4173. Windows may require permission for Node.js on the private network. Without `--lan` or `SMARTCART_LAN=1`, the server binds to localhost.

For access from another network, deploy on a reachable HTTPS host and set `SMARTCART_PUBLIC_URL` to that URL. For trusted HTTPS on the local network, run the web server with `--lan` and configure `SMARTCART_TLS_CERT` and `SMARTCART_TLS_KEY` with a certificate that covers the phone URL and that your phone trusts. Live camera scanning and browser geolocation both require a secure context.

### Changing the phone URL

The local QR code uses the PC’s network address and port. Run `ipconfig` to find the current Wi-Fi IPv4 address. If the QR code lists a different adapter, set `SMARTCART_LAN_IP` to the Wi-Fi address and restart SmartCart. If the phone cannot open the link, check that both devices are on the same non-guest network and that Windows Security allows Node.js through the private firewall profile.

To use a custom domain, first point a domain or subdomain you control to an HTTPS deployment or configured tunnel that forwards to SmartCart. Then start the server with the public URL so the QR points to it:

```powershell
$env:SMARTCART_PUBLIC_URL = 'https://smartcart.yourdomain.com'
node server.mjs
```

Setting the variable changes the QR destination. Domain registration, DNS, HTTPS and forwarding are handled by your host or tunnel provider.

## Searches and records

Live keyword search checks the KSAPrice Jeddah listings for Panda, Carrefour, Danube, Al Othaim and LuLu. The server returns indexed products from active brochures, with their published price, crop image when supplied, dates and source. Dates include the last advertised day in Riyadh time. The default Monthly shop sort puts 12-piece drinking-milk packs first when present and compares documented quantities using total litres, kilograms, or piece counts. Plain milk and rice searches exclude unrelated confectionery and rice snacks. Shoppers can still select Lowest pack price. Package totals and unit prices appear only when the brochure supplies usable quantities. The source site receives the keyword and its image CDNs receive requests for the visible crops. Brochure records do not establish branch stock or exact product equivalence.

SmartCart keeps separate SQLite tables for products, stores, branch locations, and price records at `.smartcart/smartcart.sqlite`. Search imports are idempotent, and indexed brochure records remain distinct from manually verified prices. Any existing `catalog.json` data is imported once into a new database. Branch locations with coordinates support distance sorting and links to directions. `SMARTCART_DATA_DIR` can override the database directory.

## Phone and laptop comparisons

Search by brand, product family, model, or manufacturer part number and select the exact device. The comparison keeps condition, configuration, and relevant phone options separate. A verified manufacturer part number or GTIN can establish a match when the known specifications agree. Listings without enough information for an unambiguous match are excluded.

SmartCart ranks by delivered total when shipping is known for every ranked offer. It uses item price when any ranked offer has unknown shipping. Expired and confirmed out-of-stock offers stay visible without a best-price badge. Published date-only expiries are inclusive through that calendar day in Riyadh. The offer list covers the selected source only.

Live electronics comparisons are unavailable because a documented KSAPrice feed or permission to reuse listings could not be verified. Phones and Laptops link directly to [dated phone offers](https://ksaprice.com/en/deal/search/q/mobile%2Bphones) and [dated laptop offers](https://ksaprice.com/en/deal/search/q/laptop). Searches update the link for the current keyword. The optional demo uses fictional outlets, prices, and expiry dates. The server caches search snapshots for up to two minutes. Browser requests have a timeout and can be retried. The existing Jeddah brochure integration runs separately.

To include offers you have checked and have permission to reuse, save a JSON array as `electronics-offers.json` in `.smartcart` or your `SMARTCART_DATA_DIR` override. SmartCart reads the saved fields and links shoppers to the original listing. Each record needs `category` (`phones` or `laptops`), `brand`, `model`, `condition`, `outlet`, `price` in SAR, `url` (HTTPS), and `retrievedAt` (ISO timestamp). Add `partNumber` or `gtin` when available. Otherwise provide `storageGb`, `color`, `region`, and `sim` for phones or `cpu`, `ramGb`, `storageGb`, and `gpu` for laptops. Supply `stock` as `in-stock`, `out-of-stock`, or `unknown`, `shipping` as a SAR amount or `null`, and `expiresOn` (`YYYY-MM-DD`) or `expiresAt` (ISO timestamp including its timezone) when the listing publishes an expiry.

## Photo identification

Take or upload a photo. SmartCart tries the barcode, checks the local catalog and Open Food Facts for a name, then reads the Arabic or English label or tries an in-browser MobileNet suggestion. Select or correct the suggested name and choose **Yes, find deals** to run the brochure search. Recognition is an estimate, and a sufficiently clear label or manually corrected name is often more useful than an unlabelled package photo. The browser downloads model and language assets as needed. The barcode lookup sends only the barcode to Open Food Facts.

To enable the optional Google Cloud Vision button, enable the Vision API in your Google Cloud project, configure billing and an API key restricted to the Vision API, then set `SMARTCART_VISION_KEY` in the server environment. Keep the key server-side. The app sends a resized photo to Google only when the customer selects **Send photo to Google Vision**. This uses Cloud Vision Web Detection and OCR.

## Shop and admin portal

Open **Shop and admin portal** from the footer on the PC. To read the generated admin key privately, run `Get-Content .smartcart/admin.key` in the project folder. Use `SMARTCART_ADMIN_KEY` to configure a custom key of at least 24 characters. Keep keys private.

Admins can add or edit products and branch locations, submit prices, search stored price records and verify pending submissions. Shops may submit offers for their own retailer. Configure shop credentials with `SMARTCART_SHOP_KEYS`, a JSON mapping of retailer IDs to individual keys of at least 24 characters. IDs are `panda`, `carrefour`, `danube`, `othaim`, and `lulu`. Remote portal access requires trusted HTTPS.

Customer catalog results include verified prices only while their offer window is active. A branch offer needs verified coordinates to be ranked by distance. A citywide offer does not establish branch availability. Enable **Show demo prices** in comparison settings to try fictional sample prices.
