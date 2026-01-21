console.log("Starting sheet switch workflow...");

// Get the browser tab ID - use provided or default to current tab
let targetTabId = __inputs.tabId;
if (!targetTabId) {
  let activeTab = await tab_getActive();
  if (!activeTab) {
    return { success: false, error: "No active tab found" };
  }
  targetTabId = activeTab.id;
}

console.log("Using tab ID:", targetTabId);

// Get all sheet tabs
let allSheets = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab" },
});

if (!allSheets || allSheets.length === 0) {
  return {
    success: false,
    error: "Could not find sheet tabs - not a Google Sheets page",
  };
}

console.log("Found", allSheets.length, "sheets");

// Find target sheet by name or index
let targetSheet = null;
let targetIndex = -1;

if (__inputs.sheetName) {
  // Search by name
  for (let i = 0; i < allSheets.length; i++) {
    if (allSheets[i].innerText === __inputs.sheetName) {
      targetSheet = allSheets[i];
      targetIndex = i;
      break;
    }
  }

  if (!targetSheet) {
    let availableNames = allSheets.map((s) => s.innerText).join(", ");
    return {
      success: false,
      error: `Sheet "${__inputs.sheetName}" not found. Available sheets: ${availableNames}`,
    };
  }
} else if (typeof __inputs.sheetIndex === "number") {
  // Search by index
  if (__inputs.sheetIndex < 0 || __inputs.sheetIndex >= allSheets.length) {
    return {
      success: false,
      error: `Sheet index ${__inputs.sheetIndex} out of range. Valid range: 0-${allSheets.length - 1}`,
    };
  }

  targetSheet = allSheets[__inputs.sheetIndex];
  targetIndex = __inputs.sheetIndex;
} else {
  return {
    success: false,
    error: "Either sheetName or sheetIndex must be provided",
  };
}

console.log(
  "Target sheet found:",
  targetSheet.innerText,
  "at index",
  targetIndex,
);

// Check if already active
if (targetSheet.className.includes("docs-sheet-active-tab")) {
  console.log("Sheet is already active");
  return {
    success: true,
    sheetName: targetSheet.innerText,
    sheetIndex: targetIndex,
  };
}

// Click on the target sheet tab
console.log("Clicking on sheet tab...");
await dom_click({
  tabId: targetTabId,
  phantom: { selector: targetSheet.selector, index: targetSheet.index },
  captureDelay: 500,
});

// Wait for switch to complete
await new Promise((resolve) => setTimeout(resolve, 300));

// Verify the switch was successful
let activeSheet = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab.docs-sheet-active-tab" },
});

if (!activeSheet) {
  return {
    success: false,
    error: "Could not verify sheet switch - no active sheet found",
  };
}

if (activeSheet.innerText !== targetSheet.innerText) {
  return {
    success: false,
    error: `Sheet switch failed. Expected "${targetSheet.innerText}", but "${activeSheet.innerText}" is active`,
  };
}

console.log("Successfully switched to sheet:", activeSheet.innerText);

return {
  success: true,
  sheetName: activeSheet.innerText,
  sheetIndex: targetIndex,
  __memory: [
    {
      action: "store",
      content: `Google Sheets sheet switching: Sheet tabs .docs-sheet-tab, active sheet .docs-sheet-active-tab, click to switch`,
      keywords: [
        "google",
        "sheets",
        "switch",
        "sheet",
        "selector",
        "docs.google.com",
      ],
    },
  ],
};
