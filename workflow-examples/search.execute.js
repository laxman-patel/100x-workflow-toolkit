console.log(
  "Starting YouTube search workflow with search_term:",
  __inputs.search_term,
);

// Validate input
if (!__inputs.search_term || __inputs.search_term.trim() === "") {
  return {
    success: false,
    error: "search_term is required and cannot be empty",
    tabId: null,
    searchUrl: null,
    search_term: __inputs.search_term,
  };
}

// URL encode the search term
let encodedSearchTerm = encodeURIComponent(__inputs.search_term.trim());
let searchUrl =
  "https://www.youtube.com/results?search_query=" + encodedSearchTerm;

console.log("Constructed search URL:", searchUrl);

let targetTabId = __inputs.tabId;

// Navigate to search URL
if (targetTabId) {
  // Use provided tab - update URL and make active
  console.log("Using provided tabId:", targetTabId);

  let updateResult = await tab_update({
    tabId: targetTabId,
    url: searchUrl,
    active: true,
  });

  if (!updateResult) {
    return {
      success: false,
      error: "Failed to update tab with search URL",
      tabId: targetTabId,
      searchUrl: searchUrl,
      search_term: __inputs.search_term,
    };
  }

  console.log("Tab updated successfully");
} else {
  // No tabId provided, always create new tab
  console.log("No tabId provided, creating new tab");

  let newTab = await tab_create({
    url: searchUrl,
    active: true,
  });

  if (!newTab || !newTab.id) {
    return {
      success: false,
      error: "Failed to create new tab with search URL",
      tabId: null,
      searchUrl: searchUrl,
      search_term: __inputs.search_term,
    };
  }

  targetTabId = newTab.id;
  console.log("New tab created successfully with ID:", targetTabId);
}

// Wait for navigation to complete
await new Promise((resolve) => setTimeout(resolve, 2000));

// Verify navigation succeeded by checking the tab URL
let verificationTabs = await tab_query({});
let currentTab = verificationTabs.find((t) => t.id === targetTabId);

if (!currentTab) {
  return {
    success: false,
    error: "Tab verification failed - tab not found after navigation",
    tabId: targetTabId,
    searchUrl: searchUrl,
    search_term: __inputs.search_term,
  };
}

console.log("Current tab URL after navigation:", currentTab.url);

// Check if we're on a YouTube search results page
if (
  !currentTab.url.includes("youtube.com/results") ||
  !currentTab.url.includes("search_query=")
) {
  return {
    success: false,
    error:
      "Navigation verification failed - not on YouTube search results page",
    tabId: targetTabId,
    searchUrl: searchUrl,
    search_term: __inputs.search_term,
    actualUrl: currentTab.url,
  };
}

console.log("YouTube search navigation completed successfully");

return {
  success: true,
  tabId: targetTabId,
  searchUrl: searchUrl,
  search_term: __inputs.search_term,
};
