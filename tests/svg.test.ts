import { diffTree } from "../src/core/diff";
import { renderDiffSvg } from "../src/core/svg";
import type { BtNode } from "../vendor/BehaviorTreeG/shared/types";

function leaf(behaviorType: string, vars: Record<string, string | string[]> = {}): BtNode {
  return { kind: "leaf", behaviorType, vars };
}

function render(oldRoot: BtNode, newRoot: BtNode): string {
  return renderDiffSvg(diffTree(oldRoot, newRoot));
}

describe("renderDiffSvg — structure", () => {
  it("emits one well-formed <svg> containing a single tree plus a legend", () => {
    const svg = render(leaf("a"), leaf("a"));
    expect(svg.match(/<svg /g)).toHaveLength(1);
    expect(svg.trim().endsWith("</svg>")).toBe(true);
    expect(svg).toContain("added");
    expect(svg).toContain("removed");
    expect(svg).toContain("changed");
  });

  it("balances every opened <g> with a closing tag", () => {
    const svg = render(
      { kind: "selector", children: [leaf("a"), leaf("b")] },
      { kind: "selector", children: [leaf("a"), leaf("c")] },
    );
    const opens = svg.match(/<g /g)?.length ?? 0;
    const closes = svg.match(/<\/g>/g)?.length ?? 0;
    expect(opens).toBe(closes);
  });
});

describe("renderDiffSvg — status colors", () => {
  it("gives an added node a green border and + badge", () => {
    const svg = render(
      { kind: "sequence", children: [leaf("a")] },
      { kind: "sequence", children: [leaf("a"), leaf("b")] },
    );
    expect(svg).toMatch(/stroke="#4CAF50" stroke-width="2"/);
    expect(svg).toContain(">+<");
  });

  it("gives a removed node a red dashed border, faded opacity, and − badge", () => {
    const svg = render(
      { kind: "sequence", children: [leaf("a"), leaf("b")] },
      { kind: "sequence", children: [leaf("a")] },
    );
    expect(svg).toMatch(/stroke="#f44336" stroke-width="2" stroke-dasharray="4 3"/);
    expect(svg).toMatch(/opacity="0\.55"/);
    expect(svg).toContain(">−<");
  });

  it("gives a changed node an amber border and ~ badge", () => {
    const svg = render(leaf("a", { range: "1" }), leaf("a", { range: "2" }));
    expect(svg).toMatch(/stroke="#FFC107" stroke-width="2"/);
    expect(svg).toContain(">~<");
  });

  it("leaves an unchanged node with its plain kind border and no badge (legend badges aside)", () => {
    const svg = render(leaf("a"), leaf("a"));
    // The legend always shows all three glyphs once; an unchanged node must not add any more.
    expect(svg.match(/>~</g)?.length).toBe(1);
    expect(svg.match(/>\+</g)?.length).toBe(1);
    expect(svg.match(/>−</g)?.length).toBe(1);
  });
});

describe("renderDiffSvg — changed-field values", () => {
  it("stacks the old value (struck-through) above the new value for a changed var", () => {
    const svg = render(leaf("a", { range: "1" }), leaf("a", { range: "2" }));
    expect(svg).toContain('text-decoration="line-through"');
    expect(svg).toMatch(/>1</);
    expect(svg).toMatch(/>2</);
  });

  it("shows an added var as a green '+' row and a removed var as a struck-through row", () => {
    const svg = render(leaf("a", { onlyOld: "x" }), leaf("a", { onlyNew: "y" }));
    expect(svg).toContain("+ y");
    expect(svg).toMatch(/fill="#f44336" text-decoration="line-through">x</);
  });

  it("shows the old title struck-through when the behavior type itself changed", () => {
    const svg = render(leaf("/datum/bt_node/ai_behavior/old_one"), leaf("/datum/bt_node/ai_behavior/new_one"));
    expect(svg).toContain("old_one");
    expect(svg).toContain("new_one");
    expect(svg).toContain('text-decoration="line-through"');
  });
});

describe("renderDiffSvg — escaping", () => {
  it("escapes attacker-controlled type names instead of breaking the XML", () => {
    const evil = '/datum/bt_node/ai_behavior/<script>alert(1)</script>&"';
    const svg = render(leaf(evil), leaf(evil));
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&quot;");
  });
});

describe("renderDiffSvg — whole file added/deleted", () => {
  it("renders the full tree, every node green, for a brand-new file", () => {
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("b")] };
    const svg = renderDiffSvg(diffTree(null, newRoot));

    expect(svg.match(/<svg /g)).toHaveLength(1);
    expect(svg.match(/stroke="#4CAF50" stroke-width="2"/g)?.length).toBe(3); // sequence + both leaves, all added
    expect(svg.match(/>\+</g)?.length).toBe(4); // 3 node badges + 1 in the legend
    expect(svg.match(/>−</g)?.length).toBe(1); // legend only, no removed nodes
  });

  it("renders the full tree, every node red-dashed, for a deleted file", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a")] };
    const svg = renderDiffSvg(diffTree(oldRoot, null));

    expect(svg.match(/stroke="#f44336" stroke-width="2" stroke-dasharray="4 3"/g)?.length).toBe(2); // sequence + leaf
    expect(svg.match(/>−</g)?.length).toBe(3); // 2 node badges + 1 in the legend
    expect(svg.match(/>\+</g)?.length).toBe(1); // legend only, no added nodes
  });
});

describe("renderDiffSvg — per-kind content", () => {
  it("renders a subtree node's path, override id, and binding count", () => {
    const node: BtNode = {
      kind: "subtree",
      behaviorType: "/datum/bt_node/subtree/combat",
      overrideId: "abc123",
      bindings: { target: "$b1" },
    };
    const svg = render(node, node);
    expect(svg).toContain("Subtree Ref");
    expect(svg).toContain("combat");
    expect(svg).toContain("abc123");
    expect(svg).toContain(">1<"); // one binding override
  });

  it("renders parallel policy fields as their human-readable labels", () => {
    const node: BtNode = {
      kind: "parallel",
      failurePolicy: "BT_PARALLEL_FAILURE_ANY",
      successPolicy: "BT_PARALLEL_SUCCESS_CHILD_ONE",
      repeatSecondary: true,
      finishOnPrimary: false,
      children: [],
    };
    const svg = render(node, node);
    // Row values truncate at 22 chars, so check the label prefix rather than the full string.
    expect(svg).toContain("Fail when any child f");
    expect(svg).toContain("yes"); // repeatSecondary
    expect(svg).toContain("no"); // finishOnPrimary
  });

  it("skips an empty optional text field instead of rendering a blank row", () => {
    const node: BtNode = {
      kind: "subplan",
      successPolicy: "BT_SUBPLAN_SUCCEED_ON_SUCCESS",
      failurePolicy: "BT_SUBPLAN_FAIL_ON_FAILURE",
      children: [],
    };
    const svg = render(node, node);
    expect(svg).not.toContain("Loop Delay");
  });
});
