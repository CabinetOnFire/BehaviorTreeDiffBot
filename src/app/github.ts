export interface ChangedFile {
  path: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
}

export type CheckConclusion = "success" | "neutral" | "failure";

export interface CheckImage {
  alt: string;
  imageUrl: string;
  caption?: string;
}

export interface GithubClient {
  listChangedBtJsonFiles(owner: string, repo: string, prNumber: number): Promise<ChangedFile[]>;
  fetchFileAtRef(owner: string, repo: string, filePath: string, ref: string): Promise<string | null>;
  createCheckRun(owner: string, repo: string, headSha: string, title: string, summary: string): Promise<number>;
  updateCheckRun(
    owner: string,
    repo: string,
    checkRunId: number,
    conclusion: CheckConclusion,
    title: string,
    summary: string,
    images?: CheckImage[],
  ): Promise<void>;
}

interface OctokitLike {
  paginate<T>(method: unknown, params: Record<string, unknown>): Promise<T[]>;
  rest: {
    pulls: {
      listFiles: unknown;
    };
    repos: {
      getContent(params: {
        owner: string;
        repo: string;
        path: string;
        ref: string;
      }): Promise<{ data: unknown }>;
    };
    checks: {
      create(params: {
        owner: string;
        repo: string;
        name: string;
        head_sha: string;
        status: "in_progress";
        output: { title: string; summary: string };
      }): Promise<{ data: { id: number } }>;
      update(params: {
        owner: string;
        repo: string;
        check_run_id: number;
        status: "completed";
        conclusion: CheckConclusion;
        output: {
          title: string;
          summary: string;
          images?: Array<{ alt: string; image_url: string; caption?: string }>;
        };
      }): Promise<unknown>;
    };
  };
}

/** Real GithubClient backed by an installation-authenticated Octokit instance. */
export class OctokitGithubClient implements GithubClient {
  constructor(private readonly octokit: OctokitLike) {}

  async listChangedBtJsonFiles(owner: string, repo: string, prNumber: number): Promise<ChangedFile[]> {
    const files = await this.octokit.paginate<{ filename: string; status: string }>(
      this.octokit.rest.pulls.listFiles,
      { owner, repo, pull_number: prNumber, per_page: 100 },
    );
    return files
      .filter((f) => f.filename.endsWith(".bt.json"))
      .map((f) => ({ path: f.filename, status: f.status as ChangedFile["status"] }));
  }

  async fetchFileAtRef(owner: string, repo: string, filePath: string, ref: string): Promise<string | null> {
    let data: unknown;
    try {
      ({ data } = await this.octokit.rest.repos.getContent({ owner, repo, path: filePath, ref }));
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
    if (!data || typeof data !== "object" || !("content" in data) || (data as { type?: string }).type !== "file") {
      throw new Error(`${filePath}@${ref} did not resolve to a single file`);
    }
    return Buffer.from((data as { content: string }).content, "base64").toString("utf8");
  }

  async createCheckRun(owner: string, repo: string, headSha: string, title: string, summary: string): Promise<number> {
    const { data } = await this.octokit.rest.checks.create({
      owner,
      repo,
      name: title,
      head_sha: headSha,
      status: "in_progress",
      output: { title, summary },
    });
    return data.id;
  }

  async updateCheckRun(
    owner: string,
    repo: string,
    checkRunId: number,
    conclusion: CheckConclusion,
    title: string,
    summary: string,
    images?: CheckImage[],
  ): Promise<void> {
    await this.octokit.rest.checks.update({
      owner,
      repo,
      check_run_id: checkRunId,
      status: "completed",
      conclusion,
      output: {
        title,
        summary,
        images: images?.map((i) => ({ alt: i.alt, image_url: i.imageUrl, caption: i.caption })),
      },
    });
  }
}
