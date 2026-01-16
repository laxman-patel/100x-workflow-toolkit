// YouTube Playlist Extraction Workflow
console.log("Starting YouTube playlist extraction workflow");

// Helper function to convert duration string to seconds
function durationToSeconds(durationStr) {
  if (!durationStr) return 0;

  const parts = durationStr.split(":").map((p) => parseInt(p, 10));
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1]; // MM:SS
  } else if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2]; // HH:MM:SS
  }
  return 0;
}

// Helper function to convert view count string to number
function viewsToNumber(viewsStr) {
  if (!viewsStr) return 0;

  const match = viewsStr.match(/([\d,\.]+)\s*([KMB]?)/i);
  if (!match) return 0;

  let num = parseFloat(match[1].replace(/,/g, ""));
  const unit = match[2].toUpperCase();

  switch (unit) {
    case "K":
      return Math.floor(num * 1000);
    case "M":
      return Math.floor(num * 1000000);
    case "B":
      return Math.floor(num * 1000000000);
    default:
      return Math.floor(num);
  }
}

// Helper function to convert relative date to ISO string
function relativeToISODate(relativeStr) {
  if (!relativeStr) return new Date().toISOString();

  const now = new Date();
  const match = relativeStr.match(
    /(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i,
  );

  if (!match) return now.toISOString();

  const amount = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();

  switch (unit) {
    case "second":
      now.setSeconds(now.getSeconds() - amount);
      break;
    case "minute":
      now.setMinutes(now.getMinutes() - amount);
      break;
    case "hour":
      now.setHours(now.getHours() - amount);
      break;
    case "day":
      now.setDate(now.getDate() - amount);
      break;
    case "week":
      now.setDate(now.getDate() - amount * 7);
      break;
    case "month":
      now.setMonth(now.getMonth() - amount);
      break;
    case "year":
      now.setFullYear(now.getFullYear() - amount);
      break;
  }

  return now.toISOString();
}

// Step 1: Find or navigate to playlist tab
let targetTabId = __inputs.tabId;

if (!targetTabId) {
  console.log("No tabId provided, searching for playlist tab");

  // Search for existing playlist tabs
  let playlistTabs = await tab_query({
    url: "*youtube.com/playlist?list=*",
  });

  if (playlistTabs && playlistTabs.length > 0) {
    targetTabId = playlistTabs[0].id;
    console.log("Found existing playlist tab:", targetTabId);
  } else {
    // Check if current tab is a playlist
    let activeTabs = await tab_query({ active: true });
    if (activeTabs && activeTabs.length > 0) {
      let activeTab = activeTabs[0];
      if (
        activeTab.url &&
        activeTab.url.includes("youtube.com/playlist?list=")
      ) {
        targetTabId = activeTab.id;
        console.log("Current active tab is playlist:", targetTabId);
      } else {
        return {
          error:
            "No YouTube playlist tab found. Please navigate to a YouTube playlist page first.",
          currentUrl: activeTab.url,
        };
      }
    } else {
      return { error: "No active tab found" };
    }
  }
}

// Step 2: Ensure we're on the correct tab
await tab_update({ tabId: targetTabId, active: true });
await wait(1000);

// Step 3: Extract playlist metadata from page header
console.log("Extracting playlist metadata");

// Extract playlist name and creator using workflow_execute for direct DOM access
let headerData = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    // Get playlist name from sidebar (more reliable than page header)
    let sidebarElement = document.querySelector('ytd-playlist-sidebar-primary-info-renderer');
    let playlistName = "Unknown Playlist";

    if (sidebarElement) {
      // Extract from sidebar text content
      let sidebarText = sidebarElement.textContent;
      // Playlist name is between "PLAY ALL" and the video count
      let match = sidebarText.match(/PLAY ALL[\\s\\S]*?([^\\n]+?)\\d+\\s*videos?/i);
      if (match && match[1]) {
        playlistName = match[1].trim();
      }
    }

    // Fallback to page header if sidebar extraction failed
    if (playlistName === "Unknown Playlist") {
      let nameElement = document.querySelector('yt-page-header-view-model h1 span') ||
                        document.querySelector('#title h1');
      if (nameElement) {
        playlistName = nameElement.textContent?.trim() || "Unknown Playlist";
      }
    }

    // Try multiple selectors for creator
    let creatorElement = document.querySelector('yt-content-metadata-view-model yt-avatar-stack-view-model a') ||
                         document.querySelector('ytd-playlist-sidebar-primary-info-renderer #owner-text a');

    let playlistCreator = creatorElement?.textContent?.trim() || "Unknown Creator";

    // Clean up creator text - remove "by" prefix if present (fixed regex)
    playlistCreator = playlistCreator.replace(/^by\\s+/i, '').trim();

    return {
      name: playlistName,
      creator: playlistCreator
    };
  `,
});

let playlistName = headerData?.name || "Unknown Playlist";
let playlistCreator = headerData?.creator || "Unknown Creator";

console.log("Playlist name:", playlistName);
console.log("Playlist creator:", playlistCreator);

// Extract video count and views from sidebar
let playlistSidebar = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "ytd-playlist-sidebar-primary-info-renderer" },
});

let numVideos = 0;
let totalViews = 0;

if (playlistSidebar) {
  let sidebarTextResult = await dom_getText({
    tabId: targetTabId,
    phantom: playlistSidebar,
  });

  let sidebarContent =
    typeof sidebarTextResult === "string"
      ? sidebarTextResult
      : sidebarTextResult?.innerText || sidebarTextResult?.textContent || "";

  // Extract video count and views
  let statsMatch = sidebarContent.match(
    /(\d+)\s*videos?\s*([\d,\.]+[KMB]?)\s*views?/i,
  );
  numVideos = statsMatch ? parseInt(statsMatch[1], 10) : 0;
  totalViews = statsMatch ? viewsToNumber(statsMatch[2]) : 0;
}

console.log("Playlist metadata extracted:", {
  name: playlistName,
  creator: playlistCreator,
  numVideos: numVideos,
  totalViews: totalViews,
});

// Step 4: Extract all video items
console.log("Extracting video items");

let videoRenderers = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: "ytd-playlist-video-renderer" },
  options: { maxElements: 200 },
});

if (!videoRenderers || videoRenderers.length === 0) {
  return { error: "No video items found in playlist" };
}

console.log("Found", videoRenderers.length, "video items");

// Step 5: Extract data from each video using workflow_execute for DOM access
let videos = [];

let extractionResult = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    let videoRenderers = document.querySelectorAll('ytd-playlist-video-renderer');
    let videos = [];

    for (let i = 0; i < videoRenderers.length; i++) {
      try {
        let renderer = videoRenderers[i];

        // Extract title and link
        let titleElement = renderer.querySelector('#video-title');
        let videoTitle = titleElement?.textContent?.trim() || "Unknown Title";
        let videoLink = titleElement?.href || "";

        // Extract thumbnail
        let thumbnailElement = renderer.querySelector('img');
        let videoThumbnail = thumbnailElement?.src || "";

        // Extract creator
        let creatorElement = renderer.querySelector('#channel-name a');
        let videoCreator = creatorElement?.textContent?.trim() || "Unknown Creator";

        // Extract duration
        let durationElement = renderer.querySelector('#text.ytd-thumbnail-overlay-time-status-renderer');
        let durationStr = durationElement?.textContent?.trim() || "";

        // Extract metadata text (contains views and date)
        let metadataElement = renderer.querySelector('#metadata');
        let metadataText = metadataElement?.textContent?.trim() || "";

        videos.push({
          title: videoTitle,
          link: videoLink,
          thumbnail: videoThumbnail,
          creator: videoCreator,
          duration: durationStr,
          metadata: metadataText
        });
      } catch (error) {
        console.log("Error extracting video", i + 1, ":", error.message);
      }
    }

    return videos;
  `,
});

if (!extractionResult || !Array.isArray(extractionResult)) {
  return { error: "Failed to extract video data from DOM" };
}

console.log("Extracted", extractionResult.length, "videos from DOM");

// Process each video to convert data types
for (let video of extractionResult) {
  try {
    // Parse duration
    let videoDuration = durationToSeconds(video.duration);

    // Parse views from metadata
    let videoViews = 0;
    let viewsMatch = video.metadata.match(/([\d,\.]+[KMB]?)\s*views?/i);
    if (viewsMatch) {
      videoViews = viewsToNumber(viewsMatch[1]);
    }

    // Parse published date from metadata
    let publishedDate = new Date().toISOString();
    let dateMatch = video.metadata.match(
      /(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago/i,
    );
    if (dateMatch) {
      publishedDate = relativeToISODate(dateMatch[0]);
    }

    videos.push({
      video_title: video.title,
      video_thumbnail: video.thumbnail,
      video_creator: video.creator,
      video_views: videoViews,
      published_date: publishedDate,
      video_link: video.link,
      video_duration: videoDuration,
    });

    console.log("Processed video:", video.title);
  } catch (error) {
    console.log("Error processing video:", error.message);
  }
}

console.log("Extraction complete. Found", videos.length, "videos");

// Step 6: Return final result
return {
  playlist_name: playlistName,
  playlist_creator: playlistCreator,
  num_videos: numVideos,
  total_views: totalViews,
  videos: videos,
};
