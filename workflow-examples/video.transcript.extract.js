console.log("Starting YouTube transcript extraction workflow");

// Step 1: Validate or find YouTube watch page
let targetTabId = __inputs.tabId;
let targetTab = null;

if (targetTabId) {
  // Validate provided tab is YouTube watch page
  let tabs = await tab_query({});
  targetTab = tabs.find((t) => t.id === targetTabId);

  if (!targetTab) {
    return {
      success: false,
      error: "Provided tab ID not found",
    };
  }

  if (!targetTab.url.includes("youtube.com/watch?v=")) {
    return {
      success: false,
      error: "Provided tab is not a YouTube watch page",
    };
  }
} else {
  // Find YouTube watch tab
  let youtubeTabs = await tab_query({
    url: "*youtube.com/watch?v=*",
  });

  if (youtubeTabs.length === 0) {
    return {
      success: false,
      error: "No YouTube watch page found in open tabs",
    };
  }

  // Use the first YouTube watch tab found
  targetTab = youtubeTabs[0];
  targetTabId = targetTab.id;
}

console.log("Using YouTube tab:", targetTab.url);

// Step 2: Get video title
let videoTitle = "";
try {
  let titleResult = await workflow_execute({
    tabId: targetTabId,
    context: "tab-document",
    code: "return document.title;",
  });
  videoTitle = titleResult || "";
} catch (e) {
  console.log("Could not get video title:", e.message);
}

// Step 3: Expand description to reveal transcript button
console.log("Looking for description expand button");

let expandButton = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "#expand" },
});

if (expandButton) {
  console.log("Clicking description expand button");
  await dom_click({
    tabId: targetTabId,
    phantom: { selector: "#expand" },
    captureDelay: 2000,
  });
} else {
  console.log("Description expand button not found or already expanded");
}

// Step 4: Find and click transcript button
console.log("Looking for transcript button");

let transcriptButton = await dom_querySelector({
  tabId: targetTabId,
  phantom: {
    selector: "ytd-video-description-transcript-section-renderer button",
  },
});

if (!transcriptButton) {
  return {
    success: false,
    error:
      "Transcript button not found. Video may not have transcript available.",
  };
}

console.log("Clicking transcript button");
await dom_click({
  tabId: targetTabId,
  phantom: {
    selector: "ytd-video-description-transcript-section-renderer button",
  },
  captureDelay: 3000,
});

// Step 5: Wait for transcript panel to load and extract transcript
console.log("Waiting for transcript to load and extracting data");

await new Promise((resolve) => setTimeout(resolve, 2000));

let transcriptResult = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    // Find transcript renderer
    let transcriptRenderer = document.querySelector('ytd-transcript-renderer');

    if (!transcriptRenderer) {
      return {error: "Transcript panel not found after clicking button"};
    }

    // Find all transcript segment renderers
    let segments = transcriptRenderer.querySelectorAll('ytd-transcript-segment-renderer');

    console.log("Found transcript segments:", segments.length);

    let timestampedTranscript = [];
    let textOnlyTranscript = [];

    for (let segment of segments) {
      // Get timestamp
      let timestampEl = segment.querySelector('[class*="timestamp"]');
      let timestamp = timestampEl ? timestampEl.textContent.trim() : '';

      // Get text
      let textEl = segment.querySelector('[class*="segment-text"], yt-formatted-string');
      let text = textEl ? textEl.textContent.trim() : '';

      if (timestamp && text) {
        timestampedTranscript.push({
          timestamp: timestamp,
          text: text
        });
        textOnlyTranscript.push(text);
      }
    }

    return {
      success: true,
      segmentCount: segments.length,
      timestampedTranscript: timestampedTranscript,
      textOnlyTranscript: textOnlyTranscript.join(' ')
    };
  `,
});

if (transcriptResult.error) {
  return {
    success: false,
    error: transcriptResult.error,
  };
}

if (!transcriptResult.success || transcriptResult.segmentCount === 0) {
  return {
    success: false,
    error:
      "No transcript segments found. Transcript may still be loading or unavailable.",
  };
}

console.log(
  "Successfully extracted transcript with",
  transcriptResult.segmentCount,
  "segments",
);

return {
  success: true,
  videoUrl: targetTab.url,
  videoTitle: videoTitle,
  timestampedTranscript: transcriptResult.timestampedTranscript,
  textOnlyTranscript: transcriptResult.textOnlyTranscript,
  segmentCount: transcriptResult.segmentCount,
};
