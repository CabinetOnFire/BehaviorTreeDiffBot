import { subtreeHash, signature } from "../src/core/hash";
import type { BtNode } from "../vendor/BehaviorTreeG/shared/types";

const leafA: BtNode = { kind: "leaf", behaviorType: "/datum/bt_node/ai_behavior/a", vars: {} };
const leafA2: BtNode = { kind: "leaf", behaviorType: "/datum/bt_node/ai_behavior/a", vars: {} };
const leafB: BtNode = { kind: "leaf", behaviorType: "/datum/bt_node/ai_behavior/b", vars: {} };

describe("subtreeHash", () => {
  it("is identical for structurally identical trees", () => {
    expect(subtreeHash(leafA)).toBe(subtreeHash(leafA2));
  });

  it("differs when behaviorType differs", () => {
    expect(subtreeHash(leafA)).not.toBe(subtreeHash(leafB));
  });

  it("differs when vars differ", () => {
    const withVar: BtNode = { ...leafA, vars: { range: "5" } };
    expect(subtreeHash(leafA)).not.toBe(subtreeHash(withVar));
  });

  it("is order-independent for var keys (canonicalized)", () => {
    const a: BtNode = { kind: "leaf", behaviorType: "x", vars: { a: "1", b: "2" } };
    const b: BtNode = { kind: "leaf", behaviorType: "x", vars: { b: "2", a: "1" } };
    expect(subtreeHash(a)).toBe(subtreeHash(b));
  });

  it("differs when a nested child changes, bubbling up through parents", () => {
    const seqOld: BtNode = { kind: "sequence", children: [leafA] };
    const seqNew: BtNode = { kind: "sequence", children: [leafB] };
    expect(subtreeHash(seqOld)).not.toBe(subtreeHash(seqNew));
  });

  it("is order-sensitive for children (a reordered sequence hashes differently)", () => {
    const seqOld: BtNode = { kind: "sequence", children: [leafA, leafB] };
    const seqNew: BtNode = { kind: "sequence", children: [leafB, leafA] };
    expect(subtreeHash(seqOld)).not.toBe(subtreeHash(seqNew));
  });

  it("distinguishes parallel nodes by policy fields", () => {
    const a: BtNode = {
      kind: "parallel",
      failurePolicy: "BT_PARALLEL_FAILURE_CHILD_ONE",
      successPolicy: "BT_PARALLEL_SUCCESS_CHILD_ONE",
      repeatSecondary: false,
      finishOnPrimary: true,
      children: [],
    };
    const b: BtNode = { ...a, repeatSecondary: true };
    expect(subtreeHash(a)).not.toBe(subtreeHash(b));
  });
});

describe("signature", () => {
  it("keys leaf/subtree/decorator on kind + discriminator", () => {
    expect(signature(leafA)).toBe("leaf:/datum/bt_node/ai_behavior/a");
    expect(signature(leafB)).toBe("leaf:/datum/bt_node/ai_behavior/b");
  });

  it("keys containers on kind alone, ignoring vars/policy fields", () => {
    const a: BtNode = { kind: "sequence", children: [] };
    const b: BtNode = { kind: "sequence", children: [leafA] };
    expect(signature(a)).toBe(signature(b));
    expect(signature(a)).toBe("sequence");
  });

  it("is unaffected by vars, unlike the hash", () => {
    const withVar: BtNode = { ...leafA, vars: { range: "5" } };
    expect(signature(leafA)).toBe(signature(withVar));
    expect(subtreeHash(leafA)).not.toBe(subtreeHash(withVar));
  });
});
