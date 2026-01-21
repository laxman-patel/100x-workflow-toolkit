Create workflow name: `amazon.com/search/execute` (L0)

Goal: Open an Amazon search results page using URL parameters.

Inputs:
- `query` (string, required)
- `page` (number, optional, default 1)
- `category` (string, optional; maps to `i=`, e.g. `aps`, `electronics`)
- `sort` (string, optional, default "relevance"; map to `s=` values)
- `rh` (string, optional; raw `rh=` composite filters)
- `minPrice` (number, optional; dollars, convert to cents for `low-price=`)
- `maxPrice` (number, optional; dollars, convert to cents for `high-price=`)
- `tabId` (string, optional)

Preconditions:
- None.

Method:
- Tab: reuse `__inputs.tabId` else find existing tab matching `https://www.amazon.com/s?*` else create.
- URL-first navigate to `https://www.amazon.com/s?k=<encoded query>` plus:
  - `&page=<page>`
  - `&i=<category>` if provided
  - `&s=<mapped sort>` where mapping defaults:
    - relevance -> `relevanceblender`
    - price_asc -> `price-asc-rank`
    - price_desc -> `price-desc-rank`
    - reviews -> `review-rank`
    - newest -> `date-desc-rank`
  - `&rh=<rh>` if provided (pass-through; do not invent codes)
  - `&low-price=<minPrice*100>&high-price=<maxPrice*100>` if provided
- Keep URL clean (avoid adding `ref`, `qid` unless the site requires it).
- Verify success via URL contains `/s?` and DOM has `[data-component-type="s-search-result"][data-asin]`.
- Fallback UI only if URL blocked: find search box (role `textbox` + label/name contains "Search"), type query, submit.

Return:
- `{ success:boolean, tabId:string, pageUrl:string, query:string, page:number }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string }`


---

Create workflow name: `amazon.com/search/results/extract` (L0)

Goal: Bulk-extract product cards from Amazon search results.

Inputs:
- `tabId` (string, required)
- `maxItems` (number, optional, default 50)

Preconditions:
- Tab URL matches `amazon.com/s?` with visible results.

Method:
- One `workflow_execute` in tab-document:
  - Select cards: `[data-component-type="s-search-result"][data-asin]:not([data-asin=""])`
  - For each card, extract:
    - `asin` (data-asin)
    - `title` (best-effort from `h2 a span`)
    - `productUrl` (best-effort from `h2 a[href]`, normalize absolute, strip `/ref=` and query)
    - `imageUrl` (best-effort from `img[src]`)
    - `priceRaw` (best-effort from common price spans; keep raw string if parsing fails)
    - `ratingRaw` + `reviewCountRaw` (best-effort)
    - `isSponsored` (best-effort by finding "Sponsored" label)
- Dedupe by `asin`. Trim to `maxItems`.
- Extract `nextPageUrl` by reading the "Next" pagination link `a[aria-label="Next"]` (return URL; do not click).

Return:
- `{ success:boolean, tabId:string, pageUrl:string, items:Array<{ asin:string, title?:string, productUrl?:string, imageUrl?:string, priceRaw?:string, ratingRaw?:string, reviewCountRaw?:string, isSponsored?:boolean }>, nextPageUrl?:string }`

Failure:
- `{ success:false, error:string, tabId:string, actualUrl?:string }`


---

Create workflow name: `amazon.com/product/extract` (L0)

Goal: Open a product page and extract core product data using stable structured sources first.

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `tabId` (string, optional)
- `useActiveTabIfMissing` (boolean, optional, default true)

Preconditions:
- Require `asin` or `productUrl`, or use active tab when both missing.

Method:
- If `asin` and `productUrl` are both missing and `useActiveTabIfMissing` true: use active tab, read `pageUrl`, infer `asin` from `/dp/<asin>` or `/gp/product/<asin>`, and treat `pageUrl` as `productUrl` if it is already a product page.
- If `asin` still missing after inference, fail with clear error.
- Resolve canonical URL:
  - If `asin`: `https://www.amazon.com/dp/<asin>`
  - Else: normalize `productUrl` to clean canonical form `https://www.amazon.com/dp/<asin>` if ASIN parseable; strip `/ref=` and query when safe.
- Tab: reuse `tabId` else find existing `/dp/<asin>` else create.
- Navigate URL-first; verify via `#productTitle` OR JSON-LD present.
- One `workflow_execute`:
  - Prefer `script[type="application/ld+json"]` Product schema (stable) to fill: `title/name`, `brand`, `offers.price`, `offers.priceCurrency`, `aggregateRating.ratingValue`, `aggregateRating.reviewCount`, `url`, `image`.
  - Fallback to DOM ids: `#productTitle`, common price containers, and `data-a-state` blobs when present (best-effort).
  - Always output `asin` (from URL parse if needed) and `canonicalUrl` (clean `/dp/<asin>`).

Return:
- `{ success:boolean, tabId:string, pageUrl:string, product:{ asin:string, title?:string, brand?:string, price?:{ amount?:number, currency?:string, raw?:string }, rating?:number, reviewCount?:number, imageUrls?:string[], canonicalUrl?:string } }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string }`


---

Create workflow name: `amazon.com/product/reviews/extract` (L0)

Goal: Extract reviews using the dedicated reviews URL and lightweight pagination.

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `tabId` (string, optional)
- `useActiveTabIfMissing` (boolean, optional, default true)
- `maxReviews` (number, optional, default 50)
- `pageMax` (number, optional, default 3)
- `sortBy` (string, optional, default "recent")  // use Amazon-supported values when detectable

Preconditions:
- Require `asin` or `productUrl`, or use active tab when both missing.

Method:
- If `asin` and `productUrl` are both missing and `useActiveTabIfMissing` true: use active tab, read `pageUrl`, infer `asin` from `/dp/<asin>` or `/gp/product/<asin>` or `/product-reviews/<asin>`.
- If `asin` still missing after inference, fail with clear error.
- Resolve `asin` (prefer direct input; if `productUrl` is provided, parse from URL).
- URL-first navigate to `https://www.amazon.com/product-reviews/<asin>?sortBy=<sortBy>&reviewerType=all_reviews&pageNumber=1`
- Verify by presence of `[data-hook="review"]`.
- For pageNumber 1..`pageMax`:
  - Navigate by URL (set `pageNumber=<n>`), avoid clicking.
  - One `workflow_execute` per page to extract `[data-hook="review"]`:
    - `reviewId` (best-effort)
    - `rating` from `[data-hook="review-star-rating"]` / `[data-hook="cmps-review-star-rating"]` (parse number best-effort)
    - `title` `[data-hook="review-title"]`
    - `date` `[data-hook="review-date"]`
    - `author` `[class*="profile-name"]` or `[data-hook="review-author"]`
    - `verifiedPurchase` presence of `[data-hook="avp-badge"]`
    - `body` `[data-hook="review-body"]`
    - `helpfulVotes` (best-effort)
  - Dedupe by `reviewId`. Stop when `maxReviews` reached or no new reviews.

Return:
- `{ success:boolean, tabId:string, pageUrl:string, asin:string, reviews:Array<{ reviewId?:string, rating?:number, title?:string, date?:string, author?:string, verifiedPurchase?:boolean, body?:string, helpfulVotes?:number }>, fetchedCount:number }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string }`


---

Create workflow name: `amazon.com/seller/extract` (L0)

Goal: Extract offer/seller list using the offer-listing route.

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `tabId` (string, optional)
- `useActiveTabIfMissing` (boolean, optional, default true)
- `maxOffers` (number, optional, default 20)

Preconditions:
- Require `asin` or `productUrl`, or use active tab when both missing.

Method:
- If `asin` and `productUrl` are both missing and `useActiveTabIfMissing` true: use active tab, read `pageUrl`, infer `asin` from `/dp/<asin>` or `/gp/product/<asin>` or `/gp/offer-listing/<asin>`.
- If `asin` still missing after inference, fail with clear error.
- Resolve `asin`.
- URL-first navigate to `https://www.amazon.com/gp/offer-listing/<asin>`
- Verify by URL contains `offer-listing` and offer rows present (best-effort).
- One `workflow_execute`:
  - Extract offers: `sellerName`, `sellerUrl`, `priceRaw`, `shippingRaw`, `conditionRaw`, `fulfillmentRaw` (best-effort).
- Dedupe by `(sellerUrl || sellerName) + priceRaw`. Trim to `maxOffers`.

Return:
- `{ success:boolean, tabId:string, pageUrl:string, asin:string, offers:Array<{ sellerName?:string, sellerUrl?:string, priceRaw?:string, shippingRaw?:string, conditionRaw?:string, fulfillmentRaw?:string }>, fetchedCount:number }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string }`


---

Create workflow name: `amazon.com/cart/add` (L0)

Goal: Add an ASIN to cart using the canonical add-to-cart URL when possible.

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `quantity` (number, optional, default 1)
- `tabId` (string, optional)
- `useActiveTabIfMissing` (boolean, optional, default true)

Preconditions:
- Require `asin` or `productUrl`, or use active tab when both missing. May require login/captcha/address.

Method:
- If `asin` and `productUrl` are both missing and `useActiveTabIfMissing` true: use active tab, read `pageUrl`, infer `asin` from `/dp/<asin>` or `/gp/product/<asin>`.
- If `asin` still missing after inference, fail with clear error.
- Resolve `asin` (prefer direct input; if `productUrl` is provided, parse from URL).
- Tab: reuse `tabId` else find existing `amazon.com/*` tab else create.
- URL-first navigate to `https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=<asin>&Quantity.1=<quantity>`
- Verify success by cart page URL (e.g. contains `/gp/cart/`) OR DOM shows cart contents / confirmation (best-effort).
- If blocked or not added, fallback UI:
  - Open `https://www.amazon.com/dp/<asin>`
  - Click add-to-cart button (prefer stable ids when present)
- Keep logs minimal.

Return:
- `{ success:boolean, tabId:string, pageUrl:string, asin:string, quantity:number, cartUrl?:string }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string, debug?:{ blockedByLogin?:boolean, captchaSuspected?:boolean } }`


---

Create workflow name: `amazon.com/wishlist/add` (L0)

Goal: Add an ASIN to wishlist (UI-first; URL-only if a reliable route is detected).

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `wishlistName` (string, optional)
- `tabId` (string, optional)
- `useActiveTabIfMissing` (boolean, optional, default true)

Preconditions:
- Require `asin` or `productUrl`, or use active tab when both missing. Likely requires login.

Method:
- If `asin` and `productUrl` are both missing and `useActiveTabIfMissing` true: use active tab, read `pageUrl`, infer `asin` from `/dp/<asin>` or `/gp/product/<asin>`.
- If `asin` still missing after inference, fail with clear error.
- Navigate URL-first to canonical product page `https://www.amazon.com/dp/<asin>` (clean URL).
- Verify product page via `#productTitle`.
- Minimal UI:
  - Click "Add to List" (prefer stable ids like `#add-to-wishlist-button-submit` if present; else role=button with name contains "Add to List").
  - If list picker appears and `wishlistName` provided, select by visible text; else accept default.
  - Verify via toast/confirmation or list page navigation.
- If login wall detected, fail with debug `blockedByLogin:true`.

Return:
- `{ success:boolean, tabId:string, pageUrl:string, asin:string, wishlistName?:string, wishlistUrl?:string }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string, debug?:{ blockedByLogin?:boolean } }`


---

Create workflow name: `amazon.com/product/comprehensive` (L1)

Goal: Get product details + reviews with URL-first subflows.

Inputs:
- `asin` (string, optional)
- `productUrl` (string, optional)
- `tabId` (string, optional)
- `maxReviews` (number, optional, default 50)

Preconditions:
- Require `asin` or `productUrl`, or use `tabId` when both missing.

Method:
- If `asin` and `productUrl` are both missing: require `tabId`, read `pageUrl` from that tab, and infer `asin` from `/dp/<asin>` or `/gp/product/<asin>`.
- If `asin` still missing after inference, fail with clear error.
- Compose existing L0 workflows only and pass inputs explicitly:
  - `product/extract` gets `{ asin, productUrl, tabId }`
  - `product/reviews/extract` gets `{ asin, productUrl, tabId, maxReviews }`

Compose:
- `@workflow:amazon.com/product/extract`
- `@workflow:amazon.com/product/reviews/extract`

Return:
- `{ success:boolean, tabId:string, pageUrl:string, asin:string, product:{...}, reviews:{ reviews:[] } }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string, debug?:{ step?:string } }`


---

Create workflow name: `amazon.com/search/compare` (L1)

Goal: Search and compare top N products efficiently (URL-first search + bulk extract + per-ASIN detail).

Inputs:
- `query` (string, required)
- `topN` (number, optional, default 5)
- `category` (string, optional)
- `sort` (string, optional, default "relevance")
- `tabId` (string, optional)

Preconditions:
- None.

Method:
- Search via URL params, extract results in one pass, pick top N unique ASINs, then call product extract per ASIN.
- Compose existing L0 workflows only and pass inputs explicitly:
  - `search/execute` gets `{ query, page: 1, category, sort, tabId }`
  - `search/results/extract` gets `{ tabId, maxItems: topN }`
  - `product/extract` gets `{ asin, productUrl, tabId }` for each selected item (prefer `asin` from results).

Compose:
- `@workflow:amazon.com/search/execute`
- `@workflow:amazon.com/search/results/extract`
- `@workflow:amazon.com/product/extract`

Return:
- `{ success:boolean, tabId:string, pageUrl:string, query:string, compared:Array<{ asin:string, title?:string, productUrl?:string, price?:{}, rating?:number, reviewCount?:number }>, sourceResultsCount:number }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string, debug?:{ step?:string } }`


---

Create workflow name: `amazon.com/price-tracker/setup` (L2)

Goal: Sample prices for multiple ASINs across time, persist history, and render a dashboard.

Inputs:
- `asins` (string[], optional)
- `sampleCount` (number, optional, default 5)
- `delaySeconds` (number, optional, default 10)
- `persistKey` (string, optional, default "amazon_price_tracker")
- `tabId` (string, optional)

Preconditions:
- Require `asins` or use `tabId` when missing. Amazon pages accessible; must handle captcha/login gracefully.

Method:
- If `asins` missing/empty: require `tabId`, read `pageUrl` from that tab, infer a single ASIN from `/dp/<asin>` or `/gp/product/<asin>`, then set `asins = [asin]`.
- If ASIN still missing after inference, fail with clear error.
- Validate: `asins.length>0`; cap `sampleCount` <= 10; cap `delaySeconds` <= 60.
- For each sample:
  - For each asin: call `@workflow:amazon.com/product/extract` with `{ asin }` (let L0 manage tabs).
  - Record `{ asin, ts, price.amount, price.currency, price.raw, title, canonicalUrl }` even if price missing.
  - Dedupe by `(asin, ts)`.
  - Wait `delaySeconds` best-effort (if unsupported, skip and note in debug).
- Persist merged history into extension storage under `persistKey` (merge by `asin`, append by `ts`, keep last N samples).
- Deterministic synthesis (no extra AI calls): per ASIN compute `current/min/max/changeAbs/changePct/lastChecked`, and portfolio KPIs.
- Compose existing L0 workflows only and pass inputs explicitly:
  - `product/extract` gets `{ asin }` for each ASIN sample (omit `tabId` to avoid tab churn).

Compose:
- `@workflow:amazon.com/product/extract`


Return:
- `{ success:boolean, tabId:string, pageUrl:string, trackedCount:number, history:Array<{ asin:string, ts:string, price?:{ amount?:number, currency?:string, raw?:string }, title?:string, canonicalUrl?:string }>, summary:Array<{ asin:string, title?:string, canonicalUrl?:string, current?:number, min?:number, max?:number, changeAbs?:number, changePct?:number, lastChecked?:string }>, debug?:{ sampleCount:number, delaySeconds:number, persisted?:boolean } }`

Failure:
- `{ success:false, error:string, tabId?:string, actualUrl?:string, debug?:{ blockedByLogin?:boolean, captchaSuspected?:boolean, asins?:string[] } }`

AIUI Dashboard:
- **Dashboard name**: `Amazon Price Tracker`
- **Header**: title = `Price Tracker: <asins.length> products`, subtitle = `<trackedCount> tracked • <sampleCount> samples • last run <timestamp>`
- **KPI cards**:
  - `Tracked products`
  - `Total samples`
  - `Products with price available`
  - `Biggest drop %`
  - `Biggest increase %`
- **Charts**:
  - Line chart: price over time (series = product/ASIN)
  - Bar chart: current price by product
- **Table**:
  - Columns: `ASIN`, `Title`, `Current`, `Min`, `Max`, `Change %`, `Last Checked`, `Link`
  - Row click: open `canonicalUrl`
  - Filters: `Has price` (yes/no), `Change direction` (up/down/flat), `Price range`
- **Highlights**:
  - Biggest drop, biggest increase, largest range (volatility), missing-price items
- **Error state**:
  - Always render header + error panel with `error` + `actualUrl`
  - Render empty chart/table placeholders when `success:false`
