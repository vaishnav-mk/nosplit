export const Status = { Passed: "passed", Failed: "failed", Error: "error", Skipped: "skipped" } as const;

export type Status = (typeof Status)[keyof typeof Status];

export interface TestResult {
  readonly id: string;
  readonly file: string;
  readonly status: Status;
  readonly seconds: number;
  readonly message: string;
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", "\""],
  ["apos", "'"],
]);

export function unescapeXml(value: string): string {
  return value.replace(/&(?:#x(?<hex>[0-9a-f]+)|#(?<dec>\d+)|(?<name>\w+));/giu, (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
    if (hex !== undefined) {
      return String.fromCodePoint(Number.parseInt(hex, 16));
    }

    if (dec !== undefined) {
      return String.fromCodePoint(Number(dec));
    }

    return ENTITIES.get(name ?? "") ?? whole;
  });
}

function attribute(attrs: string, name: string): string {
  const found = new RegExp(`\\b${name}="(?<value>[^"]*)"`, "u").exec(attrs);

  return unescapeXml(found?.groups?.["value"] ?? "");
}

// "irctest.server_tests.chmodes.ban.BanModeTestCase" + "testBan" -> "irctest/server_tests/chmodes/ban.py::BanModeTestCase::testBan"
export function nodeId(classname: string, name: string): string {
  const parts = classname.split(".");
  const cls = parts.pop() ?? "";

  return `${parts.join("/")}.py::${cls}::${name}`;
}

// pytest's own junit output: <testcase classname name time> with an optional failure, error or skipped child.
export function parseJunit(xml: string): TestResult[] {
  const results: TestResult[] = [];
  const pattern = /<testcase\b(?<attrs>[^>]*?)(?:\/>|>(?<body>[\s\S]*?)<\/testcase>)/gu;

  for (const match of xml.matchAll(pattern)) {
    const attrs = match.groups?.["attrs"] ?? "";
    const body = match.groups?.["body"] ?? "";
    const child = /<(?<tag>failure|error|skipped)\b(?<childAttrs>[^>]*)/u.exec(body);
    const tag = child?.groups?.["tag"];
    const status = tag === "failure" ? Status.Failed : tag === "error" ? Status.Error : tag === "skipped" ? Status.Skipped : Status.Passed;
    const id = nodeId(attribute(attrs, "classname"), attribute(attrs, "name"));
    results.push({
      id,
      file: id.split("::")[0] ?? "",
      status,
      seconds: Number(attribute(attrs, "time")) || 0,
      message: attribute(child?.groups?.["childAttrs"] ?? "", "message").split("\n")[0] ?? "",
    });
  }

  return results;
}
