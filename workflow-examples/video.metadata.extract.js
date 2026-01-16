console.log("Starting YouTube video metadata extraction...");

// Step 1: Validate or find appropriate YouTube watch tab
let targetTabId = __inputs.tabId;
let targetTab = null;

if (targetTabId) {
  // Check if provided tab is a YouTube watch page
  let tabs = await tab_query({});
  targetTab = tabs.find((tab) => tab.id === targetTabId);

  if (!targetTab || !targetTab.url.includes("youtube.com/watch")) {
    console.log(
      "Provided tab is not a YouTube watch page, searching for one...",
    );
    targetTabId = null;
  }
}

if (!targetTabId) {
  // Search for existing YouTube watch tab
  let youtubeTabs = await tab_query({ url: "*://www.youtube.com/watch*" });

  if (youtubeTabs.length === 0) {
    return {
      success: false,
      error:
        "No YouTube watch page found. Please navigate to a YouTube video first.",
    };
  }

  targetTab = youtubeTabs[0];
  targetTabId = targetTab.id;
  console.log("Found YouTube watch tab:", targetTab.url);
}

// Step 2: Make tab active and wait for load
await tab_update({ tabId: targetTabId, active: true });
await new Promise((resolve) => setTimeout(resolve, 2000));

// Step 3: Extract video URL and ID
let videoUrl = targetTab.url;
let videoIdMatch = videoUrl.match(/[?&]v=([^&]+)/);
let videoId = videoIdMatch ? videoIdMatch[1] : null;

if (!videoId) {
  return {
    success: false,
    error: "Could not extract video ID from URL: " + videoUrl,
  };
}

console.log("Extracting metadata for video ID:", videoId);

// Step 4: Extract content metadata
let videoTitle = "";
let channelName = "";
let channelHandle = "";
let subscriberCountFormatted = "";
let videoDescription = "";
let viewCountFormatted = "";
let publishDate = "";

try {
  // Video title - use innerText from querySelector result directly
  let titleElement = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "ytd-watch-metadata h1 yt-formatted-string" },
  });
  if (titleElement && titleElement.innerText) {
    videoTitle = titleElement.innerText.trim();
  }
  console.log("Title extracted:", videoTitle);

  // Channel name and handle
  let channelElement = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "ytd-channel-name #text a" },
  });
  if (channelElement) {
    if (channelElement.innerText) {
      channelName = channelElement.innerText.trim();
    }
    if (channelElement.attributes && channelElement.attributes.href) {
      let href = channelElement.attributes.href;
      if (href.includes("/@")) {
        channelHandle = href.split("/@")[1];
      }
    }
  }
  console.log("Channel extracted:", channelName, "Handle:", channelHandle);

  // Subscriber count
  let subElement = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "#owner-sub-count" },
  });
  if (subElement && subElement.innerText) {
    subscriberCountFormatted = subElement.innerText.trim();
  }
  console.log("Subscribers extracted:", subscriberCountFormatted);

  // Video description - first extract views from truncated description, then expand

  // Step 1: Extract views and publish date from truncated description (contains "74K views • 1 day ago")
  let truncatedDesc = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "#description-inner" },
  });

  let viewsAndDate = "";
  if (truncatedDesc && truncatedDesc.innerText) {
    viewsAndDate = truncatedDesc.innerText.trim();
    console.log(
      "Truncated description for views extraction:",
      viewsAndDate.substring(0, 100),
    );
  }

  // Step 2: Check if description is truncated and expand if needed
  // Look for the "...more" button which indicates truncated description
  let moreButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "tp-yt-paper-button#expand" },
  });

  if (moreButton) {
    console.log("Found '...more' button, clicking to expand description");
    try {
      await dom_click({
        tabId: targetTabId,
        phantom: { selector: "tp-yt-paper-button#expand" },
        events: [{ action: "click" }],
      });
      console.log("Clicked '...more' button to expand");

      // Wait for expansion animation
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } catch (e) {
      console.log("Could not click '...more' button:", e.message);
    }
  } else {
    console.log(
      "No '...more' button found, description may already be expanded",
    );
  }

  // Step 3: Extract the full expanded description using text node traversal
  // This method extracts all text nodes to avoid truncation issues with innerText
  let descResult = await workflow_execute({
    tabId: targetTabId,
    context: "tab-document",
    code: `
      let expanded = document.querySelector('#expanded');
      if (!expanded) {
        return {error: "Expanded container not found", description: ""};
      }

      // Recursively get all text nodes
      function getAllTextNodes(element) {
        let texts = [];
        for (let child of element.childNodes) {
          if (child.nodeType === 3) { // Text node
            let text = child.textContent.trim();
            if (text.length > 0) {
              texts.push(text);
            }
          } else if (child.nodeType === 1) { // Element node
            texts = texts.concat(getAllTextNodes(child));
          }
        }
        return texts;
      }

      let textNodes = getAllTextNodes(expanded);
      let fullText = textNodes.join(' ').replace(/\\s+/g, ' ').trim();

      return {description: fullText, length: fullText.length};
    `,
  });

  if (descResult && descResult.description) {
    videoDescription = descResult.description;
    console.log(
      "Extracted full description via text nodes, length:",
      descResult.length,
    );
  } else {
    console.log(
      "Failed to extract description:",
      descResult ? descResult.error : "No result",
    );
  }

  // Clean up the description - remove UI elements
  if (videoDescription) {
    // Remove "Show less" text if present at the end
    videoDescription = videoDescription.replace(/\s*Show less\s*$/i, "").trim();
    // Remove "...more" text if still present
    videoDescription = videoDescription
      .replace(/\s*\.\.\.more\s*$/i, "")
      .trim();
    // Remove ellipsis if present
    videoDescription = videoDescription.replace(/\s*…\s*$/i, "").trim();
  }
  console.log("Final description length:", videoDescription.length);

  // Step 4: Extract views and date from the truncated/full description
  // Views are in format "74K views" or "1,234 views"
  let viewMatch = viewsAndDate.match(/([0-9,.]+[KMB]?)\s+views/i);
  if (viewMatch) {
    viewCountFormatted = viewMatch[1];
    console.log("Views extracted from description:", viewCountFormatted);
  }

  // Publish date is in format "1 day ago", "2 weeks ago", etc.
  let dateMatch = viewsAndDate.match(
    /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i,
  );
  if (dateMatch) {
    publishDate = dateMatch[0];
    console.log("Publish date extracted:", publishDate);
  }
} catch (error) {
  console.log("Error extracting content metadata:", error.message);
}

// Step 5: Extract engagement metrics
let likeCountFormatted = "";
let isLiked = false;

try {
  // Extract view count from #view-count aria-label
  let viewCountElement = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "#view-count" },
  });

  if (
    viewCountElement &&
    viewCountElement.attributes &&
    viewCountElement.attributes["aria-label"]
  ) {
    let ariaLabel = viewCountElement.attributes["aria-label"];
    // Extract number from "52,795 views  "
    let viewMatch = ariaLabel.match(/([0-9,.]+)\s+views/i);
    if (viewMatch) {
      viewCountFormatted = viewMatch[1];
      console.log("Views extracted from #view-count:", viewCountFormatted);
    }
  }

  // Like count and state - extract from aria-label of like button
  let likeButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: {
      selector: "like-button-view-model button[aria-label*='like this video']",
    },
  });

  if (
    likeButton &&
    likeButton.attributes &&
    likeButton.attributes["aria-label"]
  ) {
    let ariaLabel = likeButton.attributes["aria-label"];
    // Extract number from "like this video along with 3,769 other people"
    let likeMatch = ariaLabel.match(/with\s+([0-9,.]+)\s+other/i);
    if (likeMatch) {
      likeCountFormatted = likeMatch[1];
    }

    // Check if liked (aria-pressed="true")
    if (likeButton.attributes["aria-pressed"] === "true") {
      isLiked = true;
    }

    console.log(
      "Likes extracted from aria-label:",
      likeCountFormatted,
      "isLiked:",
      isLiked,
    );
  }
} catch (error) {
  console.log("Error extracting engagement metrics:", error.message);
}

// Step 6: Extract subscription state - check for "Unsubscribe" in aria-label
let isSubscribed = false;

try {
  let subscribeButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "ytd-subscribe-button-renderer button" },
  });

  if (subscribeButton && subscribeButton.attributes) {
    // If aria-label contains "Unsubscribe", user is subscribed
    let ariaLabel = subscribeButton.attributes["aria-label"] || "";
    isSubscribed = ariaLabel.toLowerCase().includes("unsubscribe");
    console.log("Subscribe button aria-label:", ariaLabel);
  }
  console.log("Subscription state:", isSubscribed);
} catch (error) {
  console.log("Error checking subscription state:", error.message);
}

// Step 6b: Extract comment count
let commentCountFormatted = "";

try {
  // Scroll down slightly to load comments section
  await dom_scroll({
    tabId: targetTabId,
    phantom: { selector: "body" },
    direction: "down",
    pixels: 500,
  });

  // Wait for comments to load
  await new Promise((resolve) => setTimeout(resolve, 1500));

  let commentHeader = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "ytd-comments-header-renderer #count" },
  });

  if (commentHeader && commentHeader.innerText) {
    // Extract number from "495 Comments"
    let match = commentHeader.innerText.match(/([0-9,.KMB]+)/i);
    if (match) {
      commentCountFormatted = match[1];
    }
  }
  console.log("Comments extracted:", commentCountFormatted);
} catch (error) {
  console.log("Error extracting comment count:", error.message);
}

// Step 7: Extract technical metadata
let duration = "";
let thumbnailUrl = "";
let hasTranscript = false;

try {
  // Check for transcript availability
  let transcriptButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: {
      selector:
        "[aria-label*='transcript' i], [aria-label*='Show transcript' i]",
    },
  });
  hasTranscript = !!transcriptButton;

  // Generate thumbnail URL from video ID
  thumbnailUrl = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
} catch (error) {
  console.log("Error extracting technical metadata:", error.message);
}

// Step 8: Extract automation state
let isLoggedIn = false;

try {
  // Check if user is logged in by looking for profile/avatar
  let profileButton = await dom_querySelector({
    tabId: targetTabId,
    phantom: { selector: "#avatar-btn, ytd-topbar-menu-button-renderer" },
  });
  isLoggedIn = !!profileButton;
} catch (error) {
  console.log("Error checking login state:", error.message);
}

// Step 9: Parse numeric values from formatted strings
function parseCount(formatted) {
  if (!formatted) return 0;

  let cleaned = formatted.replace(/[,\s]/g, "").toUpperCase();
  let multiplier = 1;

  if (cleaned.includes("K")) {
    multiplier = 1000;
    cleaned = cleaned.replace("K", "");
  } else if (cleaned.includes("M")) {
    multiplier = 1000000;
    cleaned = cleaned.replace("M", "");
  } else if (cleaned.includes("B")) {
    multiplier = 1000000000;
    cleaned = cleaned.replace("B", "");
  }

  let num = parseFloat(cleaned);
  return isNaN(num) ? 0 : Math.round(num * multiplier);
}

// Step 10: Publish date already extracted in Step 4 from viewsAndDate
// If not found, try extracting from full description as fallback
if (!publishDate && videoDescription) {
  let dateMatch = videoDescription.match(
    /(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i,
  );
  if (dateMatch) {
    publishDate = dateMatch[0];
  }
}

// Step 11: Compile final result
let result = {
  success: true,
  tabId: targetTabId,
  videoUrl: videoUrl,
  content: {
    videoTitle: videoTitle,
    videoDescription: videoDescription,
    tags: [], // Not easily extractable from DOM
    category: "", // Not easily extractable from DOM
    channelName: channelName,
    channelId: "", // Would need API call
    channelHandle: channelHandle,
    publishDate: publishDate,
  },
  engagement: {
    viewCount: parseCount(viewCountFormatted),
    likeCount: parseCount(likeCountFormatted),
    commentCount: parseCount(commentCountFormatted),
    subscriberCount: parseCount(subscriberCountFormatted),
  },
  technical: {
    videoId: videoId,
    duration: duration,
    durationSeconds: 0,
    resolution: "", // Not easily extractable
    chapters: [], // Would need specific chapter detection
    hasTranscript: hasTranscript,
    thumbnailUrl: thumbnailUrl,
    hasEndScreens: false, // Not easily detectable
  },
  state: {
    isLoggedIn: isLoggedIn,
    privacyStatus: "public", // Assume public if accessible
    isAgeRestricted: false, // Would show warning if restricted
    isAdPlaying: false, // Not easily detectable
    isLiked: isLiked,
    isSubscribed: isSubscribed,
  },
  extractedAt: new Date().toISOString(),
};

console.log("Successfully extracted YouTube video metadata");
console.log("Title:", result.content.videoTitle);
console.log("Channel:", result.content.channelName);
console.log("Views:", result.engagement.viewCount);
console.log("Likes:", result.engagement.likeCount);

return result;
