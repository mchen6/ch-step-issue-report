'use strict';
// ch-step-issue-report/issueReportService.assemble: {org, issues, coverage, showNames?}
// -> {summary, issues, coverage}: the Sentry-to-Linear answer, one entry per
// Sentry issue from a fixed field allowlist, each with its draft
// (lib/issue-report.js). Input it can't take is refused with the module's
// code, naming what was wrong, never echoing it.
const {assemble} = require('../../lib/issue-report');

module.exports = async (input, ctx) => {
  const r = assemble(input);
  if (r.problem != null) throw ctx.error('INPUT_REJECTED', r.problem, null, {kind: 'caller'}); // the caller's input, the caller's error
  return {output: r.output};
};
