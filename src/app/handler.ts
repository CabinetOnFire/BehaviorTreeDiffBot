import { diffBtJsonTexts, TreeTooLargeError } from "../core/pipeline";
import type { GithubClient } from "./github";
import type { SvgStore } from "./storage";

const MAX_FILES = 25; //unless ur john behavior tree this should be enough

export interface PullRequestRef {
  owner: string;
  repo: string;
  prNumber: number;
  baseSha: string;
  headSha: string;
  imageBaseUrl: string;
}

async function renderOne(
  client: GithubClient,
  ref: PullRequestRef,
  file: { path: string; status: string },
  store: SvgStore,
): Promise<string> {
  const oldText =
    file.status === "added" ? null : await client.fetchFileAtRef(ref.owner, ref.repo, file.path, ref.baseSha);
  const newText =
    file.status === "removed" ? null : await client.fetchFileAtRef(ref.owner, ref.repo, file.path, ref.headSha);

  if (oldText === null && newText === null) {
    return `### \`${file.path}\`\ncould not read this file on either side`;
  }

  try {
    const svg = diffBtJsonTexts(oldText, newText);
    const hash = store.put(svg);
    return `### \`${file.path}\`\n![diff](${ref.imageBaseUrl}/i/${hash}.svg)`;
  } catch (err) {
    if (err instanceof TreeTooLargeError) {
      return `### \`${file.path}\`\ntree too large to render (${err.count} nodes, limit ${err.max})`;
    }
    throw err;
  }
}

export async function handlePullRequest(client: GithubClient, store: SvgStore, ref: PullRequestRef): Promise<void> {
  const files = await client.listChangedBtJsonFiles(ref.owner, ref.repo, ref.prNumber);
  if (files.length === 0) return;

  const checkRunId = await client.createCheckRun(
    ref.owner,
    ref.repo,
    ref.headSha,
    "Behavior tree diff",
    "Rendering…",
  );

  const sections: string[] = [];
  let anyFailed = false;

  for (const file of files.slice(0, MAX_FILES)) {
    try {
      sections.push(await renderOne(client, ref, file, store));
    } catch (err) {
      anyFailed = true;
      const message = err instanceof Error ? err.message : String(err);
      sections.push(`### \`${file.path}\`\nfailed to render: ${message}`);
    }
  }

  if (files.length > MAX_FILES) {
    sections.push(`${files.length - MAX_FILES} more changed tree(s) not shown.`);
  }

  await client.updateCheckRun(
    ref.owner,
    ref.repo,
    checkRunId,
    anyFailed ? "neutral" : "success",
    "Behavior tree diff",
    sections.join("\n\n"),
  );
}
