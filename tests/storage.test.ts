import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { SvgStore } from "../src/app/storage";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "bt-diff-svg-"));
}

describe("SvgStore", () => {
  it("stores content addressed by its own hash and retrieves it back", () => {
    const store = new SvgStore(tempDir());
    const hash = store.put("<svg>a</svg>");
    expect(hash).toMatch(/^[0-9a-f]{40}$/);
    expect(store.get(hash)).toBe("<svg>a</svg>");
  });

  it("returns the same hash for identical content, written only once", () => {
    const dir = tempDir();
    const store = new SvgStore(dir);
    const a = store.put("<svg>same</svg>");
    const b = store.put("<svg>same</svg>");
    expect(a).toBe(b);
    expect(fs.readdirSync(dir)).toHaveLength(1);
  });

  it("returns null for an unknown hash", () => {
    const store = new SvgStore(tempDir());
    expect(store.get("0".repeat(40))).toBeNull();
  });

  it("rejects a malformed hash instead of touching the filesystem (path traversal guard)", () => {
    const store = new SvgStore(tempDir());
    expect(store.get("../../etc/passwd")).toBeNull();
    expect(store.get("not-a-hash")).toBeNull();
  });

  it("sweep removes entries older than maxAgeMs and reports how many", () => {
    const dir = tempDir();
    const store = new SvgStore(dir);
    const hash = store.put("<svg>old</svg>");
    const file = path.join(dir, `${hash}.svg`);
    const old = Date.now() - 1000 * 60 * 60;
    fs.utimesSync(file, old / 1000, old / 1000);

    expect(store.sweep(1000 * 60 * 30)).toBe(1);
    expect(store.get(hash)).toBeNull();
  });

  it("sweep leaves fresh entries alone", () => {
    const store = new SvgStore(tempDir());
    const hash = store.put("<svg>fresh</svg>");
    expect(store.sweep(1000 * 60 * 60)).toBe(0);
    expect(store.get(hash)).toBe("<svg>fresh</svg>");
  });
});
