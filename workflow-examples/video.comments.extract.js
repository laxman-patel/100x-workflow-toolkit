console.log("Starting YouTube comments extraction workflow");

// Step 1: Find or navigate to a valid YouTube video tab
let targetTabId = __inputs.tabId;

if (!targetTabId) {
  let youtubeTabs = await tab_query({ url: "*youtube.com/watch?v=*" });
  if (youtubeTabs && youtubeTabs.length > 0) {
    targetTabId = youtubeTabs[0].id;
    console.log("Found existing YouTube video tab:", targetTabId);
  } else {
    return {
      success: false,
      error: "No YouTube video tabs found. Please open a YouTube video first.",
      comments: [],
      total_extracted: 0,
    };
  }
}

console.log("Working on tab:", targetTabId);

// Step 2: Execute extraction in page context
let result = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    console.log("Executing in page context...");

    const targetCount = ${__inputs.num_comments || 999999};
    const extractedComments = [];
    let stableCount = 0;
    const maxStableAttempts = 5;
    let previousCount = 0;

    // Scroll to comments section first
    console.log("Scrolling to comments...");
    for (let i = 0; i < 15; i++) {
      window.scrollBy(0, 800);
      await new Promise(r => setTimeout(r, 400));

      let commentsSection = document.querySelector("ytd-comments, #comments");
      if (commentsSection) {
        console.log("Found comments section at scroll", i);
        break;
      }
    }

    // Extract comments with scrolling
    console.log("Starting extraction, target:", targetCount);

    for (let attempt = 0; attempt < 50 && extractedComments.length < targetCount && stableCount < maxStableAttempts; attempt++) {
      // Get all comment text elements - use more specific selector
      let commentElements = document.querySelectorAll("ytd-comment-thread-renderer #content-text");
      console.log("Attempt", attempt + 1, "- Found", commentElements.length, "comment elements, extracted so far:", extractedComments.length);

      if (commentElements.length > 0) {
        // Extract text from all visible comments
        for (let i = 0; i < commentElements.length; i++) {
          if (extractedComments.length >= targetCount) {
            break;
          }

          let el = commentElements[i];
          let text = el.innerText || el.textContent;

          if (text && text.trim()) {
            let cleanText = text.trim();
            // Only add if not already in array
            if (!extractedComments.includes(cleanText)) {
              extractedComments.push(cleanText);
              console.log("Extracted comment", extractedComments.length + ":", cleanText.substring(0, 60) + "...");
            }
          }
        }

        // Check if we reached target
        if (extractedComments.length >= targetCount) {
          console.log("Reached target count:", targetCount);
          break;
        }

        // Check if comment count is stable (no new comments loaded)
        if (commentElements.length === previousCount) {
          stableCount++;
          console.log("Comment count stable (", commentElements.length, "), attempt", stableCount, "of", maxStableAttempts);
        } else {
          stableCount = 0;
          previousCount = commentElements.length;
        }

        // Scroll to load more comments
        if (stableCount < maxStableAttempts && extractedComments.length < targetCount) {
          console.log("Scrolling to load more comments...");
          window.scrollBy(0, 1200);
          await new Promise(r => setTimeout(r, 2500));
        }
      } else {
        console.log("No comment elements found, scrolling more...");
        window.scrollBy(0, 1000);
        await new Promise(r => setTimeout(r, 2000));
        stableCount++;
      }
    }

    console.log("Extraction complete:", extractedComments.length, "comments extracted");

    // Trim to exact count if we got more than requested
    let finalComments = extractedComments.slice(0, targetCount);

    return {
      success: finalComments.length > 0,
      comments: finalComments,
      total_extracted: finalComments.length,
      tabId: ${targetTabId}
    };
  `,
});

console.log("Extraction result:", result);

if (!result || !result.success) {
  return {
    success: false,
    error:
      result?.error ||
      "No comments could be extracted. Comments may be disabled or not loaded.",
    comments: [],
    total_extracted: 0,
    tabId: targetTabId,
  };
}

return result;
