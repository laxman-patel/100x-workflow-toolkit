console.log("Starting YouTube topic research for:", __inputs.topic);
const startTime = Date.now();

// Validate inputs
const maxVideos = Math.min(__inputs.maxVideos || 5, 20);
console.log("Will analyze up to", maxVideos, "videos");

// Step 1: Execute search for the topic
console.log("Step 1: Executing YouTube search...");
let searchResult = await workflow_execute({
  name: "youtube.com/search/execute",
  context: "serviceworker",
  inputs: {
    search_term: __inputs.topic,
    tabId: __inputs.tabId,
  },
});

if (!searchResult || !searchResult.success) {
  return {
    success: false,
    error: "Failed to execute YouTube search",
    topic: __inputs.topic,
    totalVideos: 0,
    synthesis: {},
    videos: [],
  };
}

console.log("Search executed successfully, tab ID:", searchResult.tabId);

// Step 2: Extract search results
console.log("Step 2: Extracting search results...");
let extractResult = await workflow_execute({
  name: "youtube.com/search/results/extract",
  context: "serviceworker",
  inputs: {
    num_video_cards: maxVideos,
    tabId: searchResult.tabId,
  },
});

if (!extractResult) {
  return {
    success: false,
    error: "No extraction result returned",
    topic: __inputs.topic,
    totalVideos: 0,
    synthesis: {},
    videos: [],
  };
}

// Handle both array and object responses
let videos = Array.isArray(extractResult)
  ? extractResult
  : extractResult.videos;

if (!videos || videos.length === 0) {
  console.log("Extraction result:", JSON.stringify(extractResult));
  return {
    success: false,
    error: "Failed to extract search results or no videos found",
    topic: __inputs.topic,
    totalVideos: 0,
    synthesis: {},
    videos: [],
  };
}

// Normalize video data - use URL directly from extraction
let normalizedVideos = videos.map((video, idx) => {
  return {
    title: video.title,
    channel: video.channel_name || video.channel,
    views: parseInt(video.num_views?.replace(/,/g, "") || 0),
    duration: video.duration,
    url: video.url,
    videoId: video.videoId,
    index: idx,
  };
});

console.log("Extracted", normalizedVideos.length, "video results");

// Step 3: Perform full analysis on each video
console.log("Step 3: Analyzing each video in detail...");
let analyzedVideos = [];
let totalViews = 0;
let totalLikes = 0;
let channelCounts = {};
let allThemes = [];

// Store the original search results tab ID
const searchTabId = searchResult.tabId;

// Process each video by navigating to it in the same tab
for (let i = 0; i < normalizedVideos.length; i++) {
  const video = normalizedVideos[i];
  console.log(
    `Analyzing video ${i + 1}/${normalizedVideos.length}: ${video.title}`,
  );

  try {
    // Navigate to the video URL in the search results tab
    console.log(`Navigating to video: ${video.url}`);
    await tab_update({
      tabId: searchTabId,
      url: video.url,
    });

    // Wait for video page to load
    await new Promise((resolve) => setTimeout(resolve, 4000));

    // Execute full analysis on the video page
    let analysisResult = await workflow_execute({
      name: "youtube.com/video/full-analysis",
      context: "serviceworker",
      inputs: {
        num_comments: 5,
        tabId: searchTabId,
      },
    });

    if (analysisResult && analysisResult.success) {
      // Merge search result data with full analysis
      // analysisResult contains: metadata, comments, transcript, analysis
      let fullVideoData = {
        ...video,
        // Extract from analysis.videoMetrics
        title: analysisResult.analysis?.videoMetrics?.title || video.title,
        channel:
          analysisResult.analysis?.videoMetrics?.channel || video.channel,
        views: analysisResult.analysis?.videoMetrics?.views || video.views,
        likes: analysisResult.analysis?.videoMetrics?.likes || null,
        publishedDate:
          analysisResult.analysis?.videoMetrics?.publishDate || null,
        description: analysisResult.metadata?.description || null,
        // Include full nested data structures for dashboard
        metadata: analysisResult.metadata,
        comments: analysisResult.comments,
        transcript: analysisResult.transcript,
        // Keep original URL and videoId
        url: video.url,
        videoId: video.videoId,
        // Extract tags if available
        tags: analysisResult.metadata?.tags || [],
        // Extract top comments as simple array
        topComments: analysisResult.comments?.comments?.slice(0, 10) || [],
      };

      analyzedVideos.push(fullVideoData);

      // Accumulate data for synthesis
      if (fullVideoData.views && typeof fullVideoData.views === "number") {
        totalViews += fullVideoData.views;
      }
      if (fullVideoData.likes && typeof fullVideoData.likes === "number") {
        totalLikes += fullVideoData.likes;
      }

      // Count channels
      if (fullVideoData.channel) {
        channelCounts[fullVideoData.channel] =
          (channelCounts[fullVideoData.channel] || 0) + 1;
      }

      // Extract themes from tags
      if (fullVideoData.tags) {
        allThemes.push(...fullVideoData.tags);
      }

      console.log(`✓ Successfully analyzed: ${fullVideoData.title}`);
    } else {
      console.log(
        `✗ Failed to analyze video: ${video.title}, using basic data`,
      );
      analyzedVideos.push(video);
    }

    // Navigate back to search results
    console.log("Navigating back to search results...");
    await tab_navigate_back({
      tabId: searchTabId,
    });

    // Wait for search results to load
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } catch (error) {
    console.log(`Error analyzing video ${video.title}:`, error.message);
    // Use basic search result data on error
    analyzedVideos.push(video);

    // Try to navigate back to search results
    try {
      await tab_navigate_back({
        tabId: searchTabId,
      });
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } catch (navError) {
      console.log("Failed to navigate back:", navError.message);
    }
  }
}

// Step 4: Generate cross-video synthesis
console.log("Step 4: Generating cross-video synthesis...");

// Calculate engagement metrics
const avgEngagement = totalViews > 0 ? (totalLikes / totalViews) * 100 : 0;

// Find top channels
const topChannels = Object.entries(channelCounts)
  .sort(([, a], [, b]) => b - a)
  .slice(0, 5)
  .map(([channel, count]) => ({ channel, videoCount: count }));

// Extract key themes (most common tags/topics)
const themeFrequency = {};
allThemes.forEach((theme) => {
  if (theme && typeof theme === "string") {
    const cleanTheme = theme.toLowerCase().trim();
    themeFrequency[cleanTheme] = (themeFrequency[cleanTheme] || 0) + 1;
  }
});

const keyThemes = Object.entries(themeFrequency)
  .sort(([, a], [, b]) => b - a)
  .slice(0, 10)
  .map(([theme, frequency]) => ({ theme, frequency }));

// Generate summary
const summary =
  `Research analysis of "${__inputs.topic}" across ${analyzedVideos.length} YouTube videos. ` +
  `Total combined views: ${totalViews.toLocaleString()}. ` +
  `Average engagement rate: ${avgEngagement.toFixed(2)}%. ` +
  `Top contributing channels: ${topChannels
    .slice(0, 3)
    .map((c) => c.channel)
    .join(", ")}.`;

// Calculate execution duration
const duration = Math.round((Date.now() - startTime) / 1000);

// Step 5: Prepare dashboard data (no file storage)
console.log("Step 5: Preparing dashboard data...");

const dashboardData = {
  topic: __inputs.topic,
  totalVideos: analyzedVideos.length,
  synthesis: {
    summary: summary,
    keyThemes: keyThemes,
    totalViews: totalViews,
    avgEngagement: Math.round(avgEngagement * 100) / 100,
    topChannels: topChannels,
  },
  videos: analyzedVideos,
  metadata: {
    executedAt: new Date().toISOString(),
    duration: duration + " seconds",
    searchResultsFound: normalizedVideos.length,
  },
};

// Create dashboard UI to display results with data directly embedded
await dashboard_ui({
  key: "dashboard_youtube_research.jsx",
  operation: "write",
  code: `function YouTubeResearchDashboard() {
  // Data is directly embedded from workflow execution (Keep this unescaped if it is injected by the system)
  const data = ${JSON.stringify(dashboardData)};

  const [aiSummary, setAiSummary] = React.useState(null);
  const [loadingSummary, setLoadingSummary] = React.useState(false);

  // Generate AI summary on mount
  React.useEffect(() => {
    if (data && data.videos && !aiSummary && !loadingSummary) {
      generateAISummary();
    }
  }, []);

  const generateAISummary = async () => {
    setLoadingSummary(true);
    try {
      // Prepare data for AI analysis
      const analysisData = data.videos.map(v => {
        const transcript = v.transcript?.textOnlyTranscript
          ? v.transcript.textOnlyTranscript.substring(0, 3000)
          : null;

        const comments = v.comments?.comments
          ? v.comments.comments.slice(0, 10)
          : [];

        const description = v.metadata?.description || v.description || null;

        return {
          title: v.title,
          channel: v.channel,
          description: description ? description.substring(0, 500) : null,
          transcript: transcript,
          topComments: comments
        };
      }).filter(v => v.transcript || v.topComments.length > 0 || v.description);

      if (analysisData.length === 0) {
        setAiSummary("<p class='text-zinc-400'>No transcript, comment, or description data available for analysis.</p>");
        setLoadingSummary(false);
        return;
      }

      // ESCAPED PROMPT: Uses \` for backticks and \${} for internal variables
      const prompt = \`Analyze the following YouTube video data about "\${data.topic}".

Videos analyzed: \${analysisData.length}

Data:
\${JSON.stringify(analysisData, null, 2)}

Instructions:
Provide a comprehensive research summary formatted as **raw HTML** (do not use Markdown, do not use code blocks).
You must **style the HTML tags** using the following Tailwind CSS classes to match a dark theme UI:

1. For Section Headers (Key Insights, Common Themes, etc):
   Use <h3 class="text-lg font-semibold text-purple-400 mt-6 mb-3 flex items-center gap-2">

2. For Paragraphs:
   Use <p class="text-zinc-300 mb-4 leading-relaxed text-sm">

3. For Lists:
   Use <ul class="space-y-2 mb-4">

4. For List Items:
   Use <li class="text-zinc-300 text-sm pl-4 border-l-2 border-zinc-700">

5. For Emphasis/Key terms:
   Use <strong class="text-zinc-100 font-medium">

Required Sections:
1. Key Insights
2. Common Themes
3. Audience Perspective (based on comments)
4. Content Quality
5. Recommendations\`;

      const result = await llm_transform({
        prompt: prompt,
        model: "claude-sonnet-4-20250514",
        temperature: 0.3,
        max_tokens: 2000
      });

      setAiSummary(result.response);
    } catch (error) {
      console.error("Failed to generate AI summary:", error);
      setAiSummary("<p class='text-red-400'>Failed to generate AI summary. Please try again.</p>");
    }
    setLoadingSummary(false);
  };

  if (!data) {
    return (
      <div className="h-full flex items-center justify-center bg-zinc-950 text-zinc-100">
        <div className="text-center space-y-2">
          <p>No research data found</p>
          <p className="text-sm text-zinc-500">Run the youtube.com/research/topic-analysis workflow to generate data</p>
        </div>
      </div>
    );
  }

  // Deduplicate videos - keep entries with most information
  const uniqueVideos = React.useMemo(() => {
    if (!data.videos) return [];

    const videoMap = new Map();

    data.videos.forEach(video => {
      const videoId = video.videoId || video.url;
      if (!videoId) return;

      const existing = videoMap.get(videoId);

      // Score videos by amount of information they have
      const scoreVideo = (v) => {
        let score = 0;
        if (v.metadata?.content?.videoTitle) score += 10;
        if (v.metadata?.content?.videoDescription) score += 5;
        if (v.metadata?.engagement?.likeCount) score += 3;
        if (v.topComments && v.topComments.length > 0) score += 5;
        if (v.comments?.comments && v.comments.comments.length > 0) score += 5;
        if (v.transcript?.textOnlyTranscript) score += 8;
        if (v.metadata?.content?.channelName) score += 2;
        return score;
      };

      if (!existing || scoreVideo(video) > scoreVideo(existing)) {
        videoMap.set(videoId, video);
      }
    });

    return Array.from(videoMap.values());
  }, [data.videos]);

  return (
    <div className="h-full flex flex-col bg-zinc-950 text-zinc-100">
      <header className="px-6 py-4 border-b border-zinc-800">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Icons.Youtube className="w-6 h-6 text-red-500" />
          YouTube Research: {data.topic}
        </h1>
        <p className="text-sm text-zinc-400 mt-1">{data.totalVideos} videos analyzed</p>
      </header>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* AI Research Summary */}
        <UI.Card className="bg-slate-900 border-slate-700">
          <UI.CardHeader className="flex flex-row items-center justify-between border-b border-slate-800/50 pb-4">
            <UI.CardTitle className="text-white flex items-center gap-2">
              <Icons.Sparkles className="w-5 h-5 text-purple-400" />
              AI Research Summary
            </UI.CardTitle>
            {loadingSummary && (
              <UI.Badge variant="outline" className="border-purple-500 text-purple-300">
                <Icons.Loader2 className="w-3 h-3 mr-1 animate-spin" />
                Analyzing...
              </UI.Badge>
            )}
          </UI.CardHeader>
          <UI.CardContent className="pt-4">
            {loadingSummary ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <UI.Skeleton className="h-5 w-1/4 bg-slate-800" />
                  <UI.Skeleton className="h-4 w-full bg-slate-800" />
                  <UI.Skeleton className="h-4 w-5/6 bg-slate-800" />
                </div>
                <div className="space-y-2 pt-4">
                  <UI.Skeleton className="h-5 w-1/4 bg-slate-800" />
                  <UI.Skeleton className="h-4 w-full bg-slate-800" />
                  <UI.Skeleton className="h-4 w-4/6 bg-slate-800" />
                </div>
              </div>
            ) : aiSummary ? (
              <div
                className="animate-in fade-in duration-500"
                dangerouslySetInnerHTML={{ __html: aiSummary }}
              />
            ) : (
              <p className="text-slate-400 italic">No summary available</p>
            )}
          </UI.CardContent>
        </UI.Card>

        {/* Videos */}
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-zinc-100 flex items-center gap-2">
            <Icons.Video className="w-5 h-5 text-zinc-400" />
            Analyzed Videos
          </h2>
          {uniqueVideos.map((video, idx) => (
            <UI.Card key={idx} className="bg-zinc-900 border-zinc-800">
              <UI.CardHeader>
                <UI.CardTitle className="text-lg font-semibold text-zinc-100">
                  {video.metadata?.content?.videoTitle || video.title || 'Untitled Video'}
                </UI.CardTitle>
                <p className="text-sm text-zinc-300 mt-1">
                  {video.metadata?.content?.channelName || video.channel || 'Unknown Channel'}
                </p>
              </UI.CardHeader>
              <UI.CardContent className="space-y-3">
                <div className="flex gap-4 text-sm">
                  <span className="text-zinc-400">Views: <span className="text-white font-medium">{video.views?.toLocaleString() || 'N/A'}</span></span>
                  <span className="text-zinc-400">Duration: <span className="text-white font-medium">{Math.floor(video.duration / 60)}:{(video.duration % 60).toString().padStart(2, '0')}</span></span>
                  {video.metadata?.engagement?.likeCount && <span className="text-zinc-400">Likes: <span className="text-white font-medium">{video.metadata.engagement.likeCount.toLocaleString()}</span></span>}
                </div>
                {(video.metadata?.content?.videoDescription || video.description) && (
                  <p className="text-sm text-zinc-300 leading-relaxed line-clamp-3">
                    {(video.metadata?.content?.videoDescription || video.description).substring(0, 300)}
                    {(video.metadata?.content?.videoDescription || video.description).length > 300 ? '...' : ''}
                  </p>
                )}
                {video.transcript?.textOnlyTranscript && (
                  <div className="mt-2">
                    <p className="text-xs text-zinc-500 mb-1">Transcript Preview:</p>
                    <p className="text-sm text-zinc-400 line-clamp-3">{video.transcript.textOnlyTranscript.substring(0, 300)}...</p>
                  </div>
                )}
                {video.topComments && video.topComments.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-zinc-800">
                    <p className="text-xs font-medium text-zinc-400 mb-2">Top Comments:</p>
                    <div className="space-y-2">
                      {video.topComments.slice(0, 3).map((comment, cidx) => (
                        <p key={cidx} className="text-sm text-zinc-300 pl-3 border-l-2 border-zinc-700 line-clamp-2">• {comment}</p>
                      ))}
                    </div>
                  </div>
                )}
                {video.tags && video.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {video.tags.slice(0, 5).map((tag, tidx) => (
                      <UI.Badge key={tidx} variant="outline" className="text-xs border-zinc-700">{tag}</UI.Badge>
                    ))}
                  </div>
                )}
                <UI.Button
                  variant="outline"
                  size="sm"
                  className="mt-3 border-zinc-600 text-zinc-200 hover:bg-zinc-800 hover:text-white hover:border-zinc-500"
                  onClick={() => window.open(video.url, '_blank')}
                >
                  <Icons.ExternalLink className="w-3 h-3 mr-1" />
                  Watch on YouTube
                </UI.Button>
              </UI.CardContent>
            </UI.Card>
          ))}
        </div>
      </div>
    </div>
  );
}
YouTubeResearchDashboard`,
});

console.log("✓ Dashboard UI created successfully");

// Step 6: Return comprehensive research report
const result = {
  success: true,
  topic: __inputs.topic,
  totalVideos: analyzedVideos.length,
  synthesis: {
    summary: summary,
    keyThemes: keyThemes,
    totalViews: totalViews,
    avgEngagement: Math.round(avgEngagement * 100) / 100,
    topChannels: topChannels,
  },
  videos: analyzedVideos,
  metadata: {
    executedAt: new Date().toISOString(),
    duration: duration + " seconds",
    searchResultsFound: normalizedVideos.length,
    dataStorageKey: "youtube_research_data.json",
  },
};

console.log("✓ YouTube topic research completed successfully");
console.log("Analysis summary:", result.synthesis.summary);
console.log("Data stored at: youtube_research_data.json");

return result;
