import { parseArgs } from "../src/cli/args";

describe("parseArgs", () => {
  it("parses two positionals with no -o flag", () => {
    expect(parseArgs(["old.bt.json", "new.bt.json"])).toEqual({
      oldPath: "old.bt.json",
      newPath: "new.bt.json",
      outPath: undefined,
    });
  });

  it("parses -o trailing after the positionals", () => {
    expect(parseArgs(["old.bt.json", "new.bt.json", "-o", "out.svg"])).toEqual({
      oldPath: "old.bt.json",
      newPath: "new.bt.json",
      outPath: "out.svg",
    });
  });

  it("parses -o leading before the positionals", () => {
    expect(parseArgs(["-o", "out.svg", "old.bt.json", "new.bt.json"])).toEqual({
      oldPath: "old.bt.json",
      newPath: "new.bt.json",
      outPath: "out.svg",
    });
  });

  it("parses -o interleaved between the positionals", () => {
    expect(parseArgs(["old.bt.json", "-o", "out.svg", "new.bt.json"])).toEqual({
      oldPath: "old.bt.json",
      newPath: "new.bt.json",
      outPath: "out.svg",
    });
  });

  it("accepts the none sentinel for either side", () => {
    expect(parseArgs(["none", "new.bt.json"])).toEqual({
      oldPath: "none",
      newPath: "new.bt.json",
      outPath: undefined,
    });
  });

  it("returns null when a positional is missing", () => {
    expect(parseArgs(["old.bt.json"])).toBeNull();
    expect(parseArgs([])).toBeNull();
  });

  it("returns null when only -o and its value are given", () => {
    expect(parseArgs(["-o", "out.svg"])).toBeNull();
  });
});
