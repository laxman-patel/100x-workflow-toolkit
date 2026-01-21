console.log("Starting sheet creation workflow...");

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

// Get initial sheet count for verification
let initialSheets = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab" },
});

if (!initialSheets) {
  return {
    success: false,
    error: "Could not find sheet tabs - not a Google Sheets page",
  };
}

let initialCount = initialSheets.length;
console.log("Initial sheet count:", initialCount);

// Click the "Add Sheet" button
let addButton = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "[aria-label='Add Sheet']" },
});

if (!addButton) {
  return { success: false, error: "Add Sheet button not found" };
}

console.log("Clicking Add Sheet button...");
await dom_click({
  tabId: targetTabId,
  phantom: addButton,
  captureDelay: 1000,
});

// Wait for new sheet to be created
await new Promise((resolve) => setTimeout(resolve, 500));

// Verify new sheet was created
let newSheets = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab" },
});

if (!newSheets || newSheets.length <= initialCount) {
  return { success: false, error: "New sheet was not created" };
}

console.log("New sheet count:", newSheets.length);

// Find the active sheet (newly created)
let activeSheet = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab.docs-sheet-active-tab" },
});

if (!activeSheet) {
  return { success: false, error: "Could not identify the new sheet" };
}

let currentSheetName = activeSheet.innerText;
console.log("New sheet created with name:", currentSheetName);

// If custom name provided, rename the sheet
if (__inputs.sheetName && __inputs.sheetName !== currentSheetName) {
  console.log("Renaming sheet to:", __inputs.sheetName);

  // Click on the sheet tab to open context menu
  await dom_click({
    tabId: targetTabId,
    phantom: activeSheet,
    captureDelay: 300,
  });

  // Find and click "Rename" in the context menu
  let renameOption = await dom_querySelector({
    tabId: targetTabId,
    phantom: {
      selector: ".goog-menu[style*='visibility: visible'] .goog-menuitem",
    },
  });

  if (renameOption) {
    // Look for the rename option (usually index 3 based on discovery)
    let menuItems = await dom_querySelectorAll({
      tabId: targetTabId,
      phantom: {
        selector: ".goog-menu[style*='visibility: visible'] .goog-menuitem",
      },
    });

    let renameItem = menuItems.find((item) =>
      item.innerText.toLowerCase().includes("rename"),
    );
    if (renameItem) {
      await dom_click({
        tabId: targetTabId,
        phantom: { selector: renameItem.selector, index: renameItem.index },
        captureDelay: 300,
      });

      // Find the rename input field and type new name
      let renameInput = await dom_querySelector({
        tabId: targetTabId,
        phantom: { selector: "input[type='text'], .docs-sheet-tab input" },
      });

      if (renameInput) {
        await dom_typeText({
          tabId: targetTabId,
          phantom: renameInput,
          text: __inputs.sheetName,
          clearFirst: true,
          finishKeys: ["Enter"],
        });

        // Wait for rename to complete
        await new Promise((resolve) => setTimeout(resolve, 500));
        currentSheetName = __inputs.sheetName;
        console.log("Sheet renamed to:", currentSheetName);
      }
    }
  }
}

// Final verification
let finalSheets = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab" },
});

return {
  success: true,
  sheetName: currentSheetName,
  sheetCount: finalSheets ? finalSheets.length : newSheets.length,
  __memory: [
    {
      action: "store",
      content: `Google Sheets sheet creation: Add button selector [aria-label='Add Sheet'], sheet tabs .docs-sheet-tab, active sheet .docs-sheet-active-tab`,
      keywords: [
        "google",
        "sheets",
        "create",
        "sheet",
        "selector",
        "docs.google.com",
      ],
    },
  ],
};
