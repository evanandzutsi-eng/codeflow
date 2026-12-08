// src/utils/multiFormatExport.js
// Tier-1 pure-JS exporters for CodeFlow documents. Every heavy dependency is
// imported lazily inside its own builder so the initial page load never pays
// for docx, exceljs, pptxgenjs, jszip, or js-yaml.
//
// Pipeline: already-sanitized structured content -> deterministic builders ->
// downloadable Blob. No server binaries, no headless browsers, no credits.
//
// White-label rule: paid plans (plan !== "free") get no CodeFlow branding in
// DOCX, XLSX, PPTX, HTML, or EPUB. Free plans keep a subtle footer.

import { sanitizeProse } from "./textStyle.js";
import { markdownToSections, buildDocumentPdfBytes } from "./pdfExport.js";

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  epub: "application/epub+zip",
  html: "text/html;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
  jsonl: "application/x-ndjson;charset=utf-8",
  yaml: "application/yaml;charset=utf-8",
  xml: "application/xml;charset=utf-8",
  toml: "application/toml;charset=utf-8",
  zip: "application/zip",
};

export const EXTENSION = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  pptx: "pptx",
  epub: "epub",
  html: "html",
  md: "md",
  csv: "csv",
  json: "json",
  jsonl: "jsonl",
  yaml: "yaml",
  xml: "xml",
  toml: "toml",
  zip: "zip",
};

export const EXPORT_FORMAT_GROUPS = [
  {
    label: "Documents",
    formats: [
      { id: "pdf", label: "PDF (Fixed)" },
      { id: "docx", label: "Word (.docx, Editable)" },
      { id: "xlsx", label: "Excel (.xlsx, Tabular)" },
      { id: "pptx", label: "PowerPoint (.pptx, Slides)" },
      { id: "epub", label: "EPUB (.epub, Ebook)" },
      { id: "html", label: "HTML (.html)" },
      { id: "md", label: "Markdown (.md)" },
    ],
  },
  {
    label: "Structured Data",
    formats: [
      { id: "csv", label: "CSV (.csv)" },
      { id: "json", label: "JSON (.json)" },
      { id: "jsonl", label: "JSONL (.jsonl)" },
      { id: "yaml", label: "YAML (.yaml)" },
      { id: "xml", label: "XML (.xml)" },
      { id: "toml", label: "TOML (.toml)" },
    ],
  },
  {
    label: "Archive",
    formats: [{ id: "zip", label: "All Formats Pack (.zip)" }],
  },
];

export const DASHBOARD_FORMAT_GROUPS = [
  {
    label: "Export",
    formats: [
      { id: "pdf", label: "PDF" },
      { id: "docx", label: "Word" },
      { id: "xlsx", label: "Excel" },
      { id: "pptx", label: "PowerPoint" },
      { id: "epub", label: "EPUB" },
      { id: "md", label: "Markdown" },
      { id: "zip", label: "ZIP pack" },
    ],
  },
];

const ALL_PACK_FORMATS = [
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "epub",
  "html",
  "md",
  "csv",
  "json",
  "jsonl",
  "yaml",
  "xml",
  "toml",
];

// ─── SHARED HELPERS ──────────────────────────────────────────────────────────

function normalizePlan(plan) {
  return String(plan || "free").toLowerCase();
}

function isPaidPlan(plan) {
  const value = normalizePlan(plan);
  return Boolean(value && value !== "free");
}

function slugify(value, fallback = "document") {
  const slug = String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeXml(value) {
  return escapeHtml(value);
}

function escapeCsvCell(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function tomlString(value) {
  return `"${String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, "\\n")
    .replace(/\t/g, "\\t")}"`;
}

function uuid() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch {
    // Fall through to the timestamp identifier.
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function prepareDocument(doc) {
  const structured = doc?.structuredContent?.sections?.length
    ? doc.structuredContent
    : {
        title: doc?.title,
        summary: "",
        sections: markdownToSections(doc?.markdownContent || ""),
      };

  const sections = (structured.sections || []).map((section) => ({
    heading: sanitizeProse(section?.heading || ""),
    body: sanitizeProse(section?.body || ""),
    bullets: (section?.bullets || []).map((bullet) => sanitizeProse(bullet)),
    table: section?.table?.headers?.length
      ? {
          headers: section.table.headers.map((header) => sanitizeProse(header)),
          rows: (section.table.rows || []).map((row) =>
            (row || []).map((cell) => sanitizeProse(cell))
          ),
        }
      : null,
  }));

  return {
    title: sanitizeProse(doc?.title || structured.title || "Untitled document"),
    docType: String(doc?.docType || "document"),
    summary: sanitizeProse(structured.summary || ""),
    sections,
  };
}

function buildMarkdown(doc, prepared) {
  if (doc?.markdownContent && String(doc.markdownContent).trim()) {
    return sanitizeProse(doc.markdownContent);
  }

  const lines = [`# ${prepared.title}`, "", prepared.docType.toUpperCase()];
  if (prepared.summary) lines.push("", prepared.summary);

  for (const section of prepared.sections) {
    lines.push("", `## ${section.heading}`);
    if (section.body) lines.push("", section.body);
    if (section.bullets.length) {
      lines.push("");
      for (const bullet of section.bullets) lines.push(`- ${bullet}`);
    }
    if (section.table) {
      lines.push("");
      lines.push(`| ${section.table.headers.join(" | ")} |`);
      lines.push(`| ${section.table.headers.map(() => "---").join(" | ")} |`);
      for (const row of section.table.rows) {
        const cells = section.table.headers.map((_, index) => row[index] ?? "");
        lines.push(`| ${cells.join(" | ")} |`);
      }
    }
  }

  return `${lines.join("\n")}\n`;
}

// ─── DOCX ────────────────────────────────────────────────────────────────────

async function buildDocx(prepared, { branded }) {
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    HeadingLevel,
    AlignmentType,
    Table,
    TableRow,
    TableCell,
    WidthType,
    ShadingType,
    Footer,
    PageNumber,
  } = await import("docx");

  const accent = branded ? "7C3AED" : "1F2937";
  const children = [];

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
      children: [new TextRun({ text: prepared.title, bold: true, color: "111827" })],
    })
  );
  children.push(
    new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `${prepared.docType.toUpperCase()}  ·  Generated ${new Date().toLocaleDateString()}`,
          color: "6B7280",
          size: 18,
        }),
      ],
    })
  );

  if (prepared.summary) {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 160 },
        children: [new TextRun({ text: prepared.summary, italics: true, color: "4B5563" })],
      })
    );
  }

  for (const section of prepared.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 100 },
        children: [new TextRun({ text: section.heading, color: accent })],
      })
    );

    if (section.body) {
      for (const paragraph of section.body.split(/\n+/)) {
        if (!paragraph.trim()) continue;
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [new TextRun({ text: paragraph })],
          })
        );
      }
    }

    for (const bullet of section.bullets) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 40 },
          children: [new TextRun({ text: bullet })],
        })
      );
    }

    if (section.table) {
      const headerRow = new TableRow({
        tableHeader: true,
        children: section.table.headers.map(
          (header) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: branded ? "EDE9FE" : "F3F4F6" },
              children: [
                new Paragraph({ children: [new TextRun({ text: header, bold: true })] }),
              ],
            })
        ),
      });

      const bodyRows = section.table.rows.map(
        (row) =>
          new TableRow({
            children: section.table.headers.map(
              (_, index) =>
                new TableCell({
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: String(row[index] ?? "") })],
                    }),
                  ],
                })
            ),
          })
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...bodyRows],
        })
      );
      children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
  }

  const footerChildren = [];
  if (branded) {
    footerChildren.push(
      new TextRun({ text: "Generated by CodeFlow  ·  ", color: "9CA3AF", size: 16 })
    );
  }
  footerChildren.push(
    new TextRun({
      children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
      color: "9CA3AF",
      size: 16,
    })
  );

  const document = new Document({
    styles: {
      default: {
        document: {
          run: { font: "Calibri", size: 22 },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    sections: [
      {
        properties: {},
        footers: {
          default: new Footer({
            children: [
              new Paragraph({ alignment: AlignmentType.CENTER, children: footerChildren }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const arrayBuffer = await Packer.toArrayBuffer(document);
  return new Uint8Array(arrayBuffer);
}

// ─── XLSX ────────────────────────────────────────────────────────────────────

async function buildXlsx(prepared, { branded }) {
  const module = await import("exceljs");
  const ExcelJS = module.default || module;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = branded ? "CodeFlow" : "";
  workbook.created = new Date();
  workbook.modified = new Date();

  const sheet = workbook.addWorksheet("Document", {
    views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1 },
  });
  sheet.columns = [{ width: 34 }, { width: 34 }, { width: 34 }, { width: 34 }];

  const headerFill = branded ? "EDE9FE" : "F3F4F6";
  const headingColor = branded ? "6D28D9" : "1F2937";

  const addTitleRow = (text, size, fill) => {
    const row = sheet.addRow([text]);
    sheet.mergeCells(row.number, 1, row.number, 4);
    const cell = sheet.getCell(row.number, 1);
    cell.font = { bold: true, size, color: { argb: fill ? "FFFFFFFF" : "FF111827" } };
    cell.alignment = { vertical: "middle", wrapText: true };
    if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    return row;
  };

  addTitleRow(prepared.title, 18, branded ? "FF7C3AED" : null);
  const meta = sheet.addRow([`${prepared.docType.toUpperCase()}   Generated ${new Date().toLocaleDateString()}`]);
  sheet.mergeCells(meta.number, 1, meta.number, 4);
  sheet.getCell(meta.number, 1).font = { size: 10, color: { argb: "FF6B7280" } };

  if (prepared.summary) {
    const row = sheet.addRow([prepared.summary]);
    sheet.mergeCells(row.number, 1, row.number, 4);
    const cell = sheet.getCell(row.number, 1);
    cell.font = { italic: true, size: 11, color: { argb: "FF4B5563" } };
    cell.alignment = { wrapText: true, vertical: "top" };
    row.height = Math.min(100, Math.max(20, Math.ceil(prepared.summary.length / 80) * 15));
  }

  sheet.addRow([]);

  for (const section of prepared.sections) {
    const headingRow = sheet.addRow([section.heading]);
    sheet.mergeCells(headingRow.number, 1, headingRow.number, 4);
    const headingCell = sheet.getCell(headingRow.number, 1);
    headingCell.font = { bold: true, size: 13, color: { argb: `FF${headingColor}` } };
    headingCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${headerFill}` } };
    headingCell.alignment = { vertical: "middle" };

    if (section.body) {
      const row = sheet.addRow([section.body]);
      sheet.mergeCells(row.number, 1, row.number, 4);
      const cell = sheet.getCell(row.number, 1);
      cell.alignment = { wrapText: true, vertical: "top" };
      cell.font = { size: 11, color: { argb: "FF374151" } };
      row.height = Math.min(160, Math.max(20, Math.ceil(section.body.length / 80) * 15));
    }

    for (const bullet of section.bullets) {
      const row = sheet.addRow([`•  ${bullet}`]);
      sheet.mergeCells(row.number, 1, row.number, 4);
      const cell = sheet.getCell(row.number, 1);
      cell.alignment = { wrapText: true, vertical: "top" };
      cell.font = { size: 11, color: { argb: "FF374151" } };
    }

    if (section.table) {
      const headerRow = sheet.addRow(section.table.headers);
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: "FF111827" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${headerFill}` } };
        cell.alignment = { wrapText: true, vertical: "middle" };
        cell.border = { bottom: { style: "thin", color: { argb: "FFD1D5DB" } } };
      });

      for (const dataRow of section.table.rows) {
        const row = sheet.addRow(section.table.headers.map((_, index) => dataRow[index] ?? ""));
        row.eachCell((cell) => {
          cell.alignment = { wrapText: true, vertical: "top" };
          cell.border = { bottom: { style: "hair", color: { argb: "FFE5E7EB" } } };
        });
      }
    }

    sheet.addRow([]);
  }

  sheet.headerFooter = {
    oddFooter: branded ? "&LGenerated by CodeFlow&RPage &P of &N" : "&RPage &P of &N",
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

// ─── PPTX ────────────────────────────────────────────────────────────────────

async function buildPptx(prepared, { branded }) {
  const module = await import("pptxgenjs");
  const PptxGenJS = module.default || module;
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = branded ? "CodeFlow" : "";
  pptx.company = branded ? "CodeFlow" : "";
  pptx.subject = prepared.title;
  pptx.title = prepared.title;

  const accent = branded ? "7C3AED" : "1F2937";

  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: "FFFFFF" };
  titleSlide.addText(prepared.title, {
    x: 0.6,
    y: 2.0,
    w: 8.8,
    h: 1.3,
    fontSize: 34,
    bold: true,
    color: "111827",
    valign: "mid",
  });
  titleSlide.addText(`${prepared.docType.toUpperCase()}  ·  ${new Date().toLocaleDateString()}`, {
    x: 0.6,
    y: 3.45,
    w: 8.8,
    h: 0.4,
    fontSize: 13,
    color: "6B7280",
    charSpacing: 1,
  });
  if (branded) {
    titleSlide.addText("Generated by CodeFlow", {
      x: 0.6,
      y: 5.35,
      w: 4,
      h: 0.3,
      fontSize: 10,
      color: "9CA3AF",
    });
  }

  for (const section of prepared.sections) {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    slide.addText(section.heading, {
      x: 0.6,
      y: 0.4,
      w: 8.8,
      h: 0.7,
      fontSize: 24,
      bold: true,
      color: accent,
    });

    let y = 1.3;
    if (section.body) {
      slide.addText(section.body, {
        x: 0.6,
        y,
        w: 8.8,
        h: 1.4,
        fontSize: 14,
        color: "374151",
        valign: "top",
      });
      y += 1.5;
    }

    if (section.bullets.length) {
      const bullets = section.bullets.slice(0, 8).map((bullet) => ({
        text: bullet,
        options: { bullet: true, fontSize: 14, color: "374151", breakLine: true, paraSpaceAfter: 6 },
      }));
      slide.addText(bullets, { x: 0.6, y, w: 8.8, h: 3.2, valign: "top" });
      y += 3.2;
    }

    if (section.table) {
      const rows = [
        section.table.headers.map((header) => ({
          text: header,
          options: { bold: true, fill: { color: branded ? "EDE9FE" : "F3F4F6" }, fontSize: 10 },
        })),
        ...section.table.rows.slice(0, 8).map((row) =>
          section.table.headers.map((_, index) => ({
            text: String(row[index] ?? ""),
            options: { fontSize: 9 },
          }))
        ),
      ];
      slide.addTable(rows, {
        x: 0.6,
        y: Math.min(y, 4.3),
        w: 8.8,
        border: { type: "solid", color: "E5E7EB", pt: 1 },
        autoPage: false,
      });
    }

    if (branded) {
      slide.addText("CodeFlow", {
        x: 8.5,
        y: 5.35,
        w: 1.1,
        h: 0.3,
        fontSize: 9,
        color: "C4B5FD",
        align: "right",
      });
    }
  }

  const output = await pptx.write({ outputType: "arraybuffer" });
  return output instanceof Uint8Array ? output : new Uint8Array(output);
}

// ─── EPUB (EPUB 3 via JSZip) ─────────────────────────────────────────────────

async function buildEpub(prepared, { branded }) {
  const module = await import("jszip");
  const JSZip = module.default || module;
  const zip = new JSZip();
  const identifier = `urn:uuid:${uuid()}`;
  const modified = nowIso();

  const publisherMeta = branded
    ? `    <dc:creator>CodeFlow</dc:creator>\n    <dc:publisher>CodeFlow</dc:publisher>\n`
    : "";

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(identifier)}</dc:identifier>
    <dc:title>${escapeXml(prepared.title)}</dc:title>
    <dc:language>en</dc:language>
${publisherMeta}    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="styles.css" media-type="text/css"/>
    <item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="text"/>
  </spine>
</package>`;

  const navItems = prepared.sections
    .map(
      (section, index) =>
        `        <li><a href="text.xhtml#section-${index + 1}">${escapeHtml(
          section.heading || `Section ${index + 1}`
        )}</a></li>`
    )
    .join("\n") || `        <li><a href="text.xhtml">Document</a></li>`;

  const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <title>Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>`;

  const ncx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(identifier)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(prepared.title)}</text></docTitle>
  <navMap>
${prepared.sections
  .map(
    (section, index) =>
      `    <navPoint id="navPoint-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>${escapeXml(section.heading || `Section ${index + 1}`)}</text></navLabel>
      <content src="text.xhtml#section-${index + 1}"/>
    </navPoint>`
  )
  .join("\n") || `    <navPoint id="navPoint-1" playOrder="1"><navLabel><text>Document</text></navLabel><content src="text.xhtml"/></navPoint>`}
  </navMap>
</ncx>`;

  const css = `body { font-family: Georgia, "Times New Roman", serif; line-height: 1.6; color: #1f2937; margin: 2em; }
h1, h2, h3 { color: ${branded ? "#6d28d9" : "#111827"}; line-height: 1.25; }
h1 { font-size: 1.9em; margin: 0 0 0.4em; }
h2 { font-size: 1.35em; margin: 1.6em 0 0.5em; }
p { margin: 0 0 0.9em; }
ul { margin: 0 0 1em 1.2em; }
li { margin: 0 0 0.35em; }
table { width: 100%; border-collapse: collapse; margin: 0.6em 0 1.2em; font-size: 0.92em; }
th, td { border: 1px solid #d1d5db; padding: 0.45em 0.55em; text-align: left; vertical-align: top; }
th { background: #f3f4f6; }
.meta { color: #6b7280; font-size: 0.9em; }
.brand { margin-top: 2.5em; color: #9ca3af; font-size: 0.8em; text-align: center; }`;

  const sectionHtml = prepared.sections
    .map((section, index) => {
      const bullets = section.bullets.length
        ? `\n      <ul>${section.bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join("")}</ul>`
        : "";
      const table = section.table
        ? `\n      <table>
        <thead><tr>${section.table.headers
          .map((header) => `<th>${escapeHtml(header)}</th>`)
          .join("")}</tr></thead>
        <tbody>${section.table.rows
          .map(
            (row) =>
              `<tr>${section.table.headers
                .map((_, cellIndex) => `<td>${escapeHtml(row[cellIndex] ?? "")}</td>`)
                .join("")}</tr>`
          )
          .join("")}</tbody>
      </table>`
        : "";
      const body = section.body
        ? section.body
            .split(/\n+/)
            .filter((paragraph) => paragraph.trim())
            .map((paragraph) => `\n      <p>${escapeHtml(paragraph)}</p>`)
            .join("")
        : "";
      return `    <section id="section-${index + 1}">
      <h2>${escapeHtml(section.heading || `Section ${index + 1}`)}</h2>${body}${bullets}${table}
    </section>`;
    })
    .join("\n");

  const text = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
<head>
  <title>${escapeHtml(prepared.title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <h1>${escapeHtml(prepared.title)}</h1>
  <p class="meta">${escapeHtml(prepared.docType.toUpperCase())}  ·  Generated ${new Date().toLocaleDateString()}</p>
  ${prepared.summary ? `<p>${escapeHtml(prepared.summary)}</p>` : ""}
${sectionHtml}
  ${branded ? '<p class="brand">Generated with CodeFlow</p>' : ""}
</body>
</html>`;

  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

  // The mimetype entry must be first and uncompressed for EPUB readers.
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", container);
  zip.file("OEBPS/content.opf", opf);
  zip.file("OEBPS/nav.xhtml", nav);
  zip.file("OEBPS/toc.ncx", ncx);
  zip.file("OEBPS/styles.css", css);
  zip.file("OEBPS/text.xhtml", text);

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

// ─── HTML / MARKDOWN / DATA ─────────────────────────────────────────────────

function buildHtml(prepared, { branded }) {
  const sections = prepared.sections
    .map((section) => {
      const body = section.body
        ? section.body
            .split(/\n+/)
            .filter((paragraph) => paragraph.trim())
            .map((paragraph) => `      <p>${escapeHtml(paragraph)}</p>`)
            .join("\n")
        : "";
      const bullets = section.bullets.length
        ? `      <ul>\n${section.bullets
            .map((bullet) => `        <li>${escapeHtml(bullet)}</li>`)
            .join("\n")}\n      </ul>`
        : "";
      const table = section.table
        ? `      <table>\n        <thead><tr>${section.table.headers
            .map((header) => `<th>${escapeHtml(header)}</th>`)
            .join("")}</tr></thead>\n        <tbody>\n${section.table.rows
            .map(
              (row) =>
                `          <tr>${section.table.headers
                  .map((_, index) => `<td>${escapeHtml(row[index] ?? "")}</td>`)
                  .join("")}</tr>`
            )
            .join("\n")}\n        </tbody>\n      </table>`
        : "";
      return `    <section>\n      <h2>${escapeHtml(section.heading)}</h2>\n${body}\n${bullets}\n${table}\n    </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(prepared.title)}</title>
  ${branded ? '<meta name="generator" content="CodeFlow">' : ""}
  <style>
    :root { color-scheme: light; }
    body { margin: 0; background: #f8fafc; color: #1f2937; font-family: Georgia, "Times New Roman", serif; line-height: 1.65; }
    main { max-width: 820px; margin: 0 auto; padding: 56px 24px 72px; background: #fff; }
    h1 { font-size: 2.1rem; margin: 0 0 0.35rem; color: #111827; }
    h2 { font-size: 1.35rem; margin: 2rem 0 0.6rem; color: ${branded ? "#6d28d9" : "#111827"}; }
    .meta { color: #6b7280; font-size: 0.9rem; margin: 0 0 1.6rem; letter-spacing: 0.04em; }
    .summary { font-style: italic; color: #4b5563; }
    ul { margin: 0 0 1rem 1.2rem; padding: 0; }
    li { margin: 0 0 0.35rem; }
    table { width: 100%; border-collapse: collapse; margin: 0.8rem 0 1.4rem; font-size: 0.95rem; }
    th, td { border: 1px solid #d1d5db; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; }
    footer { margin-top: 3rem; padding-top: 1rem; border-top: 1px solid #e5e7eb; color: #9ca3af; font-size: 0.8rem; text-align: center; }
    @media print { body { background: #fff; } main { padding: 0; } }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtml(prepared.title)}</h1>
    <p class="meta">${escapeHtml(prepared.docType.toUpperCase())}  ·  Generated ${new Date().toLocaleDateString()}</p>
    ${prepared.summary ? `<p class="summary">${escapeHtml(prepared.summary)}</p>` : ""}
${sections}
    ${branded ? "<footer>Generated by CodeFlow</footer>" : ""}
  </main>
</body>
</html>`;
}

function buildCsv(prepared) {
  const header = ["Document", "Doc Type", "Heading", "Body", "Bullets", "Table (JSON)"];
  const rows = prepared.sections.map((section) => [
    prepared.title,
    prepared.docType,
    section.heading,
    section.body,
    section.bullets.join("; "),
    section.table ? JSON.stringify(section.table) : "",
  ]);
  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n");
}

function documentJson(prepared) {
  return {
    title: prepared.title,
    docType: prepared.docType,
    summary: prepared.summary,
    sections: prepared.sections,
  };
}

function buildJson(prepared) {
  return `${JSON.stringify(documentJson(prepared), null, 2)}\n`;
}

function buildJsonl(prepared) {
  return `${prepared.sections
    .map((section) =>
      JSON.stringify({
        title: prepared.title,
        docType: prepared.docType,
        ...section,
      })
    )
    .join("\n")}\n`;
}

async function buildYaml(prepared) {
  const module = await import("js-yaml");
  const yaml = module.default || module;
  return yaml.dump(documentJson(prepared), { noRefs: true, lineWidth: 120 });
}

function buildXml(prepared) {
  const sections = prepared.sections
    .map((section) => {
      const bullets = section.bullets.length
        ? `<bullets>${section.bullets
            .map((bullet) => `<bullet>${escapeXml(bullet)}</bullet>`)
            .join("")}</bullets>`
        : "";
      const table = section.table
        ? `<table><headers>${section.table.headers
            .map((header) => `<header>${escapeXml(header)}</header>`)
            .join("")}</headers><rows>${section.table.rows
            .map(
              (row) =>
                `<row>${row.map((cell) => `<cell>${escapeXml(cell)}</cell>`).join("")}</row>`
            )
            .join("")}</rows></table>`
        : "";
      return `<section><heading>${escapeXml(section.heading)}</heading><body>${escapeXml(
        section.body
      )}</body>${bullets}${table}</section>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<document><title>${escapeXml(
    prepared.title
  )}</title><docType>${escapeXml(prepared.docType)}</docType><summary>${escapeXml(
    prepared.summary
  )}</summary><sections>${sections}</sections></document>\n`;
}

function buildToml(prepared) {
  const lines = [
    `title = ${tomlString(prepared.title)}`,
    `docType = ${tomlString(prepared.docType)}`,
    `summary = ${tomlString(prepared.summary)}`,
    "",
  ];

  for (const section of prepared.sections) {
    lines.push("[[sections]]");
    lines.push(`heading = ${tomlString(section.heading)}`);
    lines.push(`body = ${tomlString(section.body)}`);
    lines.push(`bullets = [${section.bullets.map(tomlString).join(", ")}]`);
    if (section.table) {
      lines.push("[sections.table]");
      lines.push(`headers = [${section.table.headers.map(tomlString).join(", ")}]`);
      lines.push(
        `rows = [${section.table.rows
          .map((row) => `[${row.map(tomlString).join(", ")}]`)
          .join(", ")}]`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

// ─── BYTES / FILES / DOWNLOADS ──────────────────────────────────────────────

function textBytes(text) {
  return new TextEncoder().encode(text);
}

async function buildBytesForFormat(doc, prepared, format, { plan }) {
  const branded = !isPaidPlan(plan);

  switch (format) {
    case "pdf": {
      const { bytes } = await buildDocumentPdfBytes(doc, { plan });
      return bytes;
    }
    case "docx":
      return buildDocx(prepared, { branded });
    case "xlsx":
      return buildXlsx(prepared, { branded });
    case "pptx":
      return buildPptx(prepared, { branded });
    case "epub":
      return buildEpub(prepared, { branded });
    case "html":
      return textBytes(buildHtml(prepared, { branded }));
    case "md":
      return textBytes(buildMarkdown(doc, prepared));
    case "csv":
      return textBytes(buildCsv(prepared));
    case "json":
      return textBytes(buildJson(prepared));
    case "jsonl":
      return textBytes(buildJsonl(prepared));
    case "yaml":
      return textBytes(await buildYaml(prepared));
    case "xml":
      return textBytes(buildXml(prepared));
    case "toml":
      return textBytes(buildToml(prepared));
    default:
      throw new Error(`Unsupported export format: ${format}`);
  }
}

async function buildAllFormatsZip(doc, prepared, { plan }) {
  const module = await import("jszip");
  const JSZip = module.default || module;
  const zip = new JSZip();
  const base = slugify(prepared.title);

  for (const format of ALL_PACK_FORMATS) {
    const bytes = await buildBytesForFormat(doc, prepared, format, { plan });
    zip.file(`${base}.${EXTENSION[format]}`, bytes);
  }

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/**
 * Build the raw bytes for a document export.
 * @returns {Promise<Uint8Array>}
 */
export async function buildDocumentBytes(doc, format, { plan = "free" } = {}) {
  const prepared = prepareDocument(doc);
  if (format === "zip") return buildAllFormatsZip(doc, prepared, { plan });
  return buildBytesForFormat(doc, prepared, format, { plan });
}

/**
 * Build a browser-ready file descriptor.
 * @returns {Promise<{ bytes: Uint8Array, filename: string, mime: string, blob: Blob }>}
 */
export async function buildDocumentFile(doc, format, { plan = "free" } = {}) {
  const bytes = await buildDocumentBytes(doc, format, { plan });
  const prepared = prepareDocument(doc);
  const extension = EXTENSION[format] || format;
  const mime = MIME[format] || "application/octet-stream";
  const filename = `${slugify(prepared.title)}.${extension}`;
  const blob = new Blob([bytes], { type: mime });
  return { bytes, filename, mime, blob };
}

function downloadBlob(blob, filename) {
  if (typeof document === "undefined") {
    throw new Error("Download is only available in the browser.");
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Trigger a browser download for one document.
 */
export async function exportDocument(doc, format, { plan = "free" } = {}) {
  const { blob, filename } = await buildDocumentFile(doc, format, { plan });
  downloadBlob(blob, filename);
}

function extensionFromUrl(url) {
  try {
    const path = new URL(url, "https://example.invalid").pathname;
    const match = path.match(/\.([a-z0-9]{2,5})$/i);
    return match ? match[1].toLowerCase() : "jpg";
  } catch {
    return "jpg";
  }
}

function uniqueName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot === -1 ? name : name.slice(0, dot);
  const extension = dot === -1 ? "" : name.slice(dot);
  let index = 2;
  let candidate = `${base}-${index}${extension}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${base}-${index}${extension}`;
  }
  used.add(candidate);
  return candidate;
}

async function appendImageToZip(zip, image, used) {
  const name = uniqueName(
    `${slugify(image.prompt || image.title || "image")}.${extensionFromUrl(image.url)}`,
    used
  );
  try {
    const response = await fetch(image.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    zip.file(name, buffer);
  } catch (error) {
    zip.file(
      `${name}.url.txt`,
      `This image could not be downloaded directly (${error.message}).\nURL: ${image.url}\n`
    );
  }
}

/**
 * Bundle selected Dashboard documents and images into one ZIP.
 * Documents include a PDF plus an editable Markdown copy. Images include the
 * original file, or a small .url.txt note when CORS blocks the fetch.
 */
export async function buildItemsZip(items, { plan = "free" } = {}) {
  const module = await import("jszip");
  const JSZip = module.default || module;
  const zip = new JSZip();
  const used = new Set();

  for (const entry of items || []) {
    if (entry?.kind === "image") {
      await appendImageToZip(zip, entry.image || entry, used);
      continue;
    }

    const doc = entry?.doc || entry;
    const prepared = prepareDocument(doc);
    const base = uniqueName(slugify(prepared.title), used);

    const pdf = await buildBytesForFormat(doc, prepared, "pdf", { plan });
    zip.file(`${base}.pdf`, pdf);
    zip.file(`${base}.md`, textBytes(buildMarkdown(doc, prepared)));
  }

  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/**
 * Download selected Dashboard items as one ZIP archive.
 */
export async function exportItemsZip(items, { plan = "free" } = {}) {
  const bytes = await buildItemsZip(items, { plan });
  downloadBlob(new Blob([bytes], { type: MIME.zip }), `codeflow-export-${Date.now()}.zip`);
}

export { MIME, slugify };
