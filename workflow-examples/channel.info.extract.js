console.log("Starting YouTube channel info extraction workflow...");

// Step 1: Determine which tab to use
let targetTabId = __inputs.tabId;
let currentTab = null;

if (!targetTabId) {
  // Get active tab first
  let activeTabs = await tab_getActive();
  if (activeTabs && activeTabs.length > 0) {
    currentTab = activeTabs[0];
    targetTabId = currentTab.id;
  }
}

if (!targetTabId) {
  return {
    success: false,
    error: "No tab available for extraction",
  };
}

// Step 2: Validate current tab is YouTube channel page
if (!currentTab) {
  let tabs = await tab_query({});
  currentTab = tabs.find((tab) => tab.id === targetTabId);
}

if (!currentTab) {
  return {
    success: false,
    error: "Target tab not found",
  };
}

// Check if current tab is a YouTube channel page
const isYouTubeChannel =
  currentTab.url && currentTab.url.includes("youtube.com/@");

if (!isYouTubeChannel) {
  // Search for existing YouTube channel tab
  let youtubeTabs = await tab_query({ url: "*youtube.com/@*" });

  if (youtubeTabs.length === 0) {
    return {
      success: false,
      error:
        "No YouTube channel page found. Please navigate to a YouTube channel page first.",
    };
  }

  // Use the first YouTube channel tab found
  targetTabId = youtubeTabs[0].id;
  currentTab = youtubeTabs[0];

  // Make it active
  await tab_update({ tabId: targetTabId, active: true });
  console.log("Switched to YouTube channel tab:", currentTab.url);
}

// Step 3: Extract channel handle and ID from URL
let channelHandle = "";
let channelId = "";
let channelUrl = currentTab.url;

if (currentTab.url.includes("youtube.com/@")) {
  let urlParts = currentTab.url.split("/@");
  if (urlParts.length > 1) {
    let handlePart = urlParts[1].split("/")[0];
    channelHandle = "@" + handlePart;
  }
}

// Step 4: Click the "...more" button to open description popup
console.log("Looking for description expand button...");

let expandButton = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "button.yt-truncated-text__absolute-button" },
});

if (!expandButton) {
  // Try alternative selector
  expandButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "button[aria-label*='Description']" },
  });
}

if (!expandButton) {
  return {
    success: false,
    error:
      "Could not find description expand button. Make sure you're on a YouTube channel page.",
  };
}

// Click the expand button
console.log("Clicking description expand button...");
await dom_click({
  tabId: targetTabId,
  phantom: expandButton,
});

// Wait for popup to load
await new Promise((resolve) => setTimeout(resolve, 2000));

// Step 5: Extract information from the popup
console.log("Extracting channel information from popup...");

let aboutRenderer = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "ytd-about-channel-renderer" },
});

if (!aboutRenderer) {
  return {
    success: false,
    error: "Channel info popup did not open properly",
  };
}

// Extract channel name from page title
let channelName = currentTab.title;
if (channelName.includes(" - YouTube")) {
  channelName = channelName
    .replace(" - YouTube", "")
    .replace(/^\(\d+\)\s*/, "");
}

// Extract description
let descriptionEl = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "ytd-about-channel-renderer #description-container" },
});

let description = "";
if (descriptionEl) {
  let descText = await dom_getText({
    tabId: targetTabId,
    phantom: descriptionEl,
  });
  description = (
    typeof descText === "string"
      ? descText
      : descText.innerText || descText.textContent || ""
  ).trim();
}

// Extract stats from the additional info section
let additionalInfoEl = await dom_querySelector({
  tabId: targetTabId,
  phantom: {
    selector: "ytd-about-channel-renderer #additional-info-container",
  },
});

let subscribers = "";
let videoCount = "";
let totalViews = "";
let country = "";
let joinDate = "";

if (additionalInfoEl) {
  let infoText = await dom_getText({
    tabId: targetTabId,
    phantom: additionalInfoEl,
  });

  let fullText =
    typeof infoText === "string"
      ? infoText
      : infoText.innerText || infoText.textContent || "";

  // Parse the stats using regex
  let subscriberMatch = fullText.match(/([0-9.,KM]+\s+subscribers?)/i);
  if (subscriberMatch) subscribers = subscriberMatch[1];

  let videoMatch = fullText.match(/([0-9.,]+\s+videos?)/i);
  if (videoMatch) videoCount = videoMatch[1];

  let viewMatch = fullText.match(/([0-9.,]+\s+views?)/i);
  if (viewMatch) totalViews = viewMatch[1];

  let countryMatch = fullText.match(/\n\s*([A-Za-z\s]+)\s*\n.*Joined/);
  if (countryMatch) country = countryMatch[1].trim();

  let joinMatch = fullText.match(/(Joined\s+[A-Za-z]+\s+\d+,\s+\d+)/i);
  if (joinMatch) joinDate = joinMatch[1];
}

// Extract links
let linkElements = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: "ytd-about-channel-renderer #link-list-container a" },
});

let links = [];
if (linkElements && linkElements.length > 0) {
  for (let i = 0; i < linkElements.length; i++) {
    let linkEl = linkElements[i];
    let href = await dom_getAttribute({
      tabId: targetTabId,
      phantom: linkEl,
      attribute: "href",
    });

    // Get title from the link's innerText (already available in linkEl)
    let title = linkEl.innerText || "";

    if (href) {
      links.push({
        title: title,
        url: href,
      });
    }
  }
}

// Check for verification badge
let verificationBadge = await dom_querySelector({
  tabId: targetTabId,
  phantom: {
    selector:
      "ytd-c4-tabbed-header-renderer .badge-style-type-verified, .ytd-badge-supported-renderer[aria-label*='verified']",
  },
});

let isVerified = !!verificationBadge;

// Extract channel ID from page source if available
if (!channelId) {
  try {
    let pageSource = await dom_to_file({
      tabId: targetTabId,
      fileKey: "temp_channel_source",
    });

    // Search for channel ID in the captured DOM
    let channelIdMatch = await file_grep({
      fileKey: "temp_channel_source",
      pattern: "channel/UC[a-zA-Z0-9_-]{22}",
      options: { o: true, m: 1 },
    });

    if (channelIdMatch && channelIdMatch.includes("UC")) {
      channelId = channelIdMatch.match(/UC[a-zA-Z0-9_-]{22}/)[0];
    }

    // Clean up temp file
    await file_storage({ action: "delete", key: "temp_channel_source" });
  } catch (e) {
    console.log("Could not extract channel ID from page source");
  }
}

// Helper function to convert human-readable numbers to numeric values
function parseYouTubeNumber(text) {
  if (!text || typeof text !== "string") return null;

  // Extract numbers and multipliers (K, M, B)
  let match = text.match(/([0-9.,]+)\s*([KMB])?/i);
  if (!match) return null;

  // Remove commas from the number part
  let numberStr = match[1].replace(/,/g, "");
  let number = parseFloat(numberStr);

  if (isNaN(number)) return null;

  let multiplier = match[2] ? match[2].toUpperCase() : "";

  // Apply multiplier
  switch (multiplier) {
    case "K":
      return Math.round(number * 1000);
    case "M":
      return Math.round(number * 1000000);
    case "B":
      return Math.round(number * 1000000000);
    default:
      return Math.round(number);
  }
}

console.log("Channel info extraction completed successfully");

// Convert numeric fields
let subscribersNumeric = parseYouTubeNumber(subscribers);
let videoCountNumeric = parseYouTubeNumber(videoCount);
let totalViewsNumeric = parseYouTubeNumber(totalViews);

return {
  success: true,
  channelName: channelName,
  channelId: channelId,
  channelHandle: channelHandle,
  channelUrl: channelUrl,
  subscribers: subscribersNumeric,
  videoCount: videoCountNumeric,
  totalViews: totalViewsNumeric,
  isVerified: isVerified,
  description: description,
  country: country,
  joinDate: joinDate.replace("Joined", ""),
  links: links,
};
