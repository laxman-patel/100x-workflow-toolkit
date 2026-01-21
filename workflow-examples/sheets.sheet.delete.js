console.log("Starting sheet deletion workflow...");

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
console.log("Target sheet to delete:", __inputs.sheetName);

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

console.log("Found", allSheets.length, "sheets total");

// Find the target sheet by name
let targetSheet = null;
for (let sheet of allSheets) {
  if (sheet.innerText === __inputs.sheetName) {
    targetSheet = sheet;
    break;
  }
}

if (!targetSheet) {
  return {
    success: false,
    error: `Sheet "${__inputs.sheetName}" not found. Available sheets: ${allSheets.map((s) => s.innerText).join(", ")}`,
  };
}

console.log("Found target sheet:", targetSheet.innerText);

// Safety check - require confirmation
if (!__inputs.confirm) {
  return {
    success: false,
    error:
      "Deletion requires confirm: true flag for safety. Sheet exists but not deleted.",
  };
}

// Cannot delete the last remaining sheet
if (allSheets.length === 1) {
  return {
    success: false,
    error: "Cannot delete the last remaining sheet in the spreadsheet",
  };
}

console.log("Safety checks passed, proceeding with deletion...");

// First, click to switch to the target sheet (if not already active)
await dom_click({
  tabId: targetTabId,
  phantom: { selector: targetSheet.selector, index: targetSheet.index },
  captureDelay: 300,
});

// Wait for switch
await new Promise((resolve) => setTimeout(resolve, 300));

// Now click again on the active sheet tab to open context menu
// The sheet tab should now be active, so clicking opens the dropdown menu
let activeSheet = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab.docs-sheet-active-tab" },
});

if (!activeSheet || activeSheet.innerText !== __inputs.sheetName) {
  return {
    success: false,
    error: "Failed to switch to target sheet before deletion",
  };
}

// Right-click on active sheet tab to open context menu (contextmenu event required)
let menuResult = await workflow_execute({
  tabId: targetTabId,
  context: "tab-document",
  code: `
    let activeTab = document.querySelector('.docs-sheet-tab.docs-sheet-active-tab');
    if (!activeTab) return { error: "No active sheet tab found" };

    let rect = activeTab.getBoundingClientRect();

    // Create and dispatch contextmenu event (right-click)
    let contextMenuEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      view: window,
      button: 2,
      buttons: 2,
      clientX: rect.x + rect.width / 2,
      clientY: rect.y + rect.height / 2
    });

    activeTab.dispatchEvent(contextMenuEvent);

    // Wait for menu to appear
    await new Promise(r => setTimeout(r, 600));

    // Check if menu appeared
    let menuItems = document.querySelectorAll('.goog-menu[style*="visibility: visible"] .goog-menuitem');
    return { success: menuItems.length > 0, count: menuItems.length };
  `,
});

if (!menuResult || !menuResult.success) {
  return {
    success: false,
    error: "Context menu did not appear after right-clicking sheet tab",
  };
}

// Wait a bit more for menu to stabilize
await new Promise((resolve) => setTimeout(resolve, 200));

// Find the visible context menu and look for Delete option
let menuItems = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: {
    selector: ".goog-menu[style*='visibility: visible'] .goog-menuitem",
  },
});

if (!menuItems || menuItems.length === 0) {
  return { success: false, error: "Context menu items not found" };
}

console.log("Context menu opened with", menuItems.length, "items");

// Find the Delete menu item
let deleteItem = null;
for (let item of menuItems) {
  if (item.innerText && item.innerText.toLowerCase().includes("delete")) {
    deleteItem = item;
    break;
  }
}

if (!deleteItem) {
  return {
    success: false,
    error:
      "Delete option not found in context menu. Available options: " +
      menuItems.map((item) => item.innerText).join(", "),
  };
}

console.log("Found Delete option, clicking...");

// Click the Delete option
await dom_click({
  tabId: targetTabId,
  phantom: { selector: deleteItem.selector, index: deleteItem.index },
  captureDelay: 500,
});

// Wait for confirmation dialog to appear
await new Promise((resolve) => setTimeout(resolve, 500));

// Handle confirmation dialog - click OK button using dom_click
console.log("Looking for confirmation dialog OK button...");

let okButton = await dom_querySelector({
  tabId: targetTabId,
  phantom: { selector: "button[name='ok']" },
});

if (okButton) {
  console.log("Found OK button, clicking to confirm deletion...");
  await dom_click({
    tabId: targetTabId,
    phantom: { selector: "button[name='ok']" },
    captureDelay: 500,
  });
} else {
  console.log(
    "No confirmation dialog found, deletion may have proceeded automatically",
  );
}

// Wait for deletion to complete
await new Promise((resolve) => setTimeout(resolve, 800));

// Verify the sheet was deleted
let remainingSheets = await dom_querySelectorAll({
  tabId: targetTabId,
  phantom: { selector: ".docs-sheet-tab" },
});

if (!remainingSheets) {
  return {
    success: false,
    error: "Could not verify deletion - sheet tabs not found",
  };
}

// Check if the target sheet still exists
let stillExists = remainingSheets.some(
  (sheet) => sheet.innerText === __inputs.sheetName,
);

if (stillExists) {
  return {
    success: false,
    error: "Sheet deletion failed - sheet still exists",
  };
}

console.log(
  "Sheet successfully deleted. Remaining sheets:",
  remainingSheets.length,
);

return {
  success: true,
  deletedSheet: __inputs.sheetName,
  remainingSheets: remainingSheets.length,
  __memory: [
    {
      action: "store",
      content: `Google Sheets sheet deletion: Context menu selector .goog-menu[style*='visibility: visible'] .goog-menuitem, Delete option found by text content`,
      keywords: [
        "google",
        "sheets",
        "delete",
        "sheet",
        "context",
        "menu",
        "docs.google.com",
      ],
    },
  ],
};
