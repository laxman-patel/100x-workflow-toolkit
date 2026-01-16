// YouTube search results video card extractor
// Only works on URLs matching: https://www.youtube.com/results?search_query=...

console.log(
  "Starting YouTube search results extraction for",
  __inputs.num_video_cards,
  "video cards",
);

// Function to convert view count abbreviations to numbers
function convertViewsToNumber(viewsText) {
  if (!viewsText) return "0";

  // Remove "views" and clean up
  let cleanText = viewsText.replace(/\s*views?\s*/i, "").trim();

  // Handle different formats
  let multiplier = 1;
  let numberPart = cleanText;

  // Check for abbreviations (case insensitive)
  if (/k$/i.test(cleanText)) {
    multiplier = 1000;
    numberPart = cleanText.replace(/k$/i, "");
  } else if (/m$/i.test(cleanText)) {
    multiplier = 1000000;
    numberPart = cleanText.replace(/m$/i, "");
  } else if (/crore$/i.test(cleanText)) {
    multiplier = 10000000; // 1 crore = 10 million
    numberPart = cleanText.replace(/\s*crore$/i, "");
  } else if (/lakh$/i.test(cleanText)) {
    multiplier = 100000; // 1 lakh = 100 thousand
    numberPart = cleanText.replace(/\s*lakh$/i, "");
  }

  // Parse the number part
  let number = parseFloat(numberPart);
  if (isNaN(number)) return "0";

  // Calculate final number and format with commas
  let finalNumber = Math.round(number * multiplier);
  return finalNumber.toLocaleString();
}

// Function to convert duration string to seconds
// Handles formats: "9:19" (mm:ss), "1:07:14" (hh:mm:ss), "27:51" (mm:ss)
function convertDurationToSeconds(durationText) {
  if (!durationText) return "0";

  let cleanText = durationText.trim();
  let parts = cleanText.split(":").map((p) => parseInt(p, 10));

  // Filter out NaN values
  parts = parts.filter((p) => !isNaN(p));

  if (parts.length === 0) return "0";

  let totalSeconds = 0;

  if (parts.length === 3) {
    // hh:mm:ss format
    totalSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    // mm:ss format
    totalSeconds = parts[0] * 60 + parts[1];
  } else if (parts.length === 1) {
    // just seconds
    totalSeconds = parts[0];
  }

  return totalSeconds.toLocaleString();
}

// Determine which tab to use
let targetTabId = __inputs.tabId;

if (!targetTabId) {
  console.log("No tabId provided, searching for YouTube search results tab");

  // Get all tabs
  let tabs = await tab_query({});

  // Find YouTube search results tab
  let youtubeTab = tabs.find(
    (tab) => tab.url && tab.url.includes("youtube.com/results?search_query="),
  );

  if (!youtubeTab) {
    return {
      error:
        "No YouTube search results tab found. Please navigate to https://www.youtube.com/results?search_query=... first",
      searchedTabs: tabs.length,
    };
  }

  targetTabId = youtubeTab.id;
  console.log("Found YouTube search results tab:", targetTabId);
} else {
  // Verify the provided tab is a YouTube search results page
  let tabs = await tab_query({});
  let targetTab = tabs.find((tab) => tab.id === targetTabId);

  if (!targetTab) {
    return {
      error: "Provided tabId not found",
      tabId: targetTabId,
    };
  }

  if (
    !targetTab.url ||
    !targetTab.url.includes("youtube.com/results?search_query=")
  ) {
    return {
      error:
        "Provided tab is not a YouTube search results page. URL must match: https://www.youtube.com/results?search_query=...",
      actualUrl: targetTab.url,
      tabId: targetTabId,
    };
  }

  console.log("Using provided YouTube search results tab:", targetTabId);
}

// Extract all video data in a single DOM execution for efficiency
// Filters out YouTube Shorts (duration <= 60s or has shorts indicators)
let extractionResult = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    let numCards = ${__inputs.num_video_cards};
    let cards = document.querySelectorAll('ytd-video-renderer');

    if (!cards || cards.length === 0) {
      return { error: "No video cards found", count: 0 };
    }

    // Helper to parse duration string to seconds
    function parseDurationToSeconds(durationText) {
      if (!durationText) return 0;
      let parts = durationText.trim().split(':').map(p => parseInt(p, 10)).filter(p => !isNaN(p));
      if (parts.length === 0) return 0;
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return parts[0];
    }

    let results = [];
    let skippedShorts = 0;

    // Iterate through all cards to find enough regular videos
    for (let i = 0; i < cards.length && results.length < numCards; i++) {
      let card = cards[i];

      // Skip if card has shorts indicators
      let videoLink = card.querySelector('#video-title')?.getAttribute('href') || '';
      if (videoLink.includes('/shorts/')) {
        skippedShorts++;
        continue;
      }

      // Check for shorts badge or overlay
      let shortsOverlay = card.querySelector('[overlay-style="SHORTS"], .ytd-thumbnail-overlay-time-status-renderer[overlay-style="SHORTS"]');
      if (shortsOverlay) {
        skippedShorts++;
        continue;
      }

      // Extract duration from thumbnail overlay
      let durationEl = card.querySelector('ytd-thumbnail-overlay-time-status-renderer span#text, .badge-shape__text');
      let duration = durationEl ? durationEl.textContent.trim() : null;

      // Skip if duration is 60 seconds or less (likely a Short)
      let durationSeconds = parseDurationToSeconds(duration);
      if (durationSeconds > 0 && durationSeconds <= 60) {
        skippedShorts++;
        continue;
      }

      // Extract title from #video-title attribute or text
      let titleEl = card.querySelector('#video-title');
      let title = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent.trim()) : null;

      // Extract channel name
      let channelEl = card.querySelector('ytd-channel-name #text a, ytd-channel-name #text');
      let channel = channelEl ? channelEl.textContent.trim() : null;

      // Extract views - first inline-metadata-item
      let viewsEl = card.querySelector('.inline-metadata-item');
      let views = viewsEl ? viewsEl.textContent.trim() : null;

      // Extract video ID from href
      let videoId = '';
      if (videoLink) {
        let match = videoLink.match(/v=([^&]+)/);
        if (match) {
          videoId = match[1];
        }
      }

      if (title && channel) {
        results.push({
          title: title,
          channel_name: channel,
          views_raw: views,
          duration: duration || "",
          url: videoId ? 'https://www.youtube.com/watch?v=' + videoId : '',
          videoId: videoId
        });
      }
    }

    return { videos: results, totalCards: cards.length, skippedShorts: skippedShorts };
  `,
});

if (!extractionResult || extractionResult.error) {
  return {
    error: extractionResult?.error || "Failed to extract video data",
    tabId: targetTabId,
  };
}

console.log(
  "Found",
  extractionResult.totalCards,
  "video cards, skipped",
  extractionResult.skippedShorts,
  "shorts, extracted",
  extractionResult.videos.length,
  "regular videos",
);

if (!extractionResult.videos || extractionResult.videos.length === 0) {
  return {
    error: "No video data could be extracted from any cards",
    tabId: targetTabId,
    cardsFound: extractionResult.totalCards,
  };
}

// Convert views and duration, format final output
let extractedVideos = extractionResult.videos.map((video) => ({
  title: video.title,
  channel_name: video.channel_name,
  num_views: convertViewsToNumber(video.views_raw),
  duration: convertDurationToSeconds(video.duration),
  url: video.url,
  videoId: video.videoId,
}));

console.log(
  "Extraction complete. Successfully extracted",
  extractedVideos.length,
  "videos",
);

return {
  videos: extractedVideos,
  count: extractedVideos.length,
  tabId: targetTabId,
  skippedShorts: extractionResult.skippedShorts,
};
