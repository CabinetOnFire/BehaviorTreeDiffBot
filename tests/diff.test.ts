import { diffTree, type DiffNode } from "../src/core/diff";
import type { BtNode } from "../vendor/BehaviorTreeG/shared/types";

function leaf(behaviorType: string, vars: Record<string, string | string[]> = {}): BtNode {
  return { kind: "leaf", behaviorType, vars };
}

function statuses(nodes: DiffNode[]): string[] {
  return nodes.map((n) => n.status);
}

describe("diffTree — insert / delete", () => {
  it("reports a newly added trailing child, leaving the existing one unchanged", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("b")] };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("unchanged");
    expect(statuses(diff.children)).toEqual(["unchanged", "added"]);
    expect(diff.children[1].node).toEqual(leaf("b"));
  });

  it("reports a removed child, leaving the remaining one unchanged", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("b")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a")] };

    const diff = diffTree(oldRoot, newRoot);
    expect(statuses(diff.children)).toEqual(["removed", "unchanged"]);
    expect(diff.children[0].node).toEqual(leaf("b"));
  });
});

describe("diffTree — reorder", () => {
  it("marks both children unchanged when two identical siblings swap places", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("b")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("b"), leaf("a")] };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.children).toHaveLength(2);
    expect(statuses(diff.children)).toEqual(["unchanged", "unchanged"]);
    // Output follows new-list order.
    expect(diff.children[0].node).toEqual(leaf("b"));
    expect(diff.children[1].node).toEqual(leaf("a"));
  });

  it("does not confuse a reorder-plus-insert with a bulk remove+add", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("b")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("b"), leaf("c"), leaf("a")] };

    const diff = diffTree(oldRoot, newRoot);
    // a and b are still present (just moved) — only c is genuinely new.
    const byNode = diff.children.map((c) => ({
      status: c.status,
      behaviorType: (c.node as Extract<BtNode, { kind: "leaf" }>).behaviorType,
    }));
    expect(byNode).toEqual(
      expect.arrayContaining([
        { status: "unchanged", behaviorType: "b" },
        { status: "unchanged", behaviorType: "a" },
        { status: "added", behaviorType: "c" },
      ]),
    );
    expect(diff.children).toHaveLength(3);
  });
});

describe("diffTree — config-only change", () => {
  it("marks a leaf changed when only its vars differ, at the same position", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a", { range: "5" })] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a", { range: "10" })] };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.children).toHaveLength(1);
    expect(diff.children[0].status).toBe("changed");
    expect(diff.children[0].changedFields).toEqual(["vars"]);
    expect(diff.children[0].counterpart).toEqual(leaf("a", { range: "5" }));
  });

  it("marks a parallel node changed when only its policy fields differ", () => {
    const base = {
      kind: "parallel" as const,
      failurePolicy: "BT_PARALLEL_FAILURE_CHILD_ONE",
      successPolicy: "BT_PARALLEL_SUCCESS_CHILD_ONE",
      repeatSecondary: false,
      finishOnPrimary: true,
      children: [],
    };
    const oldRoot: BtNode = base;
    const newRoot: BtNode = { ...base, repeatSecondary: true };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("changed");
    expect(diff.changedFields).toEqual(["repeatSecondary"]);
  });

  it("does not report a change when vars are identical but declared in a different order", () => {
    const oldRoot: BtNode = leaf("a", { x: "1", y: "2" });
    const newRoot: BtNode = leaf("a", { y: "2", x: "1" });

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("unchanged");
  });
});

describe("diffTree — nested restructure", () => {
  it("recurses into an unrelated changed sibling without disturbing an identical one", () => {
    const oldRoot: BtNode = {
      kind: "selector",
      children: [
        { kind: "sequence", children: [leaf("a")] },
        { kind: "sequence", children: [leaf("x", { n: "1" })] },
      ],
    };
    const newRoot: BtNode = {
      kind: "selector",
      children: [
        { kind: "sequence", children: [leaf("a")] },
        { kind: "sequence", children: [leaf("x", { n: "2" })] },
      ],
    };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.children).toHaveLength(2);

    const [first, second] = diff.children;
    // First subtree is byte-identical -> fast-pathed as unchanged without inspection.
    expect(first.status).toBe("unchanged");
    expect(first.children[0].status).toBe("unchanged");

    // Second subtree: the sequence wrapper owns no fields, so it's "unchanged" itself,
    // but its child correctly shows the actual vars change one level down.
    expect(second.status).toBe("unchanged");
    expect(second.children[0].status).toBe("changed");
    expect(second.children[0].changedFields).toEqual(["vars"]);
  });

  it("propagates added/removed status through every node of a whole added/removed subtree", () => {
    const oldRoot: BtNode = { kind: "selector", children: [leaf("a")] };
    const newRoot: BtNode = {
      kind: "selector",
      children: [
        leaf("a"),
        { kind: "sequence", children: [leaf("b"), leaf("c")] },
      ],
    };

    const diff = diffTree(oldRoot, newRoot);
    const addedSubtree = diff.children[1];
    expect(addedSubtree.status).toBe("added");
    expect(addedSubtree.children.every((c) => c.status === "added")).toBe(true);
  });
});

describe("diffTree — decorator child swap", () => {
  it("keeps the decorator unchanged but reports its child as removed+added when the child kind differs", () => {
    const oldRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: { invert: "TRUE" },
      child: leaf("attack"),
    };
    const newRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: { invert: "TRUE" },
      child: leaf("flee"),
    };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("unchanged");
    expect(diff.children).toHaveLength(2);
    expect(statuses(diff.children)).toEqual(
      expect.arrayContaining(["removed", "added"]),
    );
  });

  it("marks the decorator itself changed when its own vars change alongside a child swap", () => {
    const oldRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: { invert: "FALSE" },
      child: leaf("attack"),
    };
    const newRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: { invert: "TRUE" },
      child: leaf("flee"),
    };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("changed");
    expect(diff.changedFields).toEqual(["vars"]);
  });

  it("removing a decorator's only child reports one removed child and no added", () => {
    const oldRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: {},
      child: leaf("attack"),
    };
    const newRoot: BtNode = {
      kind: "decorator",
      nodeType: "/datum/bt_node/decorator/inverter",
      vars: {},
    };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("unchanged");
    expect(diff.children).toHaveLength(1);
    expect(diff.children[0].status).toBe("removed");
  });
});

describe("diffTree — counterpart tracking (needed for old/new-side rendering)", () => {
  it("carries the matched old node as counterpart even when unchanged", () => {
    const a = leaf("a");
    const oldRoot: BtNode = { kind: "sequence", children: [a] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a")] };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.children[0].status).toBe("unchanged");
    expect(diff.children[0].counterpart).toBe(a);
  });

  it("leaves counterpart undefined for added and removed nodes", () => {
    const oldRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("gone")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a"), leaf("new")] };

    const diff = diffTree(oldRoot, newRoot);
    const removed = diff.children.find((c) => c.status === "removed")!;
    const added = diff.children.find((c) => c.status === "added")!;
    expect(removed.counterpart).toBeUndefined();
    expect(added.counterpart).toBeUndefined();
  });
});

describe("diffTree — whole file added/deleted (no file on one side)", () => {
  it("marks every node added, recursively, when there's no old side", () => {
    const newRoot: BtNode = {
      kind: "selector",
      children: [leaf("a"), { kind: "sequence", children: [leaf("b")] }],
    };

    const diff = diffTree(null, newRoot);
    expect(diff.status).toBe("added");
    expect(diff.counterpart).toBeUndefined();

    const flatten = (d: DiffNode): string[] => [d.status, ...d.children.flatMap(flatten)];
    expect(flatten(diff).every((s) => s === "added")).toBe(true);
  });

  it("marks every node removed, recursively, when there's no new side", () => {
    const oldRoot: BtNode = {
      kind: "selector",
      children: [leaf("a"), { kind: "sequence", children: [leaf("b")] }],
    };

    const diff = diffTree(oldRoot, null);
    expect(diff.status).toBe("removed");
    expect(diff.node).toEqual(oldRoot);

    const flatten = (d: DiffNode): string[] => [d.status, ...d.children.flatMap(flatten)];
    expect(flatten(diff).every((s) => s === "removed")).toBe(true);
  });

  it("throws when neither side has a file", () => {
    expect(() => diffTree(null, null)).toThrow();
  });
});

describe("diffTree — kind change at a node", () => {
  it("reports a full kind swap as changed with 'kind' in changedFields", () => {
    const oldRoot: BtNode = { kind: "selector", children: [leaf("a")] };
    const newRoot: BtNode = { kind: "sequence", children: [leaf("a")] };

    const diff = diffTree(oldRoot, newRoot);
    expect(diff.status).toBe("changed");
    expect(diff.changedFields).toEqual(["kind"]);
    // Children still get diffed sensibly despite the kind swap.
    expect(diff.children[0].status).toBe("unchanged");
  });
});
