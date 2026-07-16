import { diffBtJsonTexts, TreeTooLargeError } from "../src/core/pipeline";

function jsonOf(behaviorType: string): string {
  return JSON.stringify({ type: "leaf", behavior: behaviorType, vars: {} });
}

describe("diffBtJsonTexts", () => {
  it("renders a diff between two texts", () => {
    const svg = diffBtJsonTexts(jsonOf("a"), jsonOf("b"));
    expect(svg).toContain("<svg");
    expect(svg).toContain(">~<"); // changed behavior type, one changed node
  });

  it("treats a null old side as a brand-new file", () => {
    const svg = diffBtJsonTexts(null, jsonOf("a"));
    expect(svg).toContain(">+<");
    expect(svg.match(/>−</g)?.length).toBe(1); // legend only
  });

  it("treats a null new side as a deleted file", () => {
    const svg = diffBtJsonTexts(jsonOf("a"), null);
    expect(svg).toContain(">−<");
    expect(svg.match(/>\+</g)?.length).toBe(1); // legend only
  });

  it("throws TreeTooLargeError when a tree exceeds the node cap", () => {
    const big = JSON.stringify({
      type: "sequence",
      children: Array.from({ length: 10 }, (_, i) => JSON.parse(jsonOf(`leaf-${i}`))),
    });
    expect(() => diffBtJsonTexts(big, big, undefined, 5)).toThrow(TreeTooLargeError);
  });

  it("does not throw when the tree is within the node cap", () => {
    expect(() => diffBtJsonTexts(jsonOf("a"), jsonOf("b"), undefined, 5)).not.toThrow();
  });

  it("propagates a JSON parse error instead of silently swallowing it", () => {
    expect(() => diffBtJsonTexts("{ not valid json", jsonOf("a"))).toThrow();
  });
});
