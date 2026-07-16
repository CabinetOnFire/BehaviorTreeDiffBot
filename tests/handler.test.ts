import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { handlePullRequest, MAX_FILES } from "../src/app/handler";
import { SvgStore } from "../src/app/storage";
import type { ChangedFile, CheckConclusion, CheckImage, GithubClient } from "../src/app/github";

function leafJson(behaviorType: string): string {
  return JSON.stringify({ type: "leaf", behavior: behaviorType, vars: {} });
}

class FakeGithubClient implements GithubClient {
  files: ChangedFile[] = [];
  content = new Map<string, string>();
  checkRuns: Array<{ title: string; summary: string }> = [];
  updates: Array<{ conclusion: CheckConclusion; title: string; summary: string; images?: CheckImage[] }> = [];
  private nextId = 1;

  private key(path_: string, ref: string): string {
    return `${ref}:${path_}`;
  }

  setContent(path_: string, ref: string, text: string): void {
    this.content.set(this.key(path_, ref), text);
  }

  async listChangedBtJsonFiles(): Promise<ChangedFile[]> {
    return this.files;
  }

  async fetchFileAtRef(_owner: string, _repo: string, filePath: string, ref: string): Promise<string | null> {
    return this.content.get(this.key(filePath, ref)) ?? null;
  }

  async createCheckRun(_owner: string, _repo: string, _headSha: string, title: string, summary: string): Promise<number> {
    this.checkRuns.push({ title, summary });
    return this.nextId++;
  }

  async updateCheckRun(
    _owner: string,
    _repo: string,
    _checkRunId: number,
    conclusion: CheckConclusion,
    title: string,
    summary: string,
    images?: CheckImage[],
  ): Promise<void> {
    this.updates.push({ conclusion, title, summary, images });
  }
}

function ref(client: FakeGithubClient, store: SvgStore) {
  return {
    client,
    store,
    opts: {
      owner: "tgstation",
      repo: "tgstation",
      prNumber: 1,
      baseSha: "base123",
      headSha: "head456",
      imageBaseUrl: "https://bot.example",
    },
  };
}

function newStore(): SvgStore {
  return new SvgStore(fs.mkdtempSync(path.join(os.tmpdir(), "bt-diff-handler-")));
}

describe("handlePullRequest", () => {
  it("does nothing when the PR touches no .bt.json files", async () => {
    const client = new FakeGithubClient();
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);

    expect(client.checkRuns).toHaveLength(0);
  });

  it("renders a modified file's diff and links the stored image", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "code/ai/combat.bt.json", status: "modified" }];
    client.setContent("code/ai/combat.bt.json", "base123", leafJson("a"));
    client.setContent("code/ai/combat.bt.json", "head456", leafJson("b"));
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);

    expect(client.checkRuns).toHaveLength(1);
    expect(client.updates).toHaveLength(1);
    expect(client.updates[0].conclusion).toBe("success");
    expect(client.updates[0].summary).toContain("combat.bt.json");
    expect(client.updates[0].images).toHaveLength(1);
    expect(client.updates[0].images![0].alt).toBe("code/ai/combat.bt.json");
    expect(client.updates[0].images![0].imageUrl).toMatch(/https:\/\/bot\.example\/i\/[0-9a-f]{40}\.svg/);
  });

  it("only fetches the new side for an added file", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "new.bt.json", status: "added" }];
    client.setContent("new.bt.json", "head456", leafJson("a"));
    const { opts, store } = ref(client, newStore());
    const spy = jest.spyOn(client, "fetchFileAtRef");

    await handlePullRequest(client, store, opts);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(opts.owner, opts.repo, "new.bt.json", "head456");
    expect(client.updates[0].conclusion).toBe("success");
  });

  it("only fetches the old side for a removed file", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "gone.bt.json", status: "removed" }];
    client.setContent("gone.bt.json", "base123", leafJson("a"));
    const { opts, store } = ref(client, newStore());
    const spy = jest.spyOn(client, "fetchFileAtRef");

    await handlePullRequest(client, store, opts);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(opts.owner, opts.repo, "gone.bt.json", "base123");
    expect(client.updates[0].conclusion).toBe("success");
  });

  it("reports a malformed file without crashing, and marks the run neutral", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "broken.bt.json", status: "modified" }];
    client.setContent("broken.bt.json", "base123", "{ not json");
    client.setContent("broken.bt.json", "head456", leafJson("a"));
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);

    expect(client.updates[0].conclusion).toBe("neutral");
    expect(client.updates[0].summary).toContain("broken.bt.json");
    expect(client.updates[0].summary).toContain("failed to render");
    expect(client.updates[0].images).toHaveLength(0);
  });

  it("reports a tree exceeding the node cap as a skip, not a failure", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "huge.bt.json", status: "modified" }];
    const huge = JSON.stringify({
      type: "sequence",
      children: Array.from({ length: 600 }, (_, i) => JSON.parse(leafJson(`b-${i}`))),
    });
    client.setContent("huge.bt.json", "base123", huge);
    client.setContent("huge.bt.json", "head456", huge);
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);

    expect(client.updates[0].conclusion).toBe("success");
    expect(client.updates[0].summary).toContain("tree too large to render");
    expect(client.updates[0].images).toHaveLength(0);
  });

  it("renders a tree comfortably under the node cap without incident", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "midsize.bt.json", status: "modified" }];
    const tree = JSON.stringify({
      type: "sequence",
      children: Array.from({ length: 20 }, (_, i) => JSON.parse(leafJson(`b-${i}`))),
    });
    client.setContent("midsize.bt.json", "base123", tree);
    client.setContent("midsize.bt.json", "head456", tree);
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);
    expect(client.updates[0].conclusion).toBe("success");
  });

  it("reports when neither side of a file could be fetched", async () => {
    const client = new FakeGithubClient();
    client.files = [{ path: "vanished.bt.json", status: "modified" }];
    const { opts, store } = ref(client, newStore());

    await handlePullRequest(client, store, opts);

    expect(client.updates[0].conclusion).toBe("success");
    expect(client.updates[0].summary).toContain("could not read this file on either side");
  });

  it("caps the number of rendered files and notes how many were skipped", async () => {
    const client = new FakeGithubClient();
    const total = MAX_FILES + 3;
    client.files = Array.from({ length: total }, (_, i) => ({
      path: `tree-${i}.bt.json`,
      status: "modified" as const,
    }));
    for (const f of client.files) {
      client.setContent(f.path, "base123", leafJson("a"));
      client.setContent(f.path, "head456", leafJson("b"));
    }
    const { opts, store } = ref(client, newStore());
    const spy = jest.spyOn(client, "fetchFileAtRef");

    await handlePullRequest(client, store, opts);

    expect(spy).toHaveBeenCalledTimes(MAX_FILES * 2);
    expect(client.updates[0].summary).toContain("3 more changed tree(s) not shown");
  });
});
