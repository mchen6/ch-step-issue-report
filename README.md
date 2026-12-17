# @countinghouse/ch-step-issue-report

countinghouse step module: the Sentry-to-Linear answer assembled, one entry per Sentry issue, with a draft for the person to copy into Linear.

**Status: preview.** Runs on [countinghouse](https://github.com/mchen6/countinghouse)
8.0 or later. A step module of the countinghouse client packs: a `part`, loaded by a scenario and never listed to the model on its own.

Part of the countinghouse client packs. Each package has its own repository. The family's design and plan are in
[ch-packs](https://github.com/mchen6/ch-packs) (public); the end-to-end acceptance test, which installs the pack and calls its tool, is
in [ch-local](https://github.com/mchen6/ch-local) and is run before a release.

## What it does

`issueReportService.assemble` takes the window the pack read and what it read about at most 10 Sentry issues
in it, and returns `{summary, window, issues, coverage}`, most frequent first. A pure function of its input: no state. Its code
opens no file and no connection.

- **Only listed fields leave.** Each entry is built from a fixed list of fields; anything else Sentry sent
  (commit messages, tags, event bodies) is dropped.
- **Sentry's text is data.** Anyone holding a browser project's public DSN can send events, and an issue's
  title is its exception message. Titles, culprits and frames are made plain (invisible characters, links,
  images, HTML tags, comments and other markup in `<...>`, backticks and @mentions taken out) and cut.
- **Links are built from ids.** An issue's link is `https://<org>.sentry.io/issues/<short id>`, never a URL Sentry sent.
- **One issue at a time.** An issue it can't read is listed in `coverage.notChecked` with a fixed reason, and the others are
  assembled. Only input for the whole run (the org, the window, the list itself, and the read's coverage, whether it was cut short included) is refused.
- **Counts, or none.** An issue's count and users are both whole numbers, or both null for an issue with no window's
  counts (one asked by its short id). With none, its draft has no counts line, the summary says nothing of the window or
  of frequency, and `draftOf` refuses the entry, so a step that checks with it, as ch-access-linear's write tools do,
  won't write it.
- **People by a one-word name only.** A person is named only by a one-word name, such as a login (no spaces, '@' or ':');
  anything else is dropped unless the caller passes `showNames: true`.
- **The last commits to the stack trace's files, as the caller read them.** Each issue comes with what the caller read on GitHub (`github`:
  `off`, `notAllowed`, `noRepo`, `noFiles`, `unread`, `noHistory` or `ok`). A new issue's draft names, for each of the first 3 files
  in the stack trace it shows, the newest commit on the default branch in the year up to when the issue was first seen, with its author only
  when the repository came from the user's setting. A file is named only as the frame gives it: a file whose name the
  cleaning changed (such as `__init__.py`), or whose line would be longer than 500 characters, is "a file in the stack
  trace shown whose name can't be given here". A lookup on GitHub that fails, or isn't
  answered in time, gives "No commit could be checked", never a partial list. A GitHub token that is allowed but
  not set (`off`), or a repository setting that couldn't be read, is said once, in the summary. When no GitHub key is
  allowed for the run's calls (`notAllowed`: none is set up for them, or the one set up is for something else) and no
  commit was read, that has its own line in the summary and on each issue, never the no-token line. Each value is checked against the entry: a GitHub part it can't read puts the issue in
  `coverage.notChecked`, never "no commits". The caller asks for the files `commitFiles(frames)` gives, each by
  its `sourcePath`, from `yearBefore(firstSeen)` on (all three exported by `lib/issue-report.js`). No token, no key allowed, or an unreadable setting,
  is the whole run's: given for some issues and not others, the run is refused.
- **CI on the commit a release is named after, as the caller read it.** When the release of an issue's latest event is
  named by a full 40-character commit sha, each issue also comes with what the caller read about CI on that commit, in
  the same repository (`ci`: `off`, `notAllowed`, `noRepo`, `noCommit`, `unread`, `notFound`, `notInRepo`, `failed`, `unclear`,
  `running` or `passed`). A new issue's draft says one of these: which jobs failed (the first 3, and how many more, from
  the newest 5 failed runs, with the number of failed runs when there are more than 5), or that a run failed and no
  failed job could be named; that a run was cancelled or did not finish without still running, so there is no clear
  result; that no CI job failed in the repository's last 100 runs, once every run for the commit among them has
  finished; that no run for the commit is among the repository's 100 most recent runs (of every workflow and branch);
  that the commit isn't one of the repository's; or that CI couldn't be checked. It says nothing about CI while a run is
  still running and none has failed or been cancelled, when no commit is known for the release, when the release isn't
  named by a full commit sha, or when the CI check is off or no repository is known. A job's name is the user's own
  workflow text, made plain. A CI part it can't read puts the issue in `coverage.notChecked`, never "nothing failed".
- **Drafts, not writes.** Each entry carries a draft: a comment for the matched Linear issue when it is open,
  else a new issue with Sentry's title in a code block. Drafts give the window's dates, since they are read in Linear.
  The person copies a draft; nothing is posted.
- **The entry's contract ships.** `entry.schema.json`, the shape of one entry, is in the package; a module that passes
  entries on keeps a byte-equal copy and pins its sha256.

## Development

```
npm ci
npm test
npm run validate   # packs the module and runs countinghouse-validate on the tarball
```

Pure JavaScript, no native module. Node 22.16 or later. CI runs on Linux,
macOS and Windows, and on Node 22.16 on Linux.

## Publishing

Releases are published by `.github/workflows/publish.yml` under npm
trusted publishing: a `v<version>` tag on a `main` commit whose
package.json carries that version. No npm token exists anywhere and no 2FA
code is typed for a release. One-time setup on npmjs.com, by the
maintainer: the package is first published by hand, as a placeholder: in an empty
directory, a package.json holding only name, version "0.0.1-placeholder.0"
and description "Placeholder for the first release; not for use. Install a
released version.", then `npm publish --access public --tag placeholder`
(2FA). The one-time placeholder publish uses a throwaway pre-release
version (e.g. 0.0.1-placeholder.0) under a dist-tag other than latest
(e.g. `--tag placeholder`), never the release's version; deprecate it once
the real version is out. Then check `npm dist-tag ls <package>`: if
`latest` names the placeholder, `npm install <package>` installs it until
the real version is published (publishing the real version without
`--tag` moves `latest` to it), so publish the real version before the
package's name is given to anyone. Then **Settings → Trusted publishing → GitHub
Actions** with owner `mchen6`, repository `ch-step-issue-report`, workflow
`publish.yml`, environment `npm-release`, allowing `npm publish` as well as
`npm stage publish`;
then **Settings → Publishing access → Require two-factor authentication
and disallow tokens**. A new trusted-publisher configuration must publish
once within two days or it expires. The publish job runs in the
repository's `npm-release` environment and waits there for the
maintainer's approval before it publishes.

## License

Apache-2.0.
