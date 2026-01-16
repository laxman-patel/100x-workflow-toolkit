console.log("Starting comprehensive YouTube video analysis...");

// Get tab ID - use provided or active tab
let targetTabId = __inputs.tabId;
if (!targetTabId) {
  let activeTab = await tab_getActive();
  if (!activeTab || !activeTab.url.includes("youtube.com/watch")) {
    return {
      success: false,
      error:
        "No YouTube video tab provided and active tab is not a YouTube video",
    };
  }
  targetTabId = activeTab.id;
}

console.log("Using tab ID:", targetTabId);

// Extract video ID from URL for reference
let tabInfo = await tab_query({});
let videoTab = tabInfo.find((tab) => tab.id === targetTabId);
let videoId = null;
if (videoTab && videoTab.url) {
  let urlMatch = videoTab.url.match(/[?&]v=([^&]+)/);
  videoId = urlMatch ? urlMatch[1] : null;
}

console.log("Video ID:", videoId);

// Initialize results object
let analysisResult = {
  success: false,
  videoId: videoId,
  metadata: null,
  comments: null,
  transcript: null,
  analysis: {},
  extractionTimestamp: new Date().toISOString(),
};

// Step 1: Extract video metadata
console.log("Extracting video metadata...");
try {
  let metadataResult = await workflow_execute({
    tabId: targetTabId,
    workflowName: "youtube.com/video/metadata/extract",
    context: "tab-document",
    inputs: {},
  });

  if (metadataResult && metadataResult.success) {
    analysisResult.metadata = metadataResult;
    console.log("Metadata extracted successfully");
  } else {
    console.log(
      "Metadata extraction failed:",
      metadataResult?.error || "Unknown error",
    );
    analysisResult.metadata = {
      success: false,
      error: metadataResult?.error || "Metadata extraction failed",
    };
  }
} catch (error) {
  console.log("Metadata extraction error:", error.message);
  analysisResult.metadata = { success: false, error: error.message };
}

// Step 2: Extract comments
console.log("Extracting video comments...");
try {
  // Build inputs - only include num_comments if explicitly provided
  let commentsInputs = {
    tabId: targetTabId,
  };

  if (__inputs.num_comments !== undefined && __inputs.num_comments !== null) {
    commentsInputs.num_comments = __inputs.num_comments;
  }

  let commentsResult = await workflow_execute({
    tabId: targetTabId,
    workflowName: "youtube.com/video/comments/extract",
    context: "tab-document",
    inputs: commentsInputs,
  });

  if (commentsResult && commentsResult.success) {
    analysisResult.comments = commentsResult;
    console.log(
      "Comments extracted successfully:",
      commentsResult.total_extracted || 0,
      "comments",
    );
  } else {
    console.log(
      "Comments extraction failed:",
      commentsResult?.error || "Unknown error",
    );
    analysisResult.comments = {
      success: false,
      error: commentsResult?.error || "Comments extraction failed",
    };
  }
} catch (error) {
  console.log("Comments extraction error:", error.message);
  analysisResult.comments = { success: false, error: error.message };
}

// Step 3: Extract transcript
console.log("Extracting video transcript...");
try {
  let transcriptResult = await workflow_execute({
    tabId: targetTabId,
    workflowName: "youtube.com/video/transcript/extract",
    context: "tab-document",
    inputs: {},
  });

  if (transcriptResult && transcriptResult.success) {
    analysisResult.transcript = transcriptResult;
    console.log(
      "Transcript extracted successfully:",
      transcriptResult.segments?.length || 0,
      "segments",
    );
  } else {
    console.log(
      "Transcript extraction failed:",
      transcriptResult?.error || "Unknown error",
    );
    analysisResult.transcript = {
      success: false,
      error: transcriptResult?.error || "Transcript extraction failed",
    };
  }
} catch (error) {
  console.log("Transcript extraction error:", error.message);
  analysisResult.transcript = { success: false, error: error.message };
}

// Step 4: Generate comprehensive analysis
console.log("Generating comprehensive analysis...");

let analysis = {
  extractionSuccess: {
    metadata: analysisResult.metadata?.success || false,
    comments: analysisResult.comments?.success || false,
    transcript: analysisResult.transcript?.success || false,
  },
  videoMetrics: {},
  engagementMetrics: {},
  contentAnalysis: {},
  summary: "",
};

function parseRelativeDate(relativeString) {
  const now = new Date();

  // The "s?" makes the "s" optional, matching both "day" and "days"
  const regex = /(\d+)\s+(year|month|week|day|hour|minute|second)s?\s+ago/i;
  const matches = relativeString.match(regex);

  if (!matches) return null;

  const value = parseInt(matches[1]);
  const unit = matches[2].toLowerCase(); // Use the captured unit

  switch (unit) {
    case "year":
      now.setFullYear(now.getFullYear() - value);
      break;
    case "month":
      now.setMonth(now.getMonth() - value);
      break;
    case "week":
      now.setDate(now.getDate() - value * 7);
      break;
    case "day":
      now.setDate(now.getDate() - value);
      break;
    case "hour":
      now.setHours(now.getHours() - value);
      break;
    case "minute":
      now.setMinutes(now.getMinutes() - value);
      break;
    case "second":
      now.setSeconds(now.getSeconds() - value);
      break;
  }

  return now;
}

// Analyze metadata if available
if (analysisResult.metadata?.success) {
  let meta = analysisResult.metadata;

  // Parse publish date safely
  let parsedDate = "Unknown";
  if (meta.publishDate && typeof meta.publishDate === "string") {
    let dateResult = parseRelativeDate(meta.publishDate);
    parsedDate = dateResult ? dateResult.toISOString() : meta.publishDate;
  }

  analysis.videoMetrics = {
    title: meta.title || "Unknown",
    channel: meta.channelName || "Unknown",
    views: meta.viewCount || 0,
    likes: meta.likeCount || 0,
    duration: meta.duration || "Unknown",
    publishDate: parsedDate,
    description: meta.description
      ? meta.description.substring(0, 200) + "..."
      : "No description",
  };

  // Calculate engagement rate if we have views and likes
  if (meta.viewCount && meta.likeCount) {
    analysis.engagementMetrics.likeRate =
      ((meta.likeCount / meta.viewCount) * 100).toFixed(2) + "%";
  }
}

// Analyze comments if available
if (analysisResult.comments?.success) {
  let comments = analysisResult.comments;
  analysis.engagementMetrics.totalComments = comments.total_extracted || 0;
  analysis.engagementMetrics.topCommentsExtracted =
    comments.comments?.length || 0;

  if (comments.comments && comments.comments.length > 0) {
    // Store first few comments for reference
    analysis.engagementMetrics.sampleComments = comments.comments
      .slice(0, 3)
      .map((text) =>
        text.length > 100 ? text.substring(0, 100) + "..." : text,
      );
  }
}

// Analyze transcript if available
if (analysisResult.transcript?.success) {
  let transcript = analysisResult.transcript;
  analysis.contentAnalysis.hasTranscript = true;
  analysis.contentAnalysis.transcriptSegments =
    transcript.segments?.length || 0;
  analysis.contentAnalysis.transcriptWordCount = transcript.textOnly
    ? transcript.textOnly.split(" ").length
    : 0;

  if (transcript.textOnly) {
    // Extract key topics (simple word frequency analysis)
    let words = transcript.textOnly
      .toLowerCase()
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter(
        (word) =>
          word.length > 4 &&
          ![
            "this",
            "that",
            "with",
            "have",
            "will",
            "from",
            "they",
            "been",
            "were",
            "said",
            "each",
            "which",
            "their",
            "time",
            "would",
            "there",
            "could",
            "other",
          ].includes(word),
      );

    let wordCount = {};
    words.forEach((word) => {
      wordCount[word] = (wordCount[word] || 0) + 1;
    });

    let topWords = Object.entries(wordCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([word, count]) => ({ word, count }));

    analysis.contentAnalysis.topKeywords = topWords;
  }
} else {
  analysis.contentAnalysis.hasTranscript = false;
}

// Generate summary
let successCount = Object.values(analysis.extractionSuccess).filter(
  Boolean,
).length;
analysis.summary = `Successfully extracted ${successCount}/3 data sources. `;

if (analysis.videoMetrics.title) {
  analysis.summary += `Video: "${analysis.videoMetrics.title}" by ${analysis.videoMetrics.channel}. `;
}

if (analysis.videoMetrics.views) {
  analysis.summary += `${analysis.videoMetrics.views.toLocaleString()} views. `;
}

if (analysis.engagementMetrics.totalComments) {
  analysis.summary += `${analysis.engagementMetrics.totalComments} comments analyzed. `;
}

if (analysis.contentAnalysis.transcriptWordCount) {
  analysis.summary += `${analysis.contentAnalysis.transcriptWordCount} words in transcript.`;
}

analysisResult.analysis = analysis;

// Determine overall success
analysisResult.success = successCount > 0;

if (!analysisResult.success) {
  analysisResult.error =
    "Failed to extract any video data. Please ensure you're on a YouTube video page.";
}

console.log("Analysis complete. Success:", analysisResult.success);
console.log("Summary:", analysis.summary);

return analysisResult;
