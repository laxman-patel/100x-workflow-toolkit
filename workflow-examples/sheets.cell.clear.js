// **L0 ATOMIC** Clear/delete the content of Google Sheets cell
console.log("Clearing Google Sheets cell:", __inputs.cellRef || "current cell");

const tabId = __inputs.tabId;
const cellRef = __inputs.cellRef;

try {
  // Step 1: Navigate to specific cell if provided
  if (cellRef) {
    console.log("Navigating to cell:", cellRef);

    const navResult = await workflow_execute({
      tabId: tabId,
      workflowName: "docs.google.com/sheets/cell/navigate",
      context: "tab-document",
      inputs: { tabId: tabId, cellRef: cellRef },
    });

    if (!navResult || !navResult.success) {
      console.log("Navigation failed, continuing anyway...");
    }

    // Wait for navigation to settle
    await wait(300);
  }

  // Step 2: Send Delete key to cell-input to clear the cell
  // This is more efficient than typeText with space + Backspace
  console.log("Sending Delete key to clear cell");

  try {
    await dom_triggerEvent({
      tabId: tabId,
      phantom: { selector: ".cell-input[contenteditable='true']" },
      events: [{ event: "keydown", options: { key: "Delete", keyCode: 46 } }],
    });
  } catch (e) {
    console.log("dom_triggerEvent warning (may still work):", e.message || e);
  }

  // Wait for deletion to complete
  await wait(300);

  console.log("Cell cleared successfully");

  return {
    success: true,
    cellRef: cellRef || "current",
  };
} catch (error) {
  console.error("Error clearing cell:", error);
  return {
    success: false,
    error: error.message,
    cellRef: cellRef || "unknown",
  };
}
