// **L0 ATOMIC** Read a range of cells from Google Sheets using export URL
// FAST: Uses Google Sheets export API instead of slow cell-by-cell or clipboard methods
console.log("Reading range from Google Sheets:", __inputs.range);

const range = __inputs.range;
const hasHeaders = __inputs.hasHeaders || false;

try {
  // Step 1: Get the spreadsheet ID and sheet ID from the tab URL
  let spreadsheetId = null;
  let sheetId = 0;

  // If tabId provided, get URL from tab
  if (__inputs.tabId) {
    const allTabs = await tab_query({});
    const tabInfo = allTabs.filter((t) => t.id === __inputs.tabId);
    if (tabInfo && tabInfo.length > 0) {
      const url = tabInfo[0].url;
      // Extract spreadsheet ID from URL: /d/{spreadsheetId}/
      const idMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (idMatch) {
        spreadsheetId = idMatch[1];
      }
      // Extract sheet ID from URL: gid={sheetId}
      const gidMatch = url.match(/gid=(\d+)/);
      if (gidMatch) {
        sheetId = gidMatch[1];
      }
    }
  }

  // Allow direct spreadsheetId input as override
  if (__inputs.spreadsheetId) {
    spreadsheetId = __inputs.spreadsheetId;
  }
  if (__inputs.sheetId !== undefined) {
    sheetId = __inputs.sheetId;
  }

  if (!spreadsheetId) {
    return {
      success: false,
      error:
        "Could not determine spreadsheet ID. Provide tabId or spreadsheetId.",
      range: range,
    };
  }

  console.log("Spreadsheet ID:", spreadsheetId, "Sheet ID:", sheetId);

  // Step 2: Build export URL with range parameter
  const exportUrl =
    "https://docs.google.com/spreadsheets/d/" +
    spreadsheetId +
    "/export?format=csv&gid=" +
    sheetId +
    "&range=" +
    encodeURIComponent(range);

  console.log("Fetching data from export URL");

  // Step 3: Fetch the CSV data
  const response = await api_request({
    method: "GET",
    url: exportUrl,
    timeout: 15000,
  });

  if (!response || response.status !== 200) {
    return {
      success: false,
      error:
        "Failed to fetch range data. Status: " +
        (response ? response.status : "no response"),
      range: range,
    };
  }

  const csvText = response.data;
  console.log("Received CSV data:", csvText.length, "characters");

  // Step 4: Parse CSV into 2D array
  // Handle CSV properly (commas inside quotes, etc.)
  function parseCSV(text) {
    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (inQuotes) {
        if (char === '"' && nextChar === '"') {
          // Escaped quote
          currentCell += '"';
          i++; // Skip next quote
        } else if (char === '"') {
          // End of quoted field
          inQuotes = false;
        } else {
          currentCell += char;
        }
      } else {
        if (char === '"') {
          // Start of quoted field
          inQuotes = true;
        } else if (char === ",") {
          // Field separator
          currentRow.push(currentCell);
          currentCell = "";
        } else if (char === "\r" && nextChar === "\n") {
          // Windows line ending
          currentRow.push(currentCell);
          rows.push(currentRow);
          currentRow = [];
          currentCell = "";
          i++; // Skip \n
        } else if (char === "\n") {
          // Unix line ending
          currentRow.push(currentCell);
          rows.push(currentRow);
          currentRow = [];
          currentCell = "";
        } else {
          currentCell += char;
        }
      }
    }

    // Don't forget the last cell/row
    if (currentCell || currentRow.length > 0) {
      currentRow.push(currentCell);
      rows.push(currentRow);
    }

    return rows;
  }

  const data = parseCSV(csvText);

  if (data.length === 0) {
    return {
      success: true,
      range: range,
      rawText: csvText,
      data: [],
      rows: 0,
      cols: 0,
    };
  }

  // Ensure all rows have the same number of columns
  let maxCols = 0;
  for (let i = 0; i < data.length; i++) {
    if (data[i].length > maxCols) {
      maxCols = data[i].length;
    }
  }
  const normalizedData = data.map((row) => {
    while (row.length < maxCols) {
      row.push("");
    }
    return row;
  });

  console.log(
    "Parsed range data:",
    normalizedData.length,
    "rows x",
    maxCols,
    "cols",
  );

  // Step 5: If hasHeaders is true, convert to array of objects
  let structuredData = normalizedData;
  let headers = undefined;

  if (hasHeaders && normalizedData.length > 1) {
    headers = normalizedData[0];
    const dataRows = normalizedData.slice(1);

    structuredData = dataRows.map((row) => {
      const obj = {};
      headers.forEach((header, index) => {
        obj[header] = row[index] || "";
      });
      return obj;
    });

    console.log("Converted to object format with headers:", headers);
  }

  return {
    success: true,
    range: range,
    rawText: csvText,
    data:
      hasHeaders && normalizedData.length > 1 ? structuredData : normalizedData,
    headers: headers,
    rows: normalizedData.length,
    cols: maxCols,
  };
} catch (error) {
  console.error("Error reading range:", error);
  return {
    success: false,
    error: error.message || String(error),
    range: range,
  };
}
