// **L0 ATOMIC** Read the value from the currently selected cell or a specific cell in Google Sheets
console.log("Reading from Google Sheets cell:", __inputs.cellRef || "current cell");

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
      inputs: { tabId: tabId, cellRef: cellRef }
    });
    
    if (!navResult || !navResult.success) {
      return {
        success: false,
        error: "Failed to navigate to cell: " + cellRef
      };
    }
    
    // Wait for navigation to settle
    await wait(300);
  }

  // Step 2: Click on the formula bar to enter edit mode
  // This is necessary because Google Sheets only shows cell value in formula bar when in edit mode
  await dom_click({
    tabId: tabId,
    phantom: { selector: '#t-formula-bar-input-container .cell-input' },
    events: [{ action: 'click' }]
  });
  
  await wait(300);

  // Step 3: Read the formula bar content (now contains the cell value)
  const formulaBarResult = await dom_getText({
    tabId: tabId,
    phantom: { selector: '#t-formula-bar-input-container .cell-input' }
  });
  
  // Step 4: Click on name box to exit edit mode (this cancels without saving)
  await dom_click({
    tabId: tabId,
    phantom: { selector: 'input.waffle-name-box' },
    events: [{ action: 'click' }]
  });

  // Step 5: Get current cell reference from name box
  const nameBoxResult = await dom_getValue({
    tabId: tabId,
    phantom: { selector: 'input.waffle-name-box' }
  });

  // Extract the actual values from the results
  const currentCell = nameBoxResult?.value || cellRef || "unknown";
  // Clean up the value - remove BOM and extra whitespace
  let cellValue = formulaBarResult?.innerText || formulaBarResult?.textContent || formulaBarResult || "";
  cellValue = cellValue.replace(/^\uFEFF/, '').trim();  // Remove BOM and trim

  // Step 4: Check if it's a formula (starts with =)
  const isFormula = cellValue.startsWith('=');
  
  console.log("Read from cell:", currentCell, "Value:", cellValue);
  
  return {
    success: true,
    cellRef: currentCell,
    value: isFormula ? cellValue : cellValue,
    formula: isFormula ? cellValue : ""
  };

} catch (error) {
  console.error("Error reading from cell:", error);
  return {
    success: false,
    error: error.message,
    cellRef: cellRef || "unknown"
  };
}
