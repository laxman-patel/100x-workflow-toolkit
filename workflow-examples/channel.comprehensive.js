console.log("Starting comprehensive YouTube channel analysis...");

// Determine target tab
let targetTabId = __inputs.tabId;
if (!targetTabId) {
  let activeTab = await tab_getActive();
  if (!activeTab) {
    return {
      success: false,
      error: "No active tab found and no tabId provided",
    };
  }
  targetTabId = activeTab.id;
}

console.log("Using tab ID:", targetTabId);

// Step 1: Extract channel information
console.log("Extracting channel information...");
let channelInfoResult = await workflow_execute({
  tabId: targetTabId,
  workflowName: "youtube.com/channel/info/extract",
  context: "tab-document",
  inputs: { tabId: targetTabId },
});

if (!channelInfoResult || !channelInfoResult.success) {
  return {
    success: false,
    error:
      "Failed to extract channel information: " +
      (channelInfoResult?.error || "Unknown error"),
  };
}

console.log(
  "Channel info extracted successfully:",
  channelInfoResult.channelInfo?.name,
);

// Step 2: Extract video list with optional parameters
console.log("Extracting video list...");
let videoInputs = { tabId: targetTabId };

// Pass through num_videos if provided (empty string or undefined = extract all)
if (__inputs.num_videos !== undefined) {
  videoInputs.num_videos = __inputs.num_videos;
}

// Pass through sort_by if provided (empty string or undefined = default sorting)
if (__inputs.sort_by !== undefined) {
  videoInputs.sort_by = __inputs.sort_by;
}

console.log("Video extraction inputs:", videoInputs);

let videosResult = await workflow_execute({
  tabId: targetTabId,
  workflowName: "youtube.com/channel/videos/extract",
  context: "tab-document",
  inputs: videoInputs,
});

if (!videosResult || !videosResult.success) {
  return {
    success: false,
    error:
      "Failed to extract video list: " +
      (videosResult?.error || "Unknown error"),
  };
}

console.log(
  "Videos extracted successfully:",
  videosResult.videos?.length,
  "videos found",
);

// Step 3: Compute comprehensive analysis
console.log("Computing comprehensive analysis...");
let videos = videosResult.videos || [];
let analysis = {
  totalVideos: videos.length,
  averageViews: 0,
  mostViewedVideo: null,
  recentVideos: [],
  uploadFrequency: "Unknown",
};

if (videos.length > 0) {
  // Calculate average views
  let totalViews = 0;
  let validViewCounts = 0;
  let maxViews = 0;
  let mostViewed = null;

  for (let video of videos) {
    // Handle view count - can be number or string
    let viewCount = 0;

    if (typeof video.views === "number") {
      viewCount = video.views;
    } else if (typeof video.views === "string") {
      let viewText = video.views;
      if (viewText.includes("M")) {
        viewCount = parseFloat(viewText.replace(/[^\d.]/g, "")) * 1000000;
      } else if (viewText.includes("K")) {
        viewCount = parseFloat(viewText.replace(/[^\d.]/g, "")) * 1000;
      } else {
        viewCount = parseInt(viewText.replace(/[^\d]/g, "")) || 0;
      }
    }

    if (viewCount > 0) {
      totalViews += viewCount;
      validViewCounts++;

      if (viewCount > maxViews) {
        maxViews = viewCount;
        mostViewed = video;
      }
    }
  }

  if (validViewCounts > 0) {
    analysis.averageViews = Math.round(totalViews / validViewCounts);
  }

  analysis.mostViewedVideo = mostViewed;

  // Get recent videos (first 5, assuming they're sorted by upload time)
  analysis.recentVideos = videos.slice(0, 5);

  // Estimate upload frequency based on recent videos
  if (videos.length >= 2) {
    let recentCount = Math.min(10, videos.length);
    analysis.uploadFrequency = `Approximately ${recentCount} recent videos analyzed`;
  }
}

// Step 4: Return comprehensive result
let result = {
  success: true,
  channelInfo: channelInfoResult,
  videos: videos,
  analysis: analysis,
};

console.log("Comprehensive analysis completed successfully");
console.log("Channel:", result.channelInfo?.name);
console.log("Total videos:", result.analysis.totalVideos);
console.log("Average views:", result.analysis.averageViews);
console.log("Most viewed:", result.analysis.mostViewedVideo?.title);

return result;
