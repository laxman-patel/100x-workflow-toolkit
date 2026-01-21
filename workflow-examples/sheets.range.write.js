// **L0 ATOMIC** Write data to a range of cells in Google Sheets
// Accepts 2D array or tab/newline separated string
// Uses clipboard paste for multi-cell writes - formulas are evaluated
console.log("Writing data to Google Sheets range:", __inputs.range);

const tabId = __inputs.tabId;
let range = __inputs.range;
let data = __inputs.data;
const verify = __inputs.verify !== false;

// Handle range that might include ":" - extract just the start cell
if (range && range.includes(":")) {
  range = range.split(":")[0];
}

if (data === undefined || data === null) {
  return {
    success: false,
    error: "Data input is required",
    receivedInputs: Object.keys(__inputs),
  };
}

try {
  // Step 1: Convert 2D array to string format if needed
  let dataString;
  let rows = 0;
  let cols = 0;

  if (Array.isArray(data)) {
    // Convert 2D array to tab/newline separated string
    console.log("Converting 2D array to string format");
    rows = data.length;
    // Calculate max columns without spread operator
    cols = 0;
    for (let i = 0; i < data.length; i++) {
      if (data[i].length > cols) {
        cols = data[i].length;
      }
    }

    // Build string manually without arrow functions in map
    let rowStrings = [];
    for (let i = 0; i < data.length; i++) {
      rowStrings.push(data[i].join("\t"));
    }
    dataString = rowStrings.join("\n");
  } else {
    // Parse string format to determine dimensions
    console.log("Using string format data");
    dataString = data;
    const dataRows = dataString.split("\n");
    rows = dataRows.length;
    // Calculate max columns without spread operator
    cols = 0;
    for (let i = 0; i < dataRows.length; i++) {
      const colCount = dataRows[i].split("\t").length;
      if (colCount > cols) {
        cols = colCount;
      }
    }
  }

  console.log("Data dimensions:", rows, "rows x", cols, "cols");

  // Step 2: Navigate to starting cell using name box directly
  console.log("Navigating to starting cell:", range);

  // Click name box to focus it
  await dom_click({
    tabId: tabId,
    phantom: { selector: "#t-name-box" },
    events: [{ action: "click" }],
  });

  await wait(200);

  // Type cell reference and press Enter to navigate
  const navResult = await dom_typeText({
    tabId: tabId,
    phantom: { selector: "#t-name-box" },
    text: range,
    clearFirst: true,
    finishKeys: ["Enter"],
  });

  if (!navResult || !navResult.success) {
    return {
      success: false,
      error: "Failed to navigate to starting cell: " + range,
    };
  }

  // Wait for navigation to settle
  await wait(300);

  // Step 3: Paste the data using clipboard directly to cell-input
  // Don't click cell first - stay in selection mode for multi-cell paste
  console.log("Pasting data via clipboard");

  const pasteResult = await dom_clipboard({
    tabId: tabId,
    phantom: { selector: '.cell-input[contenteditable="true"]' },
    operation: "paste",
    text: dataString,
  });

  if (!pasteResult || !pasteResult.success) {
    return {
      success: false,
      error: "Clipboard paste failed",
    };
  }

  console.log("Data written, calculating written range...");

  // Step 5: Calculate the actual range that was written
  // Parse start cell (e.g., "A10" -> col "A", row 10)
  const cellMatch = range.match(/^([A-Z]+)(\d+)$/i);
  if (!cellMatch) {
    return {
      success: false,
      error: "Invalid range format: " + range,
    };
  }

  const startCol = cellMatch[1].toUpperCase();
  const startRow = parseInt(cellMatch[2]);

  // Convert column letter to number (A=1, B=2, ..., Z=26, AA=27)
  function colToNum(col) {
    let num = 0;
    for (let i = 0; i < col.length; i++) {
      num = num * 26 + (col.charCodeAt(i) - 64);
    }
    return num;
  }

  // Convert number back to column letter
  function numToCol(num) {
    let col = "";
    while (num > 0) {
      num--;
      col = String.fromCharCode(65 + (num % 26)) + col;
      num = Math.floor(num / 26);
    }
    return col;
  }

  const endCol = numToCol(colToNum(startCol) + cols - 1);
  const endRow = startRow + rows - 1;
  const writtenRange = startCol + startRow + ":" + endCol + endRow;

  console.log("Written range:", writtenRange);

  // Wait for Google Sheets to process the write
  await wait(500);

  // Step 6: Verify by reading back the written data
  let verifiedData = null;
  let verificationSuccess = false;

  if (__inputs.verify !== false) {
    console.log("Verifying written data by reading range:", writtenRange);

    const readResult = await workflow_execute({
      workflowName: "docs.google.com/sheets/range/read",
      inputs: {
        tabId: tabId,
        range: writtenRange,
        hasHeaders: false,
      },
    });

    if (readResult && readResult.success) {
      verifiedData = readResult.data;
      verificationSuccess = true;
      console.log(
        "Verification successful, read back:",
        readResult.rows,
        "rows x",
        readResult.cols,
        "cols",
      );
    } else {
      console.log(
        "Verification read failed:",
        readResult ? readResult.error : "no result",
      );
    }
  }

  return {
    success: true,
    range: writtenRange,
    dimensions: {
      rows: rows,
      cols: cols,
    },
    verified: verificationSuccess,
    verifiedData: verifiedData,
  };
} catch (error) {
  console.error("Error writing to range:", error);
  return {
    success: false,
    error: error.message,
    range: range,
  };
}
