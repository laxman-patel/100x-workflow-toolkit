// L2 user-facing sentiment analysis workflow with AI-based sentiment detection
console.log("Starting sentiment analysis for topic:", __inputs.topic);

const topic = __inputs.topic;
const maxTweets = Math.min(__inputs.max_tweets || 30, 100);
const mode = __inputs.mode || "Latest";
const tabId = __inputs.tabId;

try {
  // Step 1: Execute search
  console.log("Executing search for:", topic, "mode:", mode);
  const searchResult = await workflow_execute({
    workflowName: "x.com/search/execute",
    context: "serviceworker",
    inputs: {
      search_term: topic,
      mode: mode,
      tabId: tabId,
    },
  });

  if (!searchResult || !searchResult.success) {
    console.log("Search failed:", searchResult?.error);
    return {
      success: false,
      error: searchResult?.error || "Search execution failed",
      topic: topic,
    };
  }

  console.log(
    "Search successful, extracting results from tab:",
    searchResult.tabId,
  );

  // Step 2: Extract search results
  const extractResult = await workflow_execute({
    workflowName: "x.com/search/results/extract",
    context: "tab-document",
    tabId: searchResult.tabId,
    inputs: {
      max_tweets: maxTweets,
      scroll: true,
    },
  });

  if (!extractResult || !extractResult.success || !extractResult.tweets) {
    console.log("Extraction failed:", extractResult?.error);
    return {
      success: false,
      error: extractResult?.error || "Tweet extraction failed",
      topic: topic,
      tabId: searchResult.tabId,
    };
  }

  const tweets = extractResult.tweets;
  console.log("Extracted", tweets.length, "tweets for sentiment analysis");

  // Step 3: AI-based sentiment analysis using LLM
  console.log("Starting AI-based sentiment analysis...");

  const analyzedTweets = [];
  const authorCounts = {};
  const wordCounts = {};

  // Batch tweets for efficient AI analysis (process in groups of 5)
  const batchSize = 5;
  for (let i = 0; i < tweets.length; i += batchSize) {
    const batch = tweets.slice(i, Math.min(i + batchSize, tweets.length));

    // Create prompt for batch sentiment analysis
    const tweetsText = batch
      .map((t, idx) => `${idx + 1}. "${t.text}"`)
      .join("\n");

    const sentimentPrompt = `Analyze the sentiment of these tweets about "${topic}". For each tweet, respond with ONLY a JSON object with "index" (1-based), "sentiment" (positive/negative/neutral), and "score" (-3 to +3).

Tweets:
${tweetsText}

Respond with a JSON array like: [{"index": 1, "sentiment": "positive", "score": 2}, ...]`;

    console.log(
      "Analyzing batch",
      Math.floor(i / batchSize) + 1,
      "of",
      Math.ceil(tweets.length / batchSize),
    );

    try {
      const aiResult = await llm_transform({
        prompt: sentimentPrompt,
        model: "claude-haiku-4-5-20251001",
        temperature: 0.3,
        max_tokens: 500,
      });

      // Parse AI response
      let sentiments = [];
      try {
        // Extract JSON from response
        const jsonMatch = aiResult.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          sentiments = JSON.parse(jsonMatch[0]);
        }
      } catch (parseError) {
        console.log("Failed to parse AI response, using neutral fallback");
        sentiments = batch.map((_, idx) => ({
          index: idx + 1,
          sentiment: "neutral",
          score: 0,
        }));
      }

      // Process batch results
      for (let j = 0; j < batch.length; j++) {
        const tweet = batch[j];
        const sentiment = sentiments[j] || { sentiment: "neutral", score: 0 };

        // Extract keywords from tweet text
        const words = tweet.text.split(/\s+/).filter((word) => word.length > 3);
        for (const word of words) {
          wordCounts[word] = (wordCounts[word] || 0) + 1;
        }

        // Count authors
        if (tweet.authorHandle) {
          authorCounts[tweet.authorHandle] =
            (authorCounts[tweet.authorHandle] || 0) + 1;
        }

        analyzedTweets.push({
          ...tweet,
          sentimentLabel: sentiment.sentiment || "neutral",
          sentimentScore: sentiment.score || 0,
        });
      }
    } catch (error) {
      console.log(
        "AI analysis error for batch, using neutral fallback:",
        error.message,
      );
      // Fallback: mark all tweets in batch as neutral
      for (const tweet of batch) {
        const words = tweet.text.split(/\s+/).filter((word) => word.length > 3);
        for (const word of words) {
          wordCounts[word] = (wordCounts[word] || 0) + 1;
        }
        if (tweet.authorHandle) {
          authorCounts[tweet.authorHandle] =
            (authorCounts[tweet.authorHandle] || 0) + 1;
        }
        analyzedTweets.push({
          ...tweet,
          sentimentLabel: "neutral",
          sentimentScore: 0,
        });
      }
    }
  }

  console.log("AI sentiment analysis complete");

  // Step 4: Generate aggregates
  const counts = {
    positive: analyzedTweets.filter((t) => t.sentimentLabel === "positive")
      .length,
    neutral: analyzedTweets.filter((t) => t.sentimentLabel === "neutral")
      .length,
    negative: analyzedTweets.filter((t) => t.sentimentLabel === "negative")
      .length,
    total: analyzedTweets.length,
  };

  const keywords = Object.entries(wordCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 10)
    .map(([word, frequency]) => ({ word, frequency }));

  const topAuthors = Object.entries(authorCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5)
    .map(([handle, count]) => ({ handle, count }));

  const topPositive = analyzedTweets
    .filter((t) => t.sentimentLabel === "positive")
    .sort((a, b) => b.sentimentScore - a.sentimentScore)
    .slice(0, 5)
    .map((t) => ({
      tweetId: t.tweetId,
      text: t.text,
      authorHandle: t.authorHandle,
      score: t.sentimentScore,
      url: t.url,
    }));

  const topNegative = analyzedTweets
    .filter((t) => t.sentimentLabel === "negative")
    .sort((a, b) => a.sentimentScore - b.sentimentScore)
    .slice(0, 5)
    .map((t) => ({
      tweetId: t.tweetId,
      text: t.text,
      authorHandle: t.authorHandle,
      score: t.sentimentScore,
      url: t.url,
    }));

  // Step 5: Create AIUI dashboard component
  const sentimentPercentage = {
    positive:
      counts.total > 0 ? Math.round((counts.positive / counts.total) * 100) : 0,
    neutral:
      counts.total > 0 ? Math.round((counts.neutral / counts.total) * 100) : 0,
    negative:
      counts.total > 0 ? Math.round((counts.negative / counts.total) * 100) : 0,
  };

  const dashboardCode = `
function SentimentDashboard() {
  const data = ${JSON.stringify({
    topic,
    mode,
    total: counts.total,
    counts,
    keywords,
    topAuthors,
    topPositive,
    topNegative,
    tweetsSample: analyzedTweets.slice(0, 20),
    sentimentPercentage,
  })};

  const [filter, setFilter] = React.useState('all');

  const filteredTweets = filter === 'all' ? data.tweetsSample :
    data.tweetsSample.filter(t => t.sentimentLabel === filter);

  return (
    <div className="h-full overflow-auto bg-gradient-to-br from-slate-50 to-slate-100">
      <header className="px-6 py-6 border-b bg-white sticky top-0 shadow-sm">
        <h1 className="text-3xl font-bold text-slate-900">Sentiment Analysis</h1>
        <p className="text-sm text-slate-600 mt-1">Topic: <span className="font-semibold">"${topic}"</span> • Mode: ${mode}</p>
      </header>

      <main className="p-6 space-y-6 max-w-7xl mx-auto">
        {/* KPI Cards */}
        <div className="grid grid-cols-4 gap-4">
          <UI.Card className="border-0 shadow-sm">
            <UI.CardContent className="p-4">
              <div className="text-4xl font-bold text-slate-900">${counts.total}</div>
              <div className="text-sm text-slate-600 mt-1">Total Posts Analyzed</div>
            </UI.CardContent>
          </UI.Card>
          <UI.Card className="border-0 shadow-sm border-l-4 border-l-green-500">
            <UI.CardContent className="p-4">
              <div className="text-4xl font-bold text-green-600">${counts.positive}</div>
              <div className="text-sm text-slate-600 mt-1">Positive ({data.sentimentPercentage.positive}%)</div>
            </UI.CardContent>
          </UI.Card>
          <UI.Card className="border-0 shadow-sm border-l-4 border-l-gray-400">
            <UI.CardContent className="p-4">
              <div className="text-4xl font-bold text-gray-600">${counts.neutral}</div>
              <div className="text-sm text-slate-600 mt-1">Neutral ({data.sentimentPercentage.neutral}%)</div>
            </UI.CardContent>
          </UI.Card>
          <UI.Card className="border-0 shadow-sm border-l-4 border-l-red-500">
            <UI.CardContent className="p-4">
              <div className="text-4xl font-bold text-red-600">${counts.negative}</div>
              <div className="text-sm text-slate-600 mt-1">Negative ({data.sentimentPercentage.negative}%)</div>
            </UI.CardContent>
          </UI.Card>
        </div>

        {/* Top Keywords */}
        <UI.Card className="border-0 shadow-sm">
          <UI.CardHeader>
            <UI.CardTitle>Top Keywords</UI.CardTitle>
          </UI.CardHeader>
          <UI.CardContent>
            <div className="flex flex-wrap gap-2">
              {data.keywords.map((kw, i) => (
                <UI.Badge key={i} variant="secondary" className="text-sm">
                  {kw.word} <span className="ml-1 text-xs opacity-70">({kw.frequency})</span>
                </UI.Badge>
              ))}
            </div>
          </UI.CardContent>
        </UI.Card>

        {/* Top Authors */}
        <UI.Card className="border-0 shadow-sm">
          <UI.CardHeader>
            <UI.CardTitle>Most Active Authors</UI.CardTitle>
          </UI.CardHeader>
          <UI.CardContent>
            <div className="space-y-3">
              {data.topAuthors.map((author, i) => (
                <div key={i} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg">
                  <span className="font-medium text-slate-900">@{author.handle}</span>
                  <UI.Badge variant="outline">{author.count} posts</UI.Badge>
                </div>
              ))}
            </div>
          </UI.CardContent>
        </UI.Card>

        {/* Sentiment Filter */}
        <div className="flex gap-2">
          <UI.Button
            variant={filter === 'all' ? 'default' : 'outline'}
            onClick={() => setFilter('all')}
            className="flex-1"
          >
            All Posts ({data.tweetsSample.length})
          </UI.Button>
          <UI.Button
            variant={filter === 'positive' ? 'default' : 'outline'}
            onClick={() => setFilter('positive')}
            className="flex-1 border-green-200"
          >
            Positive ({data.counts.positive})
          </UI.Button>
          <UI.Button
            variant={filter === 'neutral' ? 'default' : 'outline'}
            onClick={() => setFilter('neutral')}
            className="flex-1"
          >
            Neutral ({data.counts.neutral})
          </UI.Button>
          <UI.Button
            variant={filter === 'negative' ? 'default' : 'outline'}
            onClick={() => setFilter('negative')}
            className="flex-1 border-red-200"
          >
            Negative ({data.counts.negative})
          </UI.Button>
        </div>

        {/* Tweets List */}
        <UI.Card className="border-0 shadow-sm">
          <UI.CardHeader>
            <UI.CardTitle>Sample Posts ({filteredTweets.length})</UI.CardTitle>
          </UI.CardHeader>
          <UI.CardContent>
            <div className="space-y-4 max-h-96 overflow-y-auto">
              {filteredTweets.length === 0 ? (
                <p className="text-slate-500 text-center py-8">No posts found for this filter</p>
              ) : (
                filteredTweets.map((tweet, i) => {
                  const sentimentColor = tweet.sentimentLabel === 'positive' ? 'bg-green-50 border-l-green-500' :
                    tweet.sentimentLabel === 'negative' ? 'bg-red-50 border-l-red-500' : 'bg-gray-50 border-l-gray-400';

                  return (
                    <div key={i} className={\`p-4 rounded-lg border-l-4 \${sentimentColor}\`}>
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <p className="font-semibold text-slate-900">@{tweet.authorHandle}</p>
                          <p className="text-xs text-slate-500">{tweet.timestamp || 'N/A'}</p>
                        </div>
                        <UI.Badge variant={
                          tweet.sentimentLabel === 'positive' ? 'default' :
                          tweet.sentimentLabel === 'negative' ? 'destructive' : 'secondary'
                        }>
                          {tweet.sentimentLabel} ({tweet.sentimentScore})
                        </UI.Badge>
                      </div>
                      <p className="text-slate-700 text-sm mb-3">{tweet.text}</p>
                      <div className="flex gap-4 text-xs text-slate-500">
                        <span>💬 {tweet.metrics?.replies || 0}</span>
                        <span>🔄 {tweet.metrics?.reposts || 0}</span>
                        <span>❤️ {tweet.metrics?.likes || 0}</span>
                        <span>👁️ {tweet.metrics?.views || 0}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </UI.CardContent>
        </UI.Card>

        {/* Top Positive & Negative */}
        <div className="grid grid-cols-2 gap-4">
          <UI.Card className="border-0 shadow-sm">
            <UI.CardHeader>
              <UI.CardTitle className="text-green-600">Top Positive Posts</UI.CardTitle>
            </UI.CardHeader>
            <UI.CardContent>
              <div className="space-y-3">
                {data.topPositive.slice(0, 3).map((tweet, i) => (
                  <div key={i} className="p-3 bg-green-50 rounded-lg border border-green-200">
                    <p className="text-sm font-medium text-slate-900 mb-1">@{tweet.authorHandle}</p>
                    <p className="text-xs text-slate-700 line-clamp-2">{tweet.text}</p>
                    <p className="text-xs text-green-600 mt-2">Score: +{tweet.score}</p>
                  </div>
                ))}
              </div>
            </UI.CardContent>
          </UI.Card>

          <UI.Card className="border-0 shadow-sm">
            <UI.CardHeader>
              <UI.CardTitle className="text-red-600">Top Negative Posts</UI.CardTitle>
            </UI.CardHeader>
            <UI.CardContent>
              <div className="space-y-3">
                {data.topNegative.slice(0, 3).map((tweet, i) => (
                  <div key={i} className="p-3 bg-red-50 rounded-lg border border-red-200">
                    <p className="text-sm font-medium text-slate-900 mb-1">@{tweet.authorHandle}</p>
                    <p className="text-xs text-slate-700 line-clamp-2">{tweet.text}</p>
                    <p className="text-xs text-red-600 mt-2">Score: {tweet.score}</p>
                  </div>
                ))}
              </div>
            </UI.CardContent>
          </UI.Card>
        </div>
      </main>
    </div>
  );
}
SentimentDashboard
`;

  // Step 6: Create the dashboard UI
  console.log("Creating AIUI dashboard...");
  await dashboard_ui({
    key: `dashboard_sentiment_${Date.now()}.jsx`,
    code: dashboardCode,
    operation: "write",
  });

  console.log("Sentiment analysis complete:", counts);

  return {
    success: true,
    topic: topic,
    mode: mode,
    total: counts.total,
    counts: counts,
    keywords: keywords,
    topAuthors: topAuthors,
    topPositive: topPositive,
    topNegative: topNegative,
    tweetsSample: analyzedTweets,
    tabId: searchResult.tabId,
    dashboardCreated: true,
  };
} catch (error) {
  console.log("Sentiment analysis error:", error.message);
  return {
    success: false,
    error: error.message,
    topic: topic,
  };
}
