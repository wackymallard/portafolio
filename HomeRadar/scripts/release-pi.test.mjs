// Tests for release-pi.mjs, each in a throwaway git repo with a bare "origin".
// Run: node --test "scripts/*.test.mjs"
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "release-pi.mjs");

const RELEASE_TREE = [
  "README.md",
  "esphome/example-room.yaml",
  "esphome/homeradar-room.yaml",
  "homeradar_bridge/DOCS.md",
  "homeradar_bridge/Dockerfile",
  "homeradar_bridge/app/index.mjs",
  "homeradar_bridge/app/public/dashboard.html",
  "homeradar_bridge/config.yaml",
  "homeradar_bridge/icon.png",
  "homeradar_bridge/logo.png",
  "repository.yaml",
];

let root;
let repo;
let remote;

const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();

function write(path, text) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function setVersion(version) {
  write("HomeRadar/apps/bridge/addon/config.yaml", `name: HomeRadar Bridge\nversion: "${version}"\nslug: homeradar_bridge\n`);
  git("add", "-A");
  git("commit", "-q", "-m", `version ${version}`);
}

function release(...extra) {
  const result = spawnSync(process.execPath, [SCRIPT, "--skip-build", "--repo-root", repo, "--homeradar", join(repo, "HomeRadar"), ...extra], {
    cwd: repo,
    encoding: "utf8",
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

const branchExists = (cwd, name) => spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${name}`], { cwd }).status === 0;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "release-pi-"));
  repo = join(root, "repo");
  remote = join(root, "remote.git");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", "--bare", remote]);
  git("init", "-q", "-b", "work");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("remote", "add", "origin", remote);
  write(".gitignore", "HomeRadar/apps/bridge/addon/app/\n");
  write("HomeRadar/apps/bridge/addon/Dockerfile", "FROM ghcr.io/home-assistant/base:3.25\n");
  write("HomeRadar/apps/bridge/addon/DOCS.md", "# HomeRadar Bridge\n");
  write("HomeRadar/apps/bridge/addon/icon.png", "icon");
  write("HomeRadar/apps/bridge/addon/logo.png", "logo");
  write("HomeRadar/esphome/homeradar-room.yaml", "esphome:\n  name: ${name}\n");
  write("HomeRadar/esphome/example-room.yaml", "substitutions:\n  name: kitchen-radar\n");
  write("HomeRadar/esphome/tests/kitchen-radar.yaml", "# not released\n");
  setVersion("0.9.0");
  // The built bridge: git-ignored, as in the real repo.
  write("HomeRadar/apps/bridge/addon/app/index.mjs", "console.log('bridge');\n");
  write("HomeRadar/apps/bridge/addon/app/public/dashboard.html", "<html></html>\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function assertRepoUntouched() {
  assert.equal(git("branch", "--show-current"), "work");
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("worktree", "list").split("\n").length, 1);
}

test("the first release makes a local homeradar-release branch with just the app and room program", () => {
  const result = release();
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(git("ls-tree", "-r", "--name-only", "homeradar-release").split("\n").sort(), RELEASE_TREE);
  assert.match(git("show", "homeradar-release:repository.yaml"), /^name: HomeRadar$/m);
  assert.match(git("show", "homeradar-release:repository.yaml"), /^url: https:\/\/github\.com\/wackymallard\/portafolio$/m);
  assert.equal(git("log", "-1", "--format=%s", "homeradar-release"), "HomeRadar release 0.9.0");
  assert.equal(branchExists(remote, "homeradar-release"), false);
  assertRepoUntouched();
});

test("the same version isn't released twice", () => {
  assert.equal(release("--push").code, 0);
  const again = release();
  assert.equal(again.code, 1);
  assert.match(again.stderr, /already released/);
  assert.equal(git("rev-list", "--count", "homeradar-release"), "1");
  assertRepoUntouched();
});

test("a new version adds a commit to the branch", () => {
  assert.equal(release("--push").code, 0);
  setVersion("0.9.1");
  const result = release();
  assert.equal(result.code, 0, result.stderr);
  assert.equal(git("rev-list", "--count", "homeradar-release"), "2");
  assert.match(git("show", "homeradar-release:homeradar_bridge/config.yaml"), /version: "0\.9\.1"/);
  assertRepoUntouched();
});

test("running again with --push publishes a release that wasn't pushed", () => {
  assert.equal(release().code, 0);
  const result = release("--push");
  assert.equal(result.code, 0, result.stderr);
  assert.equal(git("rev-list", "--count", "homeradar-release"), "1");
  assert.equal(execFileSync("git", ["rev-parse", "homeradar-release"], { cwd: remote, encoding: "utf8" }).trim(), git("rev-parse", "homeradar-release"));
  assertRepoUntouched();
});

test("a release that wasn't pushed is replaced, not kept under the next one", () => {
  assert.equal(release("--push").code, 0);
  setVersion("0.9.1");
  assert.equal(release().code, 0);
  setVersion("0.9.2");
  const result = release();
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(git("log", "--format=%s", "homeradar-release").split("\n"), ["HomeRadar release 0.9.2", "HomeRadar release 0.9.0"]);
  assertRepoUntouched();
});

test("--push sends the branch to the remote", () => {
  const result = release("--push");
  assert.equal(result.code, 0, result.stderr);
  assert.equal(execFileSync("git", ["rev-parse", "homeradar-release"], { cwd: remote, encoding: "utf8" }).trim(), git("rev-parse", "homeradar-release"));
  assertRepoUntouched();
});

test("a release carries on from the remote's branch when there's no local one", () => {
  assert.equal(release("--push").code, 0);
  git("branch", "-D", "homeradar-release");
  setVersion("0.9.1");
  const result = release();
  assert.equal(result.code, 0, result.stderr);
  assert.equal(git("rev-list", "--count", "homeradar-release"), "2");
  assertRepoUntouched();
});

test("uncommitted changes under HomeRadar stop the release", () => {
  write("HomeRadar/esphome/homeradar-room.yaml", "changed\n");
  const result = release();
  assert.equal(result.code, 1);
  assert.match(result.stderr, /uncommitted changes/);
  assert.equal(branchExists(repo, "homeradar-release"), false);
});

test("a missing built app stops the release and says to run pnpm addon", () => {
  rmSync(join(repo, "HomeRadar/apps/bridge/addon/app"), { recursive: true });
  const result = release();
  assert.equal(result.code, 1);
  assert.match(result.stderr, /pnpm addon/);
  assert.equal(branchExists(repo, "homeradar-release"), false);
  assertRepoUntouched();
});
