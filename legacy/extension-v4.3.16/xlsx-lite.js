(() => {
  "use strict";

  const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const XML_NS = "http://www.w3.org/XML/1998/namespace";

  function parseXml(text, label) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const parserError = doc.getElementsByTagName("parsererror")[0];
    if (parserError) {
      throw new Error(`Некоректний XML у ${label}: ${parserError.textContent}`);
    }
    return doc;
  }

  function childElementsByLocalName(parent, name) {
    return [...parent.childNodes].filter(
      (node) => node.nodeType === Node.ELEMENT_NODE && node.localName === name
    );
  }

  function descendantsByLocalName(parent, name) {
    return [...parent.getElementsByTagNameNS("*", name)];
  }

  function firstDescendant(parent, name) {
    return parent.getElementsByTagNameNS("*", name)[0] || null;
  }

  function normalizeZipPath(path) {
    const parts = [];
    for (const part of path.replace(/^\//, "").split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") parts.pop();
      else parts.push(part);
    }
    return parts.join("/");
  }

  function resolveTarget(baseFile, target) {
    if (target.startsWith("/")) return normalizeZipPath(target);
    const baseDir = baseFile.slice(0, baseFile.lastIndexOf("/") + 1);
    return normalizeZipPath(baseDir + target);
  }

  function columnLetters(cellRef) {
    const match = /^([A-Z]+)\d+$/i.exec(cellRef || "");
    return match ? match[1].toUpperCase() : "";
  }

  function rowNumber(cellRef) {
    const match = /^[A-Z]+(\d+)$/i.exec(cellRef || "");
    return match ? Number(match[1]) : 0;
  }

  function columnToNumber(letters) {
    let value = 0;
    for (const char of String(letters).toUpperCase()) {
      value = value * 26 + (char.charCodeAt(0) - 64);
    }
    return value;
  }

  function numberToColumn(value) {
    let output = "";
    let current = Number(value);
    while (current > 0) {
      current -= 1;
      output = String.fromCharCode(65 + (current % 26)) + output;
      current = Math.floor(current / 26);
    }
    return output;
  }

  function formatDate(day, month, year) {
    const dd = String(day).padStart(2, "0");
    const mm = String(month).padStart(2, "0");
    return `${dd}.${mm}.${year}`;
  }

  function cleanImportedText(value) {
    return String(value ?? "")
      .normalize("NFKC")
      .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
      .replace(/\u00A0/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  function normalizeDateText(value) {
    const text = String(value ?? "").trim();
    if (!text) return "";

    let match = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/.exec(text);
    if (match) return formatDate(match[1], match[2], match[3]);

    match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:T.*)?$/.exec(text);
    if (match) return formatDate(match[3], match[2], match[1]);

    return text;
  }

  function excelSerialToDate(serial, date1904) {
    const numeric = Number(serial);
    if (!Number.isFinite(numeric)) return normalizeDateText(serial);

    const epoch = date1904
      ? Date.UTC(1904, 0, 1)
      : Date.UTC(1899, 11, 30);
    const date = new Date(epoch + Math.round(numeric * 86400000));
    return formatDate(date.getUTCDate(), date.getUTCMonth() + 1, date.getUTCFullYear());
  }

  class Workbook {
    constructor(file, zip, workbookDoc, sheetDoc, sheetPath, sharedStrings, date1904) {
      this.file = file;
      this.zip = zip;
      this.workbookDoc = workbookDoc;
      this.sheetDoc = sheetDoc;
      this.sheetPath = sheetPath;
      this.sharedStrings = sharedStrings;
      this.date1904 = date1904;
      this._reindex();
    }

    static async open(file) {
      if (!file) throw new Error("Файл не вибрано.");
      if (!/\.xlsx$/i.test(file.name)) {
        throw new Error("Підтримуються лише файли .xlsx.");
      }

      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const workbookPath = "xl/workbook.xml";
      const relsPath = "xl/_rels/workbook.xml.rels";
      const workbookFile = zip.file(workbookPath);
      const relsFile = zip.file(relsPath);
      if (!workbookFile || !relsFile) {
        throw new Error("Файл не схожий на коректний XLSX.");
      }

      const workbookDoc = parseXml(await workbookFile.async("text"), workbookPath);
      const relsDoc = parseXml(await relsFile.async("text"), relsPath);
      const firstSheet = firstDescendant(workbookDoc, "sheet");
      if (!firstSheet) throw new Error("У книзі немає аркушів.");

      const relationId =
        firstSheet.getAttributeNS(REL_NS, "id") || firstSheet.getAttribute("r:id");
      const relation = descendantsByLocalName(relsDoc, "Relationship").find(
        (node) => node.getAttribute("Id") === relationId
      );
      if (!relation) throw new Error("Не знайдено файл першого аркуша.");

      const sheetPath = resolveTarget(workbookPath, relation.getAttribute("Target"));
      const sheetFile = zip.file(sheetPath);
      if (!sheetFile) throw new Error(`Не знайдено ${sheetPath}.`);
      const sheetDoc = parseXml(await sheetFile.async("text"), sheetPath);

      const sharedStrings = [];
      const stringsFile = zip.file("xl/sharedStrings.xml");
      if (stringsFile) {
        const stringsDoc = parseXml(
          await stringsFile.async("text"),
          "xl/sharedStrings.xml"
        );
        for (const si of descendantsByLocalName(stringsDoc, "si")) {
          sharedStrings.push(
            descendantsByLocalName(si, "t").map((node) => node.textContent).join("")
          );
        }
      }

      const workbookPr = firstDescendant(workbookDoc, "workbookPr");
      const date1904 = ["1", "true"].includes(
        String(workbookPr?.getAttribute("date1904") || "").toLowerCase()
      );

      return new Workbook(
        file,
        zip,
        workbookDoc,
        sheetDoc,
        sheetPath,
        sharedStrings,
        date1904
      );
    }

    _reindex() {
      this.sheetData = firstDescendant(this.sheetDoc, "sheetData");
      if (!this.sheetData) throw new Error("Аркуш не містить sheetData.");

      this.rows = new Map();
      this.cells = new Map();

      for (const row of childElementsByLocalName(this.sheetData, "row")) {
        const number = Number(row.getAttribute("r"));
        if (number) this.rows.set(number, row);
        for (const cell of childElementsByLocalName(row, "c")) {
          const ref = String(cell.getAttribute("r") || "").toUpperCase();
          if (ref) this.cells.set(ref, cell);
        }
      }
    }

    _cellValue(cell) {
      if (!cell) return "";
      const type = cell.getAttribute("t") || "n";

      if (type === "inlineStr") {
        return descendantsByLocalName(cell, "t")
          .map((node) => node.textContent)
          .join("");
      }

      const valueNode = firstDescendant(cell, "v");
      const value = valueNode?.textContent ?? "";

      if (type === "s") return this.sharedStrings[Number(value)] ?? "";
      if (type === "b") return value === "1" ? "TRUE" : "FALSE";
      if (type === "str" || type === "d" || type === "e") return value;
      if (value === "") return "";

      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : value;
    }

    get(ref) {
      return this._cellValue(this.cells.get(String(ref).toUpperCase()));
    }

    getText(ref) {
      const value = this.get(ref);
      return value === null || value === undefined ? "" : String(value);
    }

    getDate(ref) {
      const value = this.get(ref);
      if (typeof value === "number") return excelSerialToDate(value, this.date1904);
      return normalizeDateText(value);
    }

    getDataRows(startRow) {
      const rows = [];
      const rowNumbers = [...this.rows.keys()]
        .filter((number) => number >= startRow)
        .sort((a, b) => a - b);

      for (const row of rowNumbers) {
        const record = {
          row,
          kp: cleanImportedText(this.getText(`B${row}`)),
          missingLastName: cleanImportedText(this.getText(`C${row}`)),
          missingFirstName: cleanImportedText(this.getText(`D${row}`)),
          missingMiddleName: cleanImportedText(this.getText(`E${row}`)),
          missingBirthday: cleanImportedText(this.getDate(`F${row}`)),
          ownerLastName: cleanImportedText(this.getText(`H${row}`)),
          ownerFirstName: cleanImportedText(this.getText(`I${row}`)),
          ownerMiddleName: cleanImportedText(this.getText(`J${row}`))
        };

        const hasData = [
          record.kp,
          record.missingLastName,
          record.missingFirstName,
          record.missingMiddleName,
          record.missingBirthday,
          record.ownerLastName,
          record.ownerFirstName,
          record.ownerMiddleName
        ].some((value) => String(value || "").trim() !== "");

        if (hasData) rows.push(record);
      }
      return rows;
    }

    _ensureRow(number) {
      let row = this.rows.get(number);
      if (row) return row;

      row = this.sheetDoc.createElementNS(NS, "row");
      row.setAttribute("r", String(number));
      row.setAttribute("spans", "1:20");

      const nextRow = [...this.rows.entries()]
        .filter(([rowNumber]) => rowNumber > number)
        .sort((a, b) => a[0] - b[0])[0]?.[1];

      this.sheetData.insertBefore(row, nextRow || null);
      this.rows.set(number, row);
      return row;
    }

    _ensureCell(ref, fallbackRefs = []) {
      const normalizedRef = String(ref).toUpperCase();
      let cell = this.cells.get(normalizedRef);
      if (cell) return cell;

      const rowNum = rowNumber(normalizedRef);
      const colNum = columnToNumber(columnLetters(normalizedRef));
      const row = this._ensureRow(rowNum);

      cell = this.sheetDoc.createElementNS(NS, "c");
      cell.setAttribute("r", normalizedRef);

      for (const fallbackRef of fallbackRefs) {
        const fallback = this.cells.get(String(fallbackRef).toUpperCase());
        const style = fallback?.getAttribute("s");
        if (style !== null && style !== undefined) {
          cell.setAttribute("s", style);
          break;
        }
      }

      const nextCell = childElementsByLocalName(row, "c").find(
        (candidate) =>
          columnToNumber(columnLetters(candidate.getAttribute("r"))) > colNum
      );
      row.insertBefore(cell, nextCell || null);
      row.setAttribute("spans", `1:${Math.max(20, colNum)}`);
      this.cells.set(normalizedRef, cell);
      return cell;
    }

    setText(ref, value, fallbackRefs = []) {
      const normalizedRef = String(ref).toUpperCase();
      const cell = this._ensureCell(normalizedRef, fallbackRefs);

      for (const child of [...cell.childNodes]) cell.removeChild(child);
      cell.setAttribute("t", "inlineStr");

      const inline = this.sheetDoc.createElementNS(NS, "is");
      const text = this.sheetDoc.createElementNS(NS, "t");
      const stringValue = value === null || value === undefined ? "" : String(value);
      if (/^\s|\s$|\s{2,}/.test(stringValue)) {
        text.setAttributeNS(XML_NS, "xml:space", "preserve");
      }
      text.textContent = stringValue;
      inline.appendChild(text);
      cell.appendChild(inline);

      this._expandDimension(normalizedRef);
    }

    setTextIfBlank(ref, value, fallbackRefs = []) {
      if (String(this.getText(ref)).trim() === "") {
        this.setText(ref, value, fallbackRefs);
      }
    }

    _expandDimension(ref) {
      const dimension = firstDescendant(this.sheetDoc, "dimension");
      if (!dimension) return;

      const current = dimension.getAttribute("ref") || "A1";
      const end = current.includes(":") ? current.split(":")[1] : current;
      const maxCol = Math.max(
        columnToNumber(columnLetters(end)),
        columnToNumber(columnLetters(ref))
      );
      const maxRow = Math.max(rowNumber(end), rowNumber(ref));
      dimension.setAttribute("ref", `A1:${numberToColumn(maxCol)}${maxRow}`);
    }

    async toBlob() {
      const serializer = new XMLSerializer();
      let xml = serializer.serializeToString(this.sheetDoc);
      if (!xml.startsWith("<?xml")) {
        xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${xml}`;
      }
      this.zip.file(this.sheetPath, xml);

      return this.zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      });
    }
  }

  globalThis.XlsxLite = {
    open: (file) => Workbook.open(file),
    normalizeDateText
  };
})();
