import type { Node, Edge } from "@xyflow/react";
import type { BtNode } from "../../vendor/BehaviorTreeG/shared/types";
import { COMPOSITE_SCHEMAS } from "../../vendor/BehaviorTreeG/shared/compositeSchema";
import { BT_LABELS } from "../../vendor/BehaviorTreeG/shared/btConstants";
import { buildLayout, nodeSize } from "../../vendor/BehaviorTreeG/media/editor/layout/dagreLayout";
import { rowsFor } from "../../vendor/BehaviorTreeG/media/editor/utils/nodeRows";
import { shortTypePath } from "../../vendor/BehaviorTreeG/media/editor/utils/typeDisplay";
import type { TypeVarsMap } from "../../vendor/BehaviorTreeG/media/editor/contexts/TypeVarsContext";
import type { DiffNode, DiffStatus } from "./diff";

// Kind fill/border colors, lifted from the editor's node components so keep parity pls.
const KIND_STYLE: Record<string, { bg: string; border: string }> = {
  selector: { bg: "#1e3a1e", border: "#4CAF50" },
  sequence: { bg: "#1a2a3a", border: "#2196F3" },
  parallel: { bg: "#2a1a3a", border: "#9C27B0" },
  subplan: { bg: "#2a1e00", border: "#FFB300" },
  leaf: { bg: "#2a1e00", border: "#FF9800" },
  decorator: { bg: "#1a1a1a", border: "#607D8B" },
  subtree: { bg: "#00292d", border: "#26C6DA" },
};

const KIND_ICON: Record<string, string> = {
  selector: "?",
  sequence: "→",
  parallel: "⇉",
  subplan: "↺",
  subtree: "↵",
};

// Diff-status overlay: border override + corner badge
const STATUS_STYLE: Record<DiffStatus, { border?: string; badge?: string; dash?: boolean; opacity?: number }> = {
  unchanged: {},
  added: { border: "#4CAF50", badge: "+" },
  removed: { border: "#f44336", badge: "−", dash: true, opacity: 0.55 },
  changed: { border: "#FFC107", badge: "~" },
};

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

interface NodeContent {
  title: string;
  rows: Array<{ key: string; value: string; isDefault?: boolean }>;
}

function nodeContent(
  node: BtNode,
  typeVars: TypeVarsMap | null | undefined,
  resolveBinding: (v: string) => string,
): NodeContent {
  switch (node.kind) {
    case "selector":
      return { title: "Selector", rows: [] };
    case "sequence":
      return { title: "Sequence", rows: [] };

    case "parallel":
    case "subplan": {
      const schema = COMPOSITE_SCHEMAS[node.kind] ?? [];
      const src = node as unknown as Record<string, unknown>;
      const rows: Array<{ key: string; value: string }> = [];
      for (const prop of schema) {
        const raw = src[prop.key];
        if (prop.type === "text" && (raw == null || raw === "")) continue;
        let display: string;
        if (prop.type === "enum") display = raw != null ? (BT_LABELS[raw as string] ?? String(raw)) : "—";
        else if (prop.type === "boolean") display = raw != null ? (raw ? "yes" : "no") : "—";
        else display = String(raw);
        rows.push({ key: prop.label, value: display });
      }
      return { title: node.kind === "parallel" ? "Parallel" : "Subplan", rows };
    }

    case "leaf": {
      const varDecls = typeVars?.[node.behaviorType]?.vars ?? [];
      return { title: shortTypePath(resolveBinding(node.behaviorType)), rows: rowsFor(node.vars, varDecls, resolveBinding) };
    }
    case "decorator": {
      const varDecls = typeVars?.[node.nodeType]?.vars ?? [];
      return { title: shortTypePath(resolveBinding(node.nodeType)), rows: rowsFor(node.vars, varDecls, resolveBinding) };
    }

    case "subtree": {
      const rows: Array<{ key: string; value: string }> = [
        { key: "path", value: shortTypePath(resolveBinding(node.behaviorType)) },
      ];
      if (node.overrideId) rows.push({ key: "id", value: node.overrideId });
      const bindingCount = node.bindings ? Object.keys(node.bindings).length : 0;
      if (bindingCount > 0) rows.push({ key: "overrides", value: String(bindingCount) });
      return { title: "Subtree Ref", rows };
    }
  }
}

function renderNode(
  n: Node,
  typeVars: TypeVarsMap | null | undefined,
  resolveBinding: (v: string) => string,
  statusMap: Map<BtNode, DiffStatus>,
): string {
  const btNode = n.data._btNode as BtNode;
  const status = statusMap.get(btNode) ?? "unchanged";
  const { width, height } = nodeSize(btNode, typeVars);
  const style = KIND_STYLE[btNode.kind];
  const { title, rows } = nodeContent(btNode, typeVars, resolveBinding);
  const icon = KIND_ICON[btNode.kind];
  const s = STATUS_STYLE[status];

  let g = `<g transform="translate(${n.position.x},${n.position.y})" opacity="${s.opacity ?? 1}">`;
  g += `<rect width="${width}" height="${height}" rx="4" fill="${style.bg}" stroke="${s.border ?? style.border}" stroke-width="${s.border ? 2 : 1}"${s.dash ? ' stroke-dasharray="4 3"' : ""}/>`;
  g += `<rect width="4" height="${height}" fill="${style.border}"/>`;

  let ty = 20;
  if (icon) {
    g += `<text x="10" y="${ty}" font-size="14" font-weight="700" fill="${style.border}">${icon}</text>`;
    g += `<text x="26" y="${ty}" font-size="12" font-weight="700" fill="#ccc">${escapeXml(truncate(title, 22))}</text>`;
  } else {
    g += `<text x="10" y="${ty}" font-size="12" font-weight="700" fill="${style.border}">${escapeXml(truncate(title, 28))}</text>`;
  }
  ty += 18;

  for (const row of rows) {
    const valColor = row.isDefault ? "#666" : "#e0e0e0";
    g += `<text x="10" y="${ty}" font-size="10" fill="#aaa">${escapeXml(truncate(row.key, 14))}</text>`;
    g += `<text x="80" y="${ty}" font-size="10" fill="${valColor}"${row.isDefault ? ' font-style="italic"' : ""}>${escapeXml(truncate(row.value, 22))}</text>`;
    ty += 18;
  }

  if (typeof n.data.childIndex === "number") {
    g += `<text x="${width - 8}" y="12" font-size="9" font-weight="700" fill="rgba(200,200,200,0.5)" text-anchor="end">${n.data.childIndex + 1}</text>`;
  }
  if (s.badge) {
    g += `<circle cx="10" cy="10" r="8" fill="${s.border}"/>`;
    g += `<text x="10" y="13" font-size="10" font-weight="700" text-anchor="middle" fill="#111">${s.badge}</text>`;
  }
  g += "</g>";
  return g;
}

function renderEdges(nodes: Node[], edges: Edge[], typeVars: TypeVarsMap | null | undefined): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let out = "";
  for (const e of edges) {
    const source = byId.get(e.source);
    const target = byId.get(e.target);
    if (!source || !target) continue;

    const sSize = nodeSize(source.data._btNode as BtNode, typeVars);
    const tSize = nodeSize(target.data._btNode as BtNode, typeVars);
    const sx = source.position.x + sSize.width / 2;
    const sy = source.position.y + sSize.height;
    const tx = target.position.x + tSize.width / 2;
    const ty = target.position.y;
    const isDecorator = e.type === "straight";
    const stroke = isDecorator ? "#607D8B" : "#555";
    const w = isDecorator ? 3 : 1.5;

    if (isDecorator) {
      out += `<line x1="${sx}" y1="${sy}" x2="${tx}" y2="${ty}" stroke="${stroke}" stroke-width="${w}"/>`;
    } else {
      const midY = (sy + ty) / 2;
      out += `<path d="M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${ty}" fill="none" stroke="${stroke}" stroke-width="${w}"/>`;
      out += `<polygon points="${tx - 4},${ty - 6} ${tx + 4},${ty - 6} ${tx},${ty}" fill="${stroke}"/>`;
    }
  }
  return out;
}

function boundingBox(nodes: Node[], typeVars: TypeVarsMap | null | undefined): { width: number; height: number } {
  let maxX = 0;
  let maxY = 0;
  for (const n of nodes) {
    const { width, height } = nodeSize(n.data._btNode as BtNode, typeVars);
    maxX = Math.max(maxX, n.position.x + width);
    maxY = Math.max(maxY, n.position.y + height);
  }
  return { width: maxX, height: maxY };
}

function renderSide(
  root: BtNode,
  statusMap: Map<BtNode, DiffStatus>,
  typeVars: TypeVarsMap | null | undefined,
  resolveBinding: (v: string) => string,
  label: string,
): { svg: string; width: number; height: number } {
  const { nodes, edges } = buildLayout(root, false, typeVars);
  const { width, height } = boundingBox(nodes, typeVars);

  let body = `<text x="0" y="-10" font-size="13" font-weight="700" fill="#ccc">${escapeXml(label)}</text>`;
  body += renderEdges(nodes, edges, typeVars);
  for (const n of nodes) body += renderNode(n, typeVars, resolveBinding, statusMap);

  return { svg: body, width, height };
}

/** Walk a diff tree, recording each side's status by node identity. */
function buildStatusMaps(diff: DiffNode): {
  oldStatus: Map<BtNode, DiffStatus>;
  newStatus: Map<BtNode, DiffStatus>;
} {
  const oldStatus = new Map<BtNode, DiffStatus>();
  const newStatus = new Map<BtNode, DiffStatus>();

  function walk(d: DiffNode): void {
    if (d.status === "removed") {
      oldStatus.set(d.node, "removed");
    } else {
      newStatus.set(d.node, d.status);
      if (d.counterpart) oldStatus.set(d.counterpart, d.status);
    }
    for (const c of d.children) walk(c);
  }

  walk(diff);
  return { oldStatus, newStatus };
}

const EMPTY_SIDE_W = 220;
const EMPTY_SIDE_H = 52;

/** Placeholder panel for a side with no file (whole file added/deleted). */
function renderEmptySide(label: string, note: string): { svg: string; width: number; height: number } {
  let svg = `<text x="0" y="-10" font-size="13" font-weight="700" fill="#ccc">${escapeXml(label)}</text>`;
  svg += `<rect width="${EMPTY_SIDE_W}" height="${EMPTY_SIDE_H}" rx="4" fill="none" stroke="#444" stroke-width="1" stroke-dasharray="4 3"/>`;
  svg += `<text x="${EMPTY_SIDE_W / 2}" y="${EMPTY_SIDE_H / 2 + 4}" font-size="11" fill="#777" text-anchor="middle">${escapeXml(note)}</text>`;
  return { svg, width: EMPTY_SIDE_W, height: EMPTY_SIDE_H };
}

/** Side-by-side old/new SVG. Either root is null when the file didn't exist on that side (add or removin shit) */
export function renderDiffSvg(
  oldRoot: BtNode | null,
  newRoot: BtNode | null,
  diff: DiffNode,
  typeVars?: TypeVarsMap | null,
): string {
  const { oldStatus, newStatus } = buildStatusMaps(diff);
  const resolveBinding = (v: string) => v;

  const PAD = 20;
  const GAP = 60;
  const TITLE_H = 24;

  const oldSide = oldRoot
    ? renderSide(oldRoot, oldStatus, typeVars, resolveBinding, "OLD")
    : renderEmptySide("OLD", "(new file)");
  const newSide = newRoot
    ? renderSide(newRoot, newStatus, typeVars, resolveBinding, "NEW")
    : renderEmptySide("NEW", "(deleted)");

  const totalWidth = PAD * 2 + oldSide.width + GAP + newSide.width;
  const totalHeight = PAD * 2 + TITLE_H + Math.max(oldSide.height, newSide.height);


  ///svg it up lets go
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}" font-family="Segoe UI, Helvetica, Arial, sans-serif">`;
  svg += `<rect width="${totalWidth}" height="${totalHeight}" fill="#1e1e1e"/>`;
  svg += `<g transform="translate(${PAD},${PAD + TITLE_H})">${oldSide.svg}</g>`;
  svg += `<g transform="translate(${PAD + oldSide.width + GAP},${PAD + TITLE_H})">${newSide.svg}</g>`;
  svg += "</svg>";
  return svg;
}
