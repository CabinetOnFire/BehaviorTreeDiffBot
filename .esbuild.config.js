const esbuild = require("esbuild");

const watch = process.argv.includes("--watch");

const sharedConfig = {
  bundle: true,
  sourcemap: true,
  minify: false,
  platform: "node",
  format: "cjs",
};

async function main() {
  const cliCtx = await esbuild.context({
    ...sharedConfig,
    entryPoints: ["src/cli/index.ts"],
    outfile: "dist/cli.js",
  });

  const appCtx = await esbuild.context({
    ...sharedConfig,
    entryPoints: ["src/app/server.ts"],
    outfile: "dist/app.js",
  });

  if (watch) {
    await cliCtx.watch();
    await appCtx.watch();
    console.log("[esbuild] watching...");
  } else {
    await cliCtx.rebuild();
    await cliCtx.dispose();
    await appCtx.rebuild();
    await appCtx.dispose();
    console.log("[esbuild] build complete");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
