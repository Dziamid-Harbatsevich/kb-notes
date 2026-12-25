---
title: "Git Workflow, Internals, Data Recovery, and Engineering Culture"
description: "Senior and Team Lead Git practices: Trunk-Based Development vs GitFlow, .git object model (blob, tree, commit, tag), Merge vs Rebase vs Squash, rerere/zdiff3, git reflog/bisect, and large-repo scaling."
tags: ["php", "devops", "observability"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Git Workflow, Internals, Data Recovery, and Engineering Culture

Senior and Team Lead interviews evaluate more than basic `commit` and `push` commands—they test your ability to design predictable team workflows, recover "lost" branches after bad rebases, resolve complex merge conflicts, scale large monorepos, and enforce quality gates via Git hooks and CI.

---

## Branching Models & Release Strategies Comparison

| Model | Structure | When to Use | Primary Drawback |
| :--- | :--- | :--- | :--- |
| **Trunk-Based Development (TBD)** | Single primary `main` branch; short-lived feature branches (**1–2 days max**); incomplete features guarded behind **Feature Flags**. | **Industry standard for SaaS, web products, and highload** with frequent CI/CD deploys. | Requires strong automated test coverage, fast code review, and disciplined feature-flag cleanup. |
| **GitHub Flow** | Branch off `main` -> Pull Request -> automated deploy upon merging into `main`. | Small to mid-sized product teams without strict versioned release schedules. | Long-lived tasks drift behind `main` and accumulate merge conflicts. |
| **GitFlow** | Long-lived `main`, `develop`, `release/*`, and `hotfix/*` branches. | Packaged software, mobile apps, and SDKs with scheduled release trains. | Generates *Merge Hell* and slows down Time-to-Market in web services. |
| **Environment Branching** | Separate `dev`, `stage`, and `prod` branches promoted via merges. | **Anti-pattern in modern DevOps!** Violates building a single immutable release artifact. | Environment drift, cherry-pick conflicts, and inability to guarantee identical deployed artifacts. |

---

## Git Internals (Under the Hood)

Understanding Git as a **Content-Addressable Filesystem** explains why almost nothing in Git is destroyed immediately:

1. **Four Object Types in `.git/objects` (Keyed by SHA-1 / SHA-256 Content Hash):**
   * **`blob`:** Stores raw file contents only (no filename or permissions). Two identical files in different directories share the exact same `blob`.
   * **`tree`:** Equivalent to a directory—maps filenames and file modes (`100644`, `100755`) to `blob` or nested `tree` hashes.
   * **`commit`:** Points to the root snapshot `tree`, `parent` commit hash(es), author, committer, timestamps, and commit message.
   * **`tag` (Annotated Tag):** Standalone object referencing a commit alongside tagger metadata, date, and GPG/SSH signature (unlike a lightweight tag, which is simply a static ref pointer).
2. **References (`refs`) and `HEAD`:**
   * A branch (`refs/heads/main`) is a plain **41-byte** text file containing the latest commit hash, making branch creation and checkout instantaneous.
   * **`HEAD`** is a symbolic reference pointing to the active branch (or directly to a commit SHA in **Detached HEAD** state).

---

## Integration Strategies (`Merge` vs `Rebase` vs `Squash`) & Conflict Resolution

### 1. Comparing Change Integration Strategies
* **Three-Way Merge (`git merge --no-ff`):** Creates a merge commit with two parents. Preserves full parallel history, but turns commit graphs into tangled "railroad tracks" on active teams.
* **Rebase (`git rebase origin/main`):** Replays your branch commits on top of the latest `main`, rewriting commit hashes into a strictly linear history ideal for `git bisect`.
  * **Golden Safety Rule:** **Never `rebase` and `push --force` shared branches (`main`)** that teammates pull from. On personal feature branches, always use **`git push --force-with-lease`** (refuses to overwrite remote history if someone else pushed new commits).
* **Squash and Merge:** Collapses 15 intermediate work-in-progress commits (`"wip"`, `"fix typo"`, `"review fixes"`) into **one atomic commit** on `main`—keeping main history clean and enabling one-command `git revert` of an entire feature.

### 2. Handling Complex Merge Conflicts Professionally
* **`git rerere` (Reuse Recorded Resolution):** Enable `git config --global rerere.enabled true`. Git records how you resolved a conflict hunk and **automatically replays that resolution** whenever the exact same conflict reappears (e.g., during multi-step rebases or release branch testing).
* **`zdiff3` Conflict Style:** Enable `git config --global merge.conflictStyle zdiff3`—in addition to `OURS` and `THEIRS`, Git displays the common ancestor (`BASE`), eliminating guesswork over which lines were deleted versus added.

---

## Data Recovery, Bug Investigation, and Production Rollbacks

### 1. Recovering "Lost" Commits via `git reflog`
When a developer runs `git reset --hard HEAD~3` or a botched `git rebase` and loses commits, they are **not deleted** (Git's Garbage Collector retains unreachable objects for 30–90 days):
```bash
# 1. Inspect the HEAD movement log
git reflog

# 2. Locate the commit hash prior to the mistake (e.g., HEAD@{4} or a1b2c3d) and restore a branch
git checkout -b recovery-branch a1b2c3d
```

### 2. Comparing Undo Commands (`reset` vs `revert` vs `restore`)

| Command | What It Does | When to Use |
| :--- | :--- | :--- |
| **`git revert <sha>`** | Creates a **new commit** inverting the changes of the target commit without rewriting history. | **The only safe way to roll back changes in production** and shared branches (`main`). |
| **`git reset --soft / --mixed / --hard`** | Moves the current branch pointer backward (optionally updating index and working tree), rewriting history. | Strictly for local, unpushed commits. |
| **`git restore`** | Discards uncommitted modifications in working tree files or unstages index entries (`--staged`). | Reverting local file edits without touching commit history. |

### 3. Automated Regression Hunting (`git bisect`)
Finds the exact commit that broke production among 1,000 commits in **$\log_2(1000) \approx 10$ steps** via binary search:
```bash
git bisect start
git bisect bad HEAD                 # Current commit is broken
git bisect good v2.8.0              # Known good release tag

# Automatically execute a test on each binary-search step
git bisect run vendor/bin/phpunit tests/Feature/PaymentWebhookTest.php

# Restore HEAD once the offending commit is identified
git bisect reset
```

### 4. File History Forensics (`git log -S` / `-L` and `git blame`)
* `git log -S "calculateVat"` (*Pickaxe search*) — finds every commit that added or removed a specific string or function call.
* `git log -L 45,80:src/Billing/WalletService.php` — traces the full evolution of a specific line range (method) inside a file.
* Ignoring bulk formatting commits in `git blame`: create **`.git-blame-ignore-revs`** listing PHP-CS-Fixer / Pint commit hashes and configure `git config blame.ignoreRevsFile .git-blame-ignore-revs` so `git blame` always attributes lines to the author of the business logic rather than an auto-formatter commit.

---

## Scaling Large Repositories & Quality Automation

1. **Working with Large Repositories & Monorepos:**
   * **Partial Clone (`git clone --filter=blob:none <url>`):** Downloads full commit and tree history while fetching historical file `blob` contents lazily on demand (cutting clone times for multi-gigabyte repositories by 10x).
   * **Sparse Checkout (`git sparse-checkout set packages/billing`):** Materializes only your service/module files in the working directory inside a large monorepo.
   * **Git LFS (Large File Storage):** Offloads heavy binary assets (archives, dumps, media) to external storage while keeping lightweight text pointers in Git.
2. **Shift-Left Quality Gates (Git Hooks + CI):**
   * Local hooks (`pre-commit`, `commit-msg`) managed via **Lefthook** or **CaptainHook** (PHP) run **PHP-CS-Fixer / Pint**, **PHPStan** (scoped to staged files via `git diff --cached`), and commit-message validation (**Conventional Commits**: `feat:`, `fix:`, `refactor!:`) before code leaves the developer's machine.
   * **Signed Commits (GPG / SSH):** Cryptographically signing commits (`git commit -S`) verifies author identity and hardens supply-chain security in regulated fintech and enterprise codebases.
