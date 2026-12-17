import { readFile, writeFile } from "node:fs/promises";

const rules = [
  { prev: "*", next: "return", blankLine: "always" },
  { prev: "*", next: "multiline-control-block", blankLine: "always" },
  { prev: "multiline-control-block", next: "*", blankLine: "always" },
  { prev: ["const", "let"], next: "*", blankLine: "always" },
  { prev: ["const", "let"], next: ["const", "let"], blankLine: "any" },
];

const chunkSize = 2048;
const maxFileSize = 1024 * 1024;
const lineModeMultiline = 'r"(?s).*[\\r\\n\\x{2028}\\x{2029}].*"';
const controlBlock = [
  "JsIfStatement()",
  "JsForStatement()",
  "JsForInStatement()",
  "JsForOfStatement()",
  "JsWhileStatement()",
  "JsSwitchStatement()",
  "JsTryStatement()",
  "JsTryFinallyStatement()",
].join(", ");

const categoryPatterns = new Map([
  ["*", "_"],
  ["return", "JsReturnStatement()"],
  [
    "const",
    'or { JsVariableStatement() as $match where { $match <: r"(?s)^const\\b.*" }, JsExport(export_clause=JsVariableDeclarationClause()) as $match where { $match <: r"(?s)^export\\s+const\\b.*" } }',
  ],
  [
    "let",
    'or { JsVariableStatement() as $match where { $match <: r"(?s)^let\\b.*" }, JsExport(export_clause=JsVariableDeclarationClause()) as $match where { $match <: r"(?s)^export\\s+let\\b.*" } }',
  ],
  ["multiline-control-block", `and { or { ${controlBlock} }, $lineMatch where { $lineMatch <: ${lineModeMultiline} } }`],
]);

const nestedLists = [
  { kind: "JsBlockStatement", field: "statements" },
  { kind: "JsStaticInitializationBlockClassMember", field: "statements" },
  { kind: "JsCaseClause", field: "consequent" },
  { kind: "JsDefaultClause", field: "consequent" },
  { kind: "JsSwitchStatement", field: "cases" },
  { kind: "TsModuleBlock", field: "items" },
  { kind: "TsInterfaceDeclaration", field: "members" },
  { kind: "TsObjectType", field: "members" },
];

function compileSelector(category, variable) {
  return categoryPatterns.get(category).replaceAll("$match", `$${variable}Match`).replaceAll("$lineMatch", `$${variable}Line`);
}

function compilePolicy() {
  const branches = rules.toReversed().map(({ blankLine, prev, next }, ruleIndex) => {
    const tests = [
      [prev, "$previous"],
      [next, "$current"],
    ].flatMap(([categories, variable]) => {
      if (categories[0] === "*") {
        return [];
      }

      const names = Array.isArray(categories) ? categories : [categories];

      return [`${variable} <: or { ${names.map((name, index) => compileSelector(name, `${variable.slice(1)}${ruleIndex}_${index}`)).join(", ")} }`];
    });

    return `and { ${[...tests, `$policy = "${blankLine}"`].join(", ")} }`;
  });

  return `or { ${[...branches, '$policy = "any"'].join(",\n       ")} }`;
}

function compileCandidatePairs() {
  const definitions = [];
  const pairs = rules
    .filter((rule) => rule.blankLine !== "any")
    .map(({ prev, next }, index) => {
      const [left, right] = [
        [prev, "left"],
        [next, "right"],
      ].map(([categories, side]) => {
        if (categories[0] === "*") {
          return "`$_`";
        }

        const names = Array.isArray(categories) ? categories : [categories];
        const name = `${side}Candidate${index}`;
        const patterns = names.map((category, offset) => compileSelector(category, `candidate${offset}`));
        const pattern = patterns.length === 1 ? patterns[0] : `or { ${patterns.join(", ")} }`;

        definitions.push(`pattern ${name}() { ${pattern} }`);

        return `${name}()`;
      });

      return `[..., ${left}, ${right}, ...]`;
    });

  return { definitions: definitions.join("\n"), pattern: `or { ${pairs.join(", ")} }` };
}

function compilePrefixSkips() {
  const steps = [];

  for (let size = chunkSize / 2; size >= 1; size /= 2) {
    steps.push(`$bit = $size % ${size},
  if ($bit == $size) { true } else {
    $source <: r"(?s)^.{${size}}(.*)$"($tail${size}),
    $source = $tail${size},
    $size = $bit
  },`);
  }

  return steps.join("\n  ");
}

function compileTemplate(template) {
  const candidatePairs = compileCandidatePairs();
  const horizontal = String.raw`(?:[^\S\r\n\x{2028}\x{2029}]|\x{feff})`;
  const newline = String.raw`(?:\r?\n|\x{2028}|\x{2029})`;
  const space = `(?:${horizontal}|${newline})`;
  const lineComment = String.raw`//[^\r\n\x{2028}\x{2029}]*`;
  const blockEnd = String.raw`(?:[^*]|\*+[^*/])*\*+/`;
  const blockComment = String.raw`/\*` + blockEnd;
  const ordinaryBlock = String.raw`/\*(?:\*/|[^*]${blockEnd})`;
  const comment = `(?:${lineComment}|${blockComment})`;
  const trivia = `(?:${space}|${comment})`;
  const trailing = `(?:${horizontal}*(?:${lineComment}|${ordinaryBlock}))*`;
  const line = `${horizontal}*${newline}`;
  const blankTail = `(?:${line})+`;
  const replacements = new Map([
    ["POLICY", compilePolicy()],
    ["CHUNK_SIZE", chunkSize],
    ["CHUNKS", "x".repeat(Math.ceil(maxFileSize / chunkSize))],
    ["SKIP_PREFIX", compilePrefixSkips()],
    ["CANDIDATE_DEFINITIONS", candidatePairs.definitions],
    ["CANDIDATE_PAIR", candidatePairs.pattern],
    ["NESTED_KINDS", ["JsFunctionBody", ...nestedLists.map(({ kind }) => kind)].map((kind) => `${kind}()`).join(", ")],
    ["NESTED_LISTS", nestedLists.map(({ kind, field }) => `${kind}(${field}=$body)`).join(",\n      ")],
    ["FALLBACK_NEWLINE", "\\n"],
    ["TRIVIA", String.raw`(?:${trivia}|\r)`],
    ["NEWLINE", newline],
    ["BLOCK_START", String.raw`(?s)^\{${trivia}*(.*)\}$`],
    ["FILE_START", String.raw`(?s)^\x{feff}?(?:#![^\r\n]*${newline})?${trivia}*(.*)$`],
    ["LEADING_SEMICOLON", `(?s)^.*?((?:${line})+${horizontal}*);$`],
    ["BLANK", `^(?:${space}*${comment})*${line}${blankTail}${trivia}*$`],
    ["AFTER_TRAILING_LINE", `^${trailing}(${horizontal}*(${newline}))${trivia}*$`],
    ["AFTER_TRAILING_INLINE", `^${trailing}(${horizontal}*)${trivia}*$`],
  ]);

  return template.replace(/__([A-Z_]+)__/gu, (_, name) => replacements.get(name));
}

async function main() {
  const templateUrl = new URL("./blank-lines.grit.template", import.meta.url);
  const outputUrl = new URL("./blank-lines.grit", import.meta.url);
  const template = await readFile(templateUrl, "utf8");
  const output = compileTemplate(template);

  await writeFile(outputUrl, output);
}

await main();
