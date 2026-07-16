import express from "express";
import { App, createNodeMiddleware } from "@octokit/app";
import { Octokit } from "@octokit/core";
import { restEndpointMethods } from "@octokit/plugin-rest-endpoint-methods";
import { paginateRest } from "@octokit/plugin-paginate-rest";
import { OctokitGithubClient } from "./github";
import { SvgStore } from "./storage";
import { handlePullRequest } from "./handler";

// @octokit/app's default Octokit only has .request()/.graphql() — rest.* and paginate()
// come from these plugins, which OctokitGithubClient depends on.
const AppOctokit = Octokit.plugin(restEndpointMethods, paginateRest);

const appId = process.env.GITHUB_APP_ID;
const privateKey = process.env.GITHUB_APP_PRIVATE_KEY;
const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET;
const clientId = process.env.GITHUB_CLIENT_ID;
const clientSecret = process.env.GITHUB_CLIENT_SECRET;
const port = Number(process.env.PORT ?? 3000);
const publicBaseUrl = process.env.PUBLIC_BASE_URL ?? `http://localhost:${port}`;
const svgStoreDir = process.env.SVG_STORE_DIR ?? "./svg-store";
const svgMaxAgeMs = 7 * 24 * 60 * 60 * 1000;

if (!appId || !privateKey || !webhookSecret || !clientId || !clientSecret) {
  console.error(
    "GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET, GITHUB_CLIENT_ID, and GITHUB_CLIENT_SECRET are required",
  );
  process.exit(1);
}

const githubApp = new App({
  appId,
  privateKey,
  webhooks: { secret: webhookSecret },
  oauth: { clientId, clientSecret },
  Octokit: AppOctokit,
});
const store = new SvgStore(svgStoreDir);

githubApp.webhooks.on(["pull_request.opened", "pull_request.synchronize"], async ({ octokit, payload }) => {
  const client = new OctokitGithubClient(octokit as unknown as ConstructorParameters<typeof OctokitGithubClient>[0]);
  try {
    await handlePullRequest(client, store, {
      owner: payload.repository.owner.login,
      repo: payload.repository.name,
      prNumber: payload.number,
      baseSha: payload.pull_request.base.sha,
      headSha: payload.pull_request.head.sha,
      imageBaseUrl: publicBaseUrl,
    });
  } catch (err) {
    console.error("failed to handle pull_request event", err);
  }
});

githubApp.webhooks.onError((err) => {
  console.error("webhook error", err);
});

// createNodeMiddleware routes webhooks to `${pathPrefix}/webhooks` and OAuth to
// `${pathPrefix}/oauth/*`
// so this must stay a distinct namespace, not overlap with /healthz or /i/*.
// Configure the App's webhook URL on GitHub as PUBLIC_BASE_URL + /api/github/webhooks.
const server = express();
server.use(createNodeMiddleware(githubApp));

server.get("/i/:hash.svg", (req, res) => {
  const svg = store.get(req.params.hash);
  if (!svg) {
    res.status(404).end();
    return;
  }
  res.setHeader("Content-Type", "image/svg+xml");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.end(svg);
});

server.get("/healthz", (_req, res) => res.status(200).end("ok"));

setInterval(() => store.sweep(svgMaxAgeMs), 60 * 60 * 1000);

server.listen(port, () => {
  console.log(`BehaviorTreeDiffBot listening on ${port}`);
});
