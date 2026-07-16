import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";

const HASH_RE = /^[0-9a-f]{40}$/;

/** Content-addressed SVG store on disk, keyed by the hashed vers of the content itself. */
export class SvgStore {
  constructor(private readonly dir: string) {
    fs.mkdirSync(dir, { recursive: true });
  }

  put(svg: string): string {
    const hash = crypto.createHash("sha1").update(svg).digest("hex");
    const file = path.join(this.dir, `${hash}.svg`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, svg);
    return hash;
  }

  get(hash: string): string | null {
    if (!HASH_RE.test(hash)) return null;
    try {
      return fs.readFileSync(path.join(this.dir, `${hash}.svg`), "utf8");
    } catch {
      return null;
    }
  }

  /** Delete entries older than maxAgeMs. Returns the number removed. */
  sweep(maxAgeMs: number): number {
    const now = Date.now();
    let removed = 0;
    for (const name of fs.readdirSync(this.dir)) {
      const file = path.join(this.dir, name);
      if (now - fs.statSync(file).mtimeMs > maxAgeMs) {
        fs.unlinkSync(file);
        removed++;
      }
    }
    return removed;
  }
}
