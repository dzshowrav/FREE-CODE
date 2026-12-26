/**
 * Zero-eval tolerant streaming parser for `freecode-ui` / `dil` / `openui` declarative blocks.
 * Parses JSX/XML-like tags with string, boolean, numeric, and JSON expression attributes,
 * and auto-closes unclosed tags cleanly so partial streaming responses never crash.
 */

export type DilPropValue = string | number | boolean | null | DilPropValue[] | { [k: string]: DilPropValue };

export interface DilElementNode {
  type: "element";
  tag: string;
  props: Record<string, DilPropValue>;
  children: DilNode[];
  path: string;
}

export interface DilTextNode {
  type: "text";
  value: string;
}

export type DilNode = DilElementNode | DilTextNode;

const SELF_CLOSING_TAGS = new Set([
  "Divider",
  "Input",
  "Textarea",
  "Slider",
  "Toggle",
  "Select",
  "Progress",
  "Badge",
  "BarChart",
  "LineChart",
  "Table",
  "FolderTree",
  "GeoCard",
  "MapView",
  "ArchFlow",
  "RadioCards",
  "CheckboxGroup",
]);

function safeParseJsonLike(raw: string): DilPropValue {
  const trimmed = raw.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  try {
    return JSON.parse(trimmed) as DilPropValue;
  } catch {
    // Normalize simple JS object literals (unquoted keys, single quotes, trailing commas)
    try {
      const normalized = trimmed
        .replace(/,\s*([}\]])/g, "$1")
        .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, inner: string) =>
          JSON.stringify(inner.replace(/\\'/g, "'")),
        )
        .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');
      return JSON.parse(normalized) as DilPropValue;
    } catch {
      return trimmed;
    }
  }
}

function skipWs(src: string, idx: number): number {
  while (idx < src.length && /\s/.test(src[idx])) idx++;
  return idx;
}

function readBraced(src: string, start: number): { content: string; end: number } {
  let depth = 0;
  let i = start;
  let inStr: string | null = null;
  while (i < src.length) {
    const ch = src[i];
    if (inStr) {
      if (ch === "\\" && i + 1 < src.length) {
        i += 2;
        continue;
      }
      if (ch === inStr) inStr = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = ch;
      i++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), end: i + 1 };
      }
    }
    i++;
  }
  return { content: src.slice(start + 1), end: src.length };
}

function parseAttributes(src: string, start: number): {
  props: Record<string, DilPropValue>;
  end: number;
  selfClosing: boolean;
} {
  const props: Record<string, DilPropValue> = {};
  let i = start;
  while (i < src.length) {
    i = skipWs(src, i);
    if (i >= src.length) return { props, end: i, selfClosing: false };
    if (src[i] === "/" && src[i + 1] === ">") {
      return { props, end: i + 2, selfClosing: true };
    }
    if (src[i] === ">") {
      return { props, end: i + 1, selfClosing: false };
    }
    // Read attr name
    const nameStart = i;
    while (i < src.length && /[a-zA-Z0-9_:-]/.test(src[i])) i++;
    const name = src.slice(nameStart, i);
    if (!name) {
      i++;
      continue;
    }
    i = skipWs(src, i);
    if (src[i] !== "=") {
      props[name] = true;
      continue;
    }
    i = skipWs(src, i + 1);
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let val = "";
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\" && i + 1 < src.length) {
          val += src[i + 1];
          i += 2;
        } else {
          val += src[i++];
        }
      }
      if (src[i] === quote) i++;
      props[name] = val;
    } else if (ch === "{") {
      const braced = readBraced(src, i);
      props[name] = safeParseJsonLike(braced.content);
      i = braced.end;
    } else {
      const valStart = i;
      while (i < src.length && !/[\s>/]/.test(src[i])) i++;
      props[name] = safeParseJsonLike(src.slice(valStart, i));
    }
  }
  return { props, end: i, selfClosing: false };
}

export function parseDil(source: string): DilNode[] {
  const root: DilElementNode = {
    type: "element",
    tag: "__root__",
    props: {},
    children: [],
    path: "0",
  };
  const stack: DilElementNode[] = [root];
  let i = 0;

  while (i < source.length) {
    const nextLt = source.indexOf("<", i);
    if (nextLt === -1) {
      const tail = source.slice(i);
      if (tail.trim()) stack[stack.length - 1].children.push({ type: "text", value: tail.trim() });
      break;
    }
    if (nextLt > i) {
      const txt = source.slice(i, nextLt);
      if (txt.trim()) stack[stack.length - 1].children.push({ type: "text", value: txt.trim() });
    }

    // Comment <!-- ... -->
    if (source.startsWith("<!--", nextLt)) {
      const endComment = source.indexOf("-->", nextLt + 4);
      i = endComment === -1 ? source.length : endComment + 3;
      continue;
    }

    // Closing tag </Tag>
    if (source[nextLt + 1] === "/") {
      const endGt = source.indexOf(">", nextLt + 2);
      const closeTag = (endGt === -1 ? source.slice(nextLt + 2) : source.slice(nextLt + 2, endGt)).trim();
      i = endGt === -1 ? source.length : endGt + 1;
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].tag.toLowerCase() === closeTag.toLowerCase()) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    // Opening tag <Tag ...>
    let j = nextLt + 1;
    while (j < source.length && /[a-zA-Z0-9_.-]/.test(source[j])) j++;
    const tag = source.slice(nextLt + 1, j);
    if (!tag || !/^[A-Za-z]/.test(tag)) {
      stack[stack.length - 1].children.push({ type: "text", value: "<" });
      i = nextLt + 1;
      continue;
    }
    const { props, end, selfClosing } = parseAttributes(source, j);
    const parent = stack[stack.length - 1];
    const node: DilElementNode = {
      type: "element",
      tag,
      props,
      children: [],
      path: `${parent.path}.${parent.children.length}`,
    };
    parent.children.push(node);
    i = end;
    if (!selfClosing && !SELF_CLOSING_TAGS.has(tag)) {
      stack.push(node);
    }
  }

  return root.children;
}
