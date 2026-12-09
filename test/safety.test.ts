import { describe, expect, it } from "vitest";
import { classify, normalizeTarget } from "../src/safety";

const own = new Set(["minmoji.com", "www.minmoji.com"]);
const ok = (input: string) => {
  const t = normalizeTarget(input, own);
  if ("error" in t) throw new Error(`expected ok for ${input}: ${t.error}`);
  return t.url.toString();
};
const err = (input: unknown) => {
  const t = normalizeTarget(input, own);
  if (!("error" in t)) throw new Error(`expected error for ${String(input)}`);
  return t.error;
};

describe("normalizeTarget", () => {
  it("accepts and normalizes ordinary links", () => {
    expect(ok("https://example.com/a?b=c#d")).toBe("https://example.com/a?b=c#d");
    expect(ok("  example.com/path ")).toBe("https://example.com/path");
    expect(ok("example.com:8080/x")).toBe("https://example.com:8080/x");
    expect(ok("http://sub.example.co.uk")).toBe("http://sub.example.co.uk/");
  });

  it("rejects non-web schemes", () => {
    expect(err("javascript:alert(1)")).toMatch(/http/);
    expect(err("mailto:a@b.com")).toMatch(/http/);
    expect(err("data:text/html,hi")).toMatch(/http/);
    expect(err("ftp://example.com/file")).toMatch(/http/);
  });

  it("rejects IP literals, including disguised ones", () => {
    expect(err("http://192.168.1.1/login")).toMatch(/IP/);
    expect(err("http://3232235777/")).toMatch(/IP/); // decimal form of 192.168.1.1
    expect(err("http://0x7f.1/")).toMatch(/IP/);
    expect(err("http://[::1]/")).toMatch(/IP/);
  });

  it("rejects other shorteners, ourselves, and credentials", () => {
    expect(err("https://bit.ly/abc")).toMatch(/short link/);
    expect(err("https://www.tinyurl.com/abc")).toMatch(/short link/);
    expect(err("https://minmoji.com/🦊🍕🚀")).toMatch(/already a minmoji/);
    expect(err("https://WWW.MINMOJI.COM./x")).toMatch(/already a minmoji/);
    expect(err("https://paypal.com@evil.example/")).toMatch(/password/);
  });

  it("rejects junk", () => {
    expect(err("")).toMatch(/Paste/);
    expect(err(42)).toMatch(/Paste/);
    expect(err("not a link")).toMatch(/look like/);
    expect(err("localhost:3000")).toMatch(/look like/);
    expect(err(`https://example.com/${"a".repeat(2100)}`)).toMatch(/at most/);
  });
});

describe("classify", () => {
  it("reads Cloudflare security DNS answers", () => {
    expect(classify({ Status: 0, Answer: [{ type: 1, data: "93.184.215.14" }] })).toBe("ok");
    expect(classify({ Status: 0, Answer: [{ type: 1, data: "0.0.0.0" }], Comment: ["EDE(16): Censored"] })).toBe("dangerous");
    expect(classify({ Status: 0, Comment: ["EDE(15): Blocked"] })).toBe("dangerous");
    expect(classify({ Status: 3 })).toBe("nonexistent");
    expect(classify({ Status: 2 })).toBe("unknown");
    expect(classify({ Status: 0 })).toBe("ok"); // e.g. IPv6-only: no A records, not blocked
  });
});
