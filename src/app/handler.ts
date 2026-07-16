import { diffBtJsonTexts, TreeTooLargeError } from "../core/pipeline";
import type { CheckImage, GithubClient } from "./github";
import type { SvgStore } from "./storage";

export const MAX_FILES = 25; // unless ur john behavior tree this should be enough

export interface PullRequestRef {
  owner: string;
  repo: string;
  prNumber: number;
  baseSha: string;
  headSha: string;
  imageBaseUrl: string;
}

interface RenderedFile {
  text: string;
  image?: CheckImage;
}

async function renderOne(
  client: GithubClient,
  ref: PullRequestRef,
  file: { path: string; status: string },
  store: SvgStore,
): Promise<RenderedFile> {
  const oldText =
    file.status === "added" ? null : await client.fetchFileAtRef(ref.owner, ref.repo, file.path, ref.baseSha);
  const newText =
    file.status === "removed" ? null : await client.fetchFileAtRef(ref.owner, ref.repo, file.path, ref.headSha);

  if (oldText === null && newText === null) {
    return { text: `### \`${file.path}\`\ncould not read this file on either side` };
  }

  try {
    const svg = diffBtJsonTexts(oldText, newText);
    const hash = store.put(svg);
    const imageUrl = `${ref.imageBaseUrl}/i/${hash}.svg`;
    return {
      // Testing whether Checks summaries render markdown images inline once the URL is
      // actually publicly reachable, or whether that surface just never renders them.
      text: `### \`${file.path}\`\n![diff](${imageUrl})`,
      image: { alt: file.path, imageUrl, caption: file.path },
    };
  } catch (err) {
    if (err instanceof TreeTooLargeError) {
      return { text: `### \`${file.path}\`\ntree too large to render (${err.count} nodes, limit ${err.max})` };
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
  const images: CheckImage[] = [];
  let anyFailed = false;

  for (const file of files.slice(0, MAX_FILES)) {
    try {
      const rendered = await renderOne(client, ref, file, store);
      sections.push(rendered.text);
      if (rendered.image) images.push(rendered.image);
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
    images,
  );
}
