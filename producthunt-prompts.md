# Product Hunt Workflow Prompts

Create workflow name: `producthunt.com/page/open` (L0)

Goal: Open a Product Hunt URL and return the normalized page type.

Inputs:
- `url` (string, required)
- `tabId` (number, optional)

Preconditions:
- URL resolves to `https://www.producthunt.com/...`.

Method:
- Research: use web search to confirm current Product Hunt URL patterns and page types (posts, forums, forum spaces, profiles).
- Tab handling: reuse `tabId` if provided, else find existing matching tab by URL, else create new tab.
- Navigate URL-first to `url` and wait for URL + DOM stability.
- Detect `page_type` primarily by pathname:
  - `/posts/<slug>` => `post`
  - `/p/<space>/<thread-slug>` => `forum_thread`
  - `/p/<space>` => `product_forum`
  - `/forums` or `/forums/...` => `forums`
  - `/@<username>` (or `/@<username>/...`) => `user_profile`
  - else `unknown`
- Verify by URL hostname `www.producthunt.com` and presence of a main content container.

Return:
- `{ success:true, tabId, loaded_url, page_type }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/posts/makers-hunter/extract` (L0)

Goal: From a Product Hunt post page, collect hunter profile URL and maker profile URLs.

Inputs:
- `launch_url` (string, required)
- `tabId` (number, optional)

Preconditions:
- Launch URL is a post: `https://www.producthunt.com/posts/<slug>`.

Method:
- Research: use web search to find the post layout and “Makers”/“Hunted by” sections and their stable labels.
- Open via `@workflow:producthunt.com/page/open` and assert `page_type=post`.
- In one `workflow_execute` pass:
  - Collect profile links matching `/@` (and normalize to absolute URLs).
  - Identify hunter profile link by proximity to “Hunted by”/“Hunter” text or a labeled badge.
  - Identify maker profile links by proximity to a “Makers” section header; fallback to the post header metadata.
  - Dedupe URLs and ensure maker list excludes hunter unless explicitly listed in makers.
- Login wall detection: if sign-in overlay present or content missing, return failure.

Return:
- `{ success:true, tabId, launch_url, hunter_profile_url, maker_profile_urls }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/posts/comments/extract` (L0)

Goal: From a Product Hunt post, collect unique comment author profile URLs.

Inputs:
- `launch_url` (string, required)
- `max_comments` (number, optional, default `200`)
- `tabId` (number, optional)

Preconditions:
- Comments are accessible (login may be required).

Method:
- Research: use web search to confirm comment container structure and the “Load more” labels.
- Open via `@workflow:producthunt.com/page/open` and assert `page_type=post`.
- Scroll-with-stability loop:
  - In each iteration, extract comment author profile links (`a[href^="/@"]`) scoped to comment containers.
  - Click “Load more”/“More comments” when present.
  - Stop when `max_comments` reached or stable count for 3 iterations.
- Dedupe while preserving order.

Return:
- `{ success:true, tabId, launch_url, commentator_profile_urls }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/forums/thread/participants/extract` (L0)

Goal: From a forum thread, collect creator + reply author profile URLs.

Inputs:
- `forum_thread_url` (string, required)
- `max_replies` (number, optional, default `200`)
- `tabId` (number, optional)

Preconditions:
- Thread URLs are typically `https://www.producthunt.com/p/<space>/<thread-slug>` (also accept `/forums/...`).

Method:
- Research: use web search to confirm forum thread URLs and author link patterns.
- Open via `@workflow:producthunt.com/page/open` and assert `page_type=forum_thread` (or detect single-thread DOM markers).
- Extract creator:
  - Identify the first post in the thread and its author `@` link.
- Extract reply authors:
  - Scroll-with-stability loop to collect `a[href^="/@"]` within reply items.
  - Click “Load more” replies where present.
  - Stop on stability or `max_replies`.
- Dedupe and ensure creator is included.

Return:
- `{ success:true, tabId, thread_url: forum_thread_url, creator_profile_url, commentator_profile_urls }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/p/product-forum/threads/extract` (L0)

Goal: From a Product Hunt forum space (`/p/<space>`), collect thread URLs.

Inputs:
- `product_forum_url` (string, required)
- `max_threads` (number, optional, default `100`)
- `tabId` (number, optional)

Preconditions:
- Forum space URLs follow `https://www.producthunt.com/p/<space>` and threads are `https://www.producthunt.com/p/<space>/<thread-slug>`.

Method:
- Research: use web search to confirm forum space URLs and thread link patterns.
- Open via `@workflow:producthunt.com/page/open` and assert `page_type=product_forum`.
- Scroll-with-stability loop:
  - Extract links whose href matches `/p/<space>/<thread>` (at least 3 path segments).
  - Normalize to absolute URLs; dedupe; stop at `max_threads` or stable.

Return:
- `{ success:true, tabId, product_forum_url, thread_urls }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/users/profile/enrich/extract` (L0)

Goal: From a user profile, extract badge/tick status + social links.

Inputs:
- `profile_url` (string, required)
- `tabId` (number, optional)

Preconditions:
- Profile URLs use `https://www.producthunt.com/@<username>` (possibly with nested subpaths).

Method:
- Research: use web search to confirm profile URL patterns and badge indicators.
- Open via `@workflow:producthunt.com/page/open` and assert `page_type=user_profile`.
- Normalize `profile_url` to base `/@<username>` if subpath detected.
- In one `workflow_execute` pass:
  - `display_name`: first `h1` or main heading.
  - `username`: from URL segment after `@`.
  - `tick_status`: detect verified badge near name (`aria-label` contains “verified”).
  - Social links: collect external anchors; pick first `twitter.com`/`x.com`, `linkedin.com`, and first other non-Product Hunt URL as `website_url`.

Return:
- `{ success:true, tabId, profile_url, display_name, username, tick_status, twitter_url, linkedin_url, website_url }`

Failure:
- `{ success:false, error, tabId?, pageUrl?, debug? }`

---

Create workflow name: `producthunt.com/posts/people/aggregate` (L1)

Goal: Combine makers, hunter, and commentators into a unique people list with roles.

Inputs:
- `launch_url` (string, required)
- `max_comments` (number, optional, default `200`)

Compose:
- `@workflow:producthunt.com/posts/makers-hunter/extract`
- `@workflow:producthunt.com/posts/comments/extract`

Method:
- Run makers/hunter extraction.
- Run comments extraction.
- Merge unique `profile_url` with roles: `hunter`, `maker`, `commentator`.

Return:
- `{ success:true, launch_url, people:[{ profile_url, roles }] }`

Failure:
- `{ success:false, error, debug? }`

---

Create workflow name: `producthunt.com/forums/thread/people/aggregate` (L1)

Goal: Combine forum creator + commentators into a unique people list with roles.

Inputs:
- `forum_thread_url` (string, required)
- `max_replies` (number, optional, default `200`)

Compose:
- `@workflow:producthunt.com/forums/thread/participants/extract`

Method:
- Run participants extraction.
- Aggregate by `profile_url` with roles `creator` and `commentator`.

Return:
- `{ success:true, thread_url: forum_thread_url, people:[{ profile_url, roles }] }`

Failure:
- `{ success:false, error, debug? }`

---

Create workflow name: `producthunt.com/p/product-forum/people/aggregate` (L1)

Goal: Forum space -> threads -> participants -> unique people list with roles.

Inputs:
- `product_forum_url` (string, required)
- `max_threads` (number, optional, default `50`)
- `max_replies` (number, optional, default `100`)

Compose:
- `@workflow:producthunt.com/p/product-forum/threads/extract`
- `@workflow:producthunt.com/forums/thread/participants/extract`

Method:
- Extract threads from forum space.
- For each thread, extract participants and assign roles `thread_creator` and `thread_commentator`.
- Dedupe by `profile_url` and merge roles.

Return:
- `{ success:true, product_forum_url, people:[{ profile_url, roles }] }`

Failure:
- `{ success:false, error, debug? }`

---

Create workflow name: `producthunt.com/users/profiles/enrich/batch` (L1)

Goal: Enrich a list of profile URLs with display name, tick status, and social links.

Inputs:
- `profile_urls` (array, required)

Compose:
- `@workflow:producthunt.com/users/profile/enrich/extract`

Method:
- For each URL, run enrich/extract and collect successes; record failures but do not fail whole batch.
- Dedupe by `profile_url`.

Return:
- `{ success:true, people_enriched:[{ profile_url, display_name, username, tick_status, twitter_url, linkedin_url, website_url }], errors? }`

Failure:
- `{ success:false, error }`

---

Create workflow name: `producthunt.com/database/people/export/csv` (L2)

Goal: End-to-end: gather all roles, enrich profiles, and export a CSV database.

Inputs:
- `launch_urls` (array, optional, default `[]`)
- `forum_thread_urls` (array, optional, default `[]`)
- `product_forum_urls` (array, optional, default `[]`)
- `max_comments_per_launch` (number, optional, default `200`)
- `max_threads_per_forum` (number, optional, default `50`)
- `max_replies_per_thread` (number, optional, default `100`)

Compose:
- `@workflow:producthunt.com/posts/people/aggregate`
- `@workflow:producthunt.com/forums/thread/people/aggregate`
- `@workflow:producthunt.com/p/product-forum/people/aggregate`
- `@workflow:producthunt.com/users/profiles/enrich/batch`

Method:
- Aggregate people across launch posts, forum threads, and forum spaces.
- Merge unique by `profile_url` and union roles.
- Enrich profiles in batch.
- Build CSV with columns:
  - `profile_url,display_name,username,tick_status,twitter_url,linkedin_url,website_url,roles`
- `roles` uses `|` separator.
- Save file as `producthunt_people.csv` using the extension’s file output mechanism.

Return:
- `{ success:true, people_count, people_enriched_count, csv_text, csv_file:"producthunt_people.csv", errors? }`

Failure:
- `{ success:false, error, debug? }`

AIUI Dashboard: (L2 only)
- **Dashboard name**: ProductHuntPeopleDatabase
- **Header**: title + subtitle with counts + input sizes
- **KPI cards**: total people, enriched people, total roles, failures count
- **Charts**: bar chart of role counts
- **Table**: columns above + row click opens `profile_url`; filters by role + tick_status
- **Highlights**: top roles, most common external domains, high-missing fields
- **Error state**: render header + error panel + empty placeholders
