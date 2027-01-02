#!/usr/bin/env node
// Builds the homeradar-release branch: the one Home Assistant installs the
// HomeRadar app from, and ESPHome pulls the room program from.
//
//   pnpm release:pi            build the app, commit a release on the local branch
//   pnpm release:pi --push     ...and push it (only when you mean to publish)
//
// Options: --skip-build (use the app already built by `pnpm addon`),
// --remote <name> (default origin), --repo-root <dir>, --homeradar <dir>.
//
// It never touches your working tree or current branch: the release is
// assembled in a temporary git worktree, which is removed afterwards.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BRANCH = "homeradar-release";
const REPO_URL = "https://github.com/wackymallard/portafolio";

class Refusal extends Error {}

function parseArgs(argv) {
  const options = { push: false, skipBuild: false, remote: "origin", repoRoot: null, homeradar: resolve(dirname(fileURLToPath(import.meta.url)), "..") };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Refusal(`${arg} needs a value`);
      return next;
    };
    if (arg === "--push") options.push = true;
    else if (arg === "--skip-build") options.skipBuild = true;
    else if (arg === "--remote") options.remote = value();
    else if (arg === "--repo-root") options.repoRoot = resolve(value());
    else if (arg === "--homeradar") options.homeradar = resolve(value());
    else throw new Refusal(`unknown option ${arg}`);
  }
  return options;
}

function gitIn(cwd) {
  const run = (...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  run.ok = (...args) => spawnSync("git", args, { cwd, stdio: "ignore" }).status === 0;
  return run;
}

const versionOf = (configYaml) => /^version:\s*["']?([^"'\s]+)["']?\s*$/m.exec(configYaml)?.[1] ?? null;

function releaseReadme(version) {
  return `# HomeRadar release ${version}

This branch is made by \`pnpm release:pi\`: don't edit it by hand.

- In Home Assistant, add ${REPO_URL}#${BRANCH} under Settings → Apps → Install app → ⋮ → Repositories, then install HomeRadar Bridge.
- ESPHome room boxes pull \`esphome/homeradar-room.yaml\` from here (see \`esphome/example-room.yaml\`).
`;
}

function repositoryYaml() {
  return `name: HomeRadar\nurl: ${REPO_URL}\nmaintainer: HomeRadar\n`;
}

/** Writes the whole release into dir (everything but .git is replaced). */
function assembleRelease(dir, homeradar, version) {
  for (const entry of readdirSync(dir)) if (entry !== ".git") rmSync(join(dir, entry), { recursive: true, force: true });
  const addon = join(homeradar, "apps/bridge/addon");
  const app = join(dir, "homeradar_bridge");
  for (const file of ["config.yaml", "Dockerfile", "DOCS.md", "icon.png", "logo.png"]) cpSync(join(addon, file), join(app, file));
  cpSync(join(addon, "app"), join(app, "app"), { recursive: true });
  for (const file of ["homeradar-room.yaml", "example-room.yaml"]) cpSync(join(homeradar, "esphome", file), join(dir, "esphome", file));
  writeFileSync(join(dir, "repository.yaml"), repositoryYaml());
  writeFileSync(join(dir, "README.md"), releaseReadme(version));
}

function main(argv) {
  const options = parseArgs(argv);
  const { homeradar, remote } = options;
  const repoRoot = options.repoRoot ?? gitIn(homeradar)("rev-parse", "--show-toplevel");
  const git = gitIn(repoRoot);

  if (git("status", "--porcelain", "--", homeradar) !== "") {
    throw new Refusal(`uncommitted changes under ${homeradar}: commit them first, so the release matches a commit`);
  }

  if (!options.skipBuild) {
    console.log("Building the app (pnpm addon)...");
    const build = spawnSync("pnpm", ["addon"], { cwd: homeradar, stdio: "inherit" });
    if (build.status !== 0) throw new Refusal("pnpm addon failed");
  }
  if (!existsSync(join(homeradar, "apps/bridge/addon/app/index.mjs"))) {
    throw new Refusal("the built app (apps/bridge/addon/app/index.mjs) is missing: run pnpm addon first");
  }

  const version = versionOf(readFileSync(join(homeradar, "apps/bridge/addon/config.yaml"), "utf8"));
  if (!version) throw new Refusal("no version in apps/bridge/addon/config.yaml");

  // Only what's on the remote is released. A release made here but not
  // pushed is rebuilt from the remote's branch (or from nothing), so running
  // again, with or without --push, always gives one fresh release on top of
  // the published ones. A missing remote branch is fine: this may be the
  // first release.
  git.ok("fetch", "--quiet", remote, BRANCH);
  const local = git.ok("rev-parse", "--verify", "--quiet", `refs/heads/${BRANCH}`);
  const remoteRef = `refs/remotes/${remote}/${BRANCH}`;
  const onRemote = git.ok("rev-parse", "--verify", "--quiet", remoteRef);
  if (onRemote) {
    const shown = spawnSync("git", ["show", `${remoteRef}:homeradar_bridge/config.yaml`], { cwd: repoRoot, encoding: "utf8" });
    if (shown.status === 0 && versionOf(shown.stdout) === version) {
      throw new Refusal(`version ${version} is already released on ${remote}/${BRANCH}: raise the version in apps/bridge/addon/config.yaml first`);
    }
  }

  const work = mkdtempSync(join(tmpdir(), "homeradar-release-"));
  rmSync(work, { recursive: true });
  try {
    if (onRemote) git("worktree", "add", "--quiet", "-B", BRANCH, work, remoteRef);
    else {
      if (local) git("branch", "--quiet", "-D", BRANCH);
      // Not "worktree add --orphan": the git that comes with macOS is too old for it.
      git("worktree", "add", "--quiet", "--detach", work);
      gitIn(work)("checkout", "--quiet", "--orphan", BRANCH);
    }
    const wt = gitIn(work);
    assembleRelease(work, homeradar, version);
    wt("add", "-A");
    wt("commit", "--quiet", "-m", `HomeRadar release ${version}`);
    console.log(`Committed HomeRadar release ${version} on ${BRANCH} (${wt("rev-parse", "--short", "HEAD")}).`);
  } finally {
    if (existsSync(work)) git.ok("worktree", "remove", "--force", work);
    git.ok("worktree", "prune");
  }

  if (options.push) {
    git("push", "--quiet", remote, BRANCH);
    console.log(`Pushed ${BRANCH} to ${remote}.`);
  } else {
    console.log(`Not pushed. To publish: git push ${remote} ${BRANCH} (or run again with --push).`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (error instanceof Refusal) {
    console.error(`release-pi: ${error.message}`);
    process.exit(1);
  }
  const detail = error?.stderr ? String(error.stderr).trim() : String(error?.message ?? error);
  console.error(`release-pi: ${detail}`);
  process.exit(1);
}
