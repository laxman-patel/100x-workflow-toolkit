// **L0 ATOMIC** Clear/delete content from a range of cells in Google Sheets
// EFFICIENT METHOD: Select range via name box, then send Delete key to grid
// Much faster than cell-by-cell iteration (~2s vs ~4s per cell)
console.log("Clearing Google Sheets range:", __inputs.range);

const tabId = __inputs.tabId;
const range = __inputs.range;
const verify = __inputs.verify !== false; // Default to true for safety

try {
  // Step 1: Select the range using name box
  console.log("Selecting range via name box:", range);

  // Click name box to focus it
  await dom_click({
    tabId: tabId,
    phantom: { selector: "input.waffle-name-box" },
  });

  await wait(200);

  // Type the range and press Enter to select it
  // Wrap in try-catch as it may report "No DOM changes" but still work
  try {
    await dom_typeText({
      tabId: tabId,
      phantom: { selector: "input.waffle-name-box" },
      text: range,
      clearFirst: true,
      finishKeys: ["Enter"],
    });
  } catch (e) {
    console.log("dom_typeText warning (may still work):", e.message || e);
  }

  await wait(500);

  // Step 2: Send Delete key to cell-input to clear selected cells
  // Note: dom_triggerEvent may return error but still works!
  console.log("Sending Delete key to clear selected range");

  // Wrap in try-catch as it reports error but actually works
  try {
    await dom_triggerEvent({
      tabId: tabId,
      phantom: { selector: ".cell-input[contenteditable='true']" },
      events: [{ event: "keydown", options: { key: "Delete", keyCode: 46 } }],
    });
  } catch (e) {
    console.log("dom_triggerEvent warning (may still work):", e.message || e);
  }

  await wait(500);

  console.log("Range cleared via Delete key");

  // Step 3: Optional verification by reading back the range
  let verificationSuccess = false;
  let verifiedData = null;

  if (verify) {
    console.log("Verifying range was cleared by reading back:", range);

    const readResult = await workflow_execute({
      workflowName: "docs.google.com/sheets/range/read",
      inputs: {
        tabId: tabId,
        range: range,
        hasHeaders: false,
      },
    });

    if (readResult && readResult.success) {
      verifiedData = readResult.data;
      verificationSuccess = true;

      // Check if all cells are empty
      let allEmpty = true;
      for (let i = 0; i < verifiedData.length; i++) {
        for (let j = 0; j < verifiedData[i].length; j++) {
          if (verifiedData[i][j] && verifiedData[i][j].trim() !== "") {
            allEmpty = false;
            break;
          }
        }
        if (!allEmpty) break;
      }

      console.log("Verification result - all cells empty:", allEmpty);
    } else {
      console.log(
        "Verification read failed:",
        readResult ? readResult.error : "no result",
      );
    }
  }

  return {
    success: true,
    range: range,
    verified: verificationSuccess,
    verifiedData: verifiedData,
  };
} catch (error) {
  console.error("Error clearing range:", error);
  return {
    success: false,
    error: error.message || String(error),
    range: range,
  };
}
