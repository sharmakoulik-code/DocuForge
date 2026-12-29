import { describe, expect, it } from "vitest";
import { formatBytes, formatLocalDate, formatPercent, jsonBody, storageFolderError } from "./api";

describe("local UI formatting", () => {
  it("formats measured bytes without inventing precision", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1 KB");
    expect(formatBytes(8 * 1024 ** 3)).toBe("8.0 GB");
    expect(formatBytes(undefined)).toBe("—");
  });

  it("formats measured percentages", () => {
    expect(formatPercent(61.6)).toBe("62%");
    expect(formatPercent(null)).toBe("—");
  });

  it("keeps non-ASCII and CRLF data in JSON requests", () => {
    const value = "Café কলকাতা\r\nLine two";
    expect(JSON.parse(jsonBody({ topic: value })).topic).toBe(value);
  });

  it("rejects Windows-unsafe storage folder names before submission", () => {
    expect(storageFolderError("DocuForgeData")).toBeNull();
    expect(storageFolderError("CON")).toMatch(/reserved/i);
    expect(storageFolderError("bad:name")).toMatch(/slashes|colon/i);
    expect(storageFolderError("trailing.")).toMatch(/dot|space/i);
  });

  it("formats valid dates and fails closed for invalid values", () => {
    expect(formatLocalDate("not-a-date")).toBe("Date unavailable");
    expect(formatLocalDate(null)).toBe("Date unavailable");
    expect(formatLocalDate("2026-11-22T10:00:00Z")).not.toBe("Date unavailable");
  });
});
