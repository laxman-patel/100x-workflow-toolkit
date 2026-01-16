console.log("Starting YouTube channel videos extraction workflow");

// Helper function to convert duration to seconds
function durationToSeconds(duration) {
  if (!duration) return 0;

  const parts = duration.split(":").map(Number);
  if (parts.length === 2) {
    // MM:SS format
    return parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    // HH:MM:SS format
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

// Helper function to convert views text to number
function viewsToNumber(viewsText) {
  if (!viewsText) return 0;

  const text = viewsText.toLowerCase().replace(/[,\s]/g, "");
  const match = text.match(/(\d+(?:\.\d+)?)(k|m|b)?/);

  if (!match) return 0;

  let number = parseFloat(match[1]);
  const suffix = match[2];

  switch (suffix) {
    case "k":
      number *= 1000;
      break;
    case "m":
      number *= 1000000;
      break;
    case "b":
      number *= 1000000000;
      break;
  }

  return Math.floor(number);
}

// Helper function to convert relative date to ISO date
function relativeToDate(relativeText) {
  if (!relativeText) return new Date().toISOString().split("T")[0];

  const now = new Date();
  const text = relativeText.toLowerCase();

  if (text.includes("hour")) {
    const hours = parseInt(text.match(/(\d+)/)?.[1] || "1");
    now.setHours(now.getHours() - hours);
  } else if (text.includes("day")) {
    const days = parseInt(text.match(/(\d+)/)?.[1] || "1");
    now.setDate(now.getDate() - days);
  } else if (text.includes("week")) {
    const weeks = parseInt(text.match(/(\d+)/)?.[1] || "1");
    now.setDate(now.getDate() - weeks * 7);
  } else if (text.includes("month")) {
    const months = parseInt(text.match(/(\d+)/)?.[1] || "1");
    now.setMonth(now.getMonth() - months);
  } else if (text.includes("year")) {
    const years = parseInt(text.match(/(\d+)/)?.[1] || "1");
    now.setFullYear(now.getFullYear() - years);
  }

  return now.toISOString().split("T")[0];
}

// Get inputs with defaults
let targetTabId = __inputs.tabId;
const numVideos = __inputs.num_videos;
const sortBy = __inputs.sort_by || "Latest";

console.log("Input parameters:", { numVideos, sortBy, targetTabId });

// Step 1: Find or navigate to YouTube channel videos page
if (!targetTabId) {
  console.log("No tabId provided, searching for YouTube channel videos page");

  let tabs = await tab_query({
    url: "*youtube.com/@*/videos*",
  });

  if (tabs && tabs.length > 0) {
    targetTabId = tabs[0].id;
    console.log("Found existing YouTube channel videos tab:", targetTabId);
  } else {
    // Try to find any YouTube channel page and navigate to videos
    tabs = await tab_query({
      url: "*youtube.com/@*",
    });

    if (tabs && tabs.length > 0) {
      targetTabId = tabs[0].id;
      console.log(
        "Found YouTube channel tab, navigating to videos page:",
        targetTabId,
      );

      // Navigate to videos page
      let currentUrl = tabs[0].url;
      if (!currentUrl.includes("/videos")) {
        let videosUrl = currentUrl.replace(/\/[^\/]*$/, "") + "/videos";
        await tab_update({
          tabId: targetTabId,
          url: videosUrl,
        });

        // Wait for navigation
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    } else {
      return {
        success: false,
        error:
          "No YouTube channel page found. Please navigate to a YouTube channel videos page first.",
        videos: [],
        totalExtracted: 0,
        sortUsed: sortBy,
      };
    }
  }
}

// Verify the tab URL matches the expected pattern
let currentTab = await tab_query({});
let targetTab = currentTab.find((tab) => tab.id === targetTabId);

if (
  !targetTab ||
  !targetTab.url.includes("youtube.com/@") ||
  !targetTab.url.includes("/videos")
) {
  return {
    success: false,
    error:
      "Current tab is not a YouTube channel videos page. Expected URL pattern: https://www.youtube.com/@{channel_name}/videos",
    videos: [],
    totalExtracted: 0,
    sortUsed: sortBy,
  };
}

console.log("Working with tab:", targetTab.url);

// Step 2: Switch to the specified sort filter
console.log("Setting sort filter to:", sortBy);

// Find and click the appropriate filter chip
let filterChips = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: "yt-chip-cloud-chip-renderer" },
});

if (!filterChips || filterChips.length === 0) {
  console.log(
    "Warning: Could not find filter chips, proceeding with current sort",
  );
} else {
  let targetChip = null;

  for (let chip of filterChips) {
    if (chip.innerText && chip.innerText.trim() === sortBy) {
      targetChip = chip;
      break;
    }
  }

  if (targetChip && !targetChip.attributes.selected) {
    console.log("Clicking sort filter:", sortBy);
    await dom_click({
      tabId: targetTabId,
      phantom: { selector: targetChip.selector, index: targetChip.index },
    });

    // Wait for filter to apply
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } else {
    console.log("Sort filter already selected or not found:", sortBy);
  }
}

// Step 3: Extract videos with infinite scrolling
console.log("Starting video extraction with infinite scrolling");

let allVideos = [];
let previousVideoCount = 0;
let scrollAttempts = 0;
const maxScrollAttempts = 50; // Prevent infinite loops

while (true) {
  // Get current videos on page
  let videoElements = await dom_querySelectorAll({
    tabId: targetTabId,
    phantom: { selector: "ytd-rich-item-renderer" },
    options: { maxElements: 200 },
  });

  if (!videoElements || videoElements.length === 0) {
    console.log("No video elements found");
    break;
  }

  console.log("Found", videoElements.length, "video elements on page");

  // Extract data from new videos using inline DOM execution
  for (let i = previousVideoCount; i < videoElements.length; i++) {
    try {
      let videoData = await workflow_execute({
        tabId: targetTabId,
        context: "tab-document",
        code: `
          let videoElement = document.querySelectorAll('ytd-rich-item-renderer')[${i}];
          if (!videoElement) return null;

          let titleElement = videoElement.querySelector('#video-title');
          let title = titleElement ? titleElement.textContent.trim() : null;

          let metadataLine = videoElement.querySelector('#metadata-line');
          let viewsText = null;
          let publishedText = null;
          if (metadataLine) {
            let spans = metadataLine.querySelectorAll('span');
            if (spans.length >= 2) {
              viewsText = spans[0].textContent.trim();
              publishedText = spans[1].textContent.trim();
            }
          }

          let durationElement = videoElement.querySelector('ytd-thumbnail-overlay-time-status-renderer span');
          let duration = durationElement ? durationElement.textContent.trim() : null;

          let thumbnailElement = videoElement.querySelector('ytd-thumbnail img');
          let thumbnail = thumbnailElement ? thumbnailElement.src : null;

          let linkElement = videoElement.querySelector('a#video-title-link');
          let videoUrl = linkElement ? linkElement.href : null;

          return {
            title: title,
            viewsText: viewsText,
            publishedText: publishedText,
            duration: duration,
            thumbnail: thumbnail,
            videoUrl: videoUrl
          };
        `,
      });

      // Only add video if we have essential data
      if (videoData && videoData.title && videoData.videoUrl) {
        let video = {
          title: videoData.title,
          views: viewsToNumber(videoData.viewsText),
          thumbnail: videoData.thumbnail,
          duration: durationToSeconds(videoData.duration),
          publishedDate: relativeToDate(videoData.publishedText),
          videoUrl: videoData.videoUrl,
        };

        allVideos.push(video);
        console.log("Extracted video:", videoData.title);

        // Check if we've reached the target number
        if (numVideos && allVideos.length >= numVideos) {
          console.log("Reached target number of videos:", numVideos);
          break;
        }
      }
    } catch (error) {
      console.log("Error extracting video at index", i, ":", error.message);
      continue;
    }
  }

  // Check if we've reached the target number
  if (numVideos && allVideos.length >= numVideos) {
    break;
  }

  // Check if we found new videos
  if (videoElements.length === previousVideoCount) {
    scrollAttempts++;
    if (scrollAttempts >= 3) {
      console.log("No new videos found after scrolling, stopping");
      break;
    }
  } else {
    scrollAttempts = 0;
    previousVideoCount = videoElements.length;
  }

  // Check scroll attempt limit
  if (scrollAttempts >= maxScrollAttempts) {
    console.log("Maximum scroll attempts reached, stopping");
    break;
  }

  // Scroll to load more videos
  console.log("Scrolling to load more videos...");
  await dom_scroll({
    tabId: targetTabId,
    phantom: { selector: "ytd-rich-grid-renderer" },
    direction: "down",
    pixels: 1000,
  });

  // Wait for new videos to load
  await new Promise((resolve) => setTimeout(resolve, 2000));
}

// Trim to requested number if specified
if (numVideos && allVideos.length > numVideos) {
  allVideos = allVideos.slice(0, numVideos);
}

console.log("Extraction complete. Total videos extracted:", allVideos.length);

return {
  success: true,
  videos: allVideos,
  totalExtracted: allVideos.length,
  sortUsed: sortBy,
};
