// src/utils/textStyle.js
// Defensive client-side copy of the server writing-style sanitizer. Exports
// must keep the same no-em-dash and no-comma-before-and/but rules even for
// documents saved before the server sanitizer existed. Fenced and inline code
// are copied verbatim.

const DASH = /[\u2014\u2013]/;

function sanitizeProseChunk(text) {
  if (!text) return text;

  let output = text.replace(/[ \t]*[\u2014\u2013][ \t]*/g, ", ");
  output = output.replace(/[ \t]+-[ \t]+/g, " ");
  output = output.replace(/[ \t]*,[ \t]*(and|but)\b/gi, " $1");
  output = output.replace(/^,\s*/gm, "");
  output = output.replace(/,\s*,/g, ",");
  output = output.replace(/[ \t]+,/g, ",");
  output = output.replace(/,\s*$/g, "");
  return output;
}

function sanitizeInlineCode(prose) {
  const parts = [];
  let cursor = 0;
  let textStart = 0;

  while (cursor < prose.length) {
    if (prose[cursor] !== "`") {
      cursor += 1;
      continue;
    }
    if (cursor > textStart) {
      parts.push({ code: false, value: prose.slice(textStart, cursor) });
    }
    let run = 0;
    while (prose[cursor + run] === "`") run += 1;
    const delimiter = "`".repeat(run);
    const close = prose.indexOf(delimiter, cursor + run);
    if (close === -1) {
      parts.push({ code: true, value: prose.slice(cursor) });
      return parts;
    }
    parts.push({ code: true, value: prose.slice(cursor, close + run) });
    cursor = close + run;
    textStart = cursor;
  }

  if (textStart < prose.length) {
    parts.push({ code: false, value: prose.slice(textStart) });
  }
  return parts;
}

export function sanitizeProse(value) {
  if (typeof value !== "string" || value.length === 0) return value ?? "";
  if (!DASH.test(value) && !/[ \t]+-[ \t]+/.test(value) && !/[ \t]*,[ \t]*(and|but)\b/i.test(value)) {
    return value;
  }

  const segments = [];
  let cursor = 0;
  let proseStart = 0;

  while (cursor < value.length) {
    if (value.startsWith("```", cursor)) {
      if (cursor > proseStart) {
        segments.push({ code: false, value: value.slice(proseStart, cursor) });
      }
      const close = value.indexOf("```", cursor + 3);
      if (close === -1) {
        segments.push({ code: true, value: value.slice(cursor) });
        return segments
          .map((segment) =>
            segment.code
              ? segment.value
              : sanitizeInlineCode(segment.value)
                  .map((part) => (part.code ? part.value : sanitizeProseChunk(part.value)))
                  .join("")
          )
          .join("");
      }
      segments.push({ code: true, value: value.slice(cursor, close + 3) });
      cursor = close + 3;
      proseStart = cursor;
    } else {
      cursor += 1;
    }
  }

  if (proseStart < value.length) {
    segments.push({ code: false, value: value.slice(proseStart) });
  }

  return segments
    .map((segment) =>
      segment.code
        ? segment.value
        : sanitizeInlineCode(segment.value)
            .map((part) => (part.code ? part.value : sanitizeProseChunk(part.value)))
            .join("")
    )
    .join("");
}
