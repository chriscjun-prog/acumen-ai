# Every student's Knowledge Graph starts from our Curriculum Graph, which never counts as taught

Students mostly learn the same IB material, so each Knowledge Graph starts from one pre-built Curriculum Graph that the content server delivers when the account is created. We build it once, offline, from the Question Bank: its Ideas are the ideas that the bank's questions share (2026-11-27). It is never bundled in the source code, and students cannot import anything. When the tutor teaches a proposition already in the graph, the merge step adds that session to the node's provenance. So a proposition counts as **taught** only when one of the student's own sessions appears in its provenance. The Prober's `list_sessions` and `list_propositions` tools ignore the curriculum source. Without this filter they group nodes by birth session, which would be the curriculum file, and the Prober would treat the whole curriculum as already learned.

## Considered options

- **Don't seed the graph.** Rejected: every student would rebuild the same structure from scratch, Ideas would have no stable identity, and bank questions couldn't be tagged with propositions.
- **Seed it and keep today's birth-session reading.** Rejected: the Prober would skip material the student never learned.

## Consequences

- Each Question Bank question is tagged with one or more Ideas, which are curriculum propositions, so the deck and the Practice Record match by proposition.
- The curriculum always enters a student's graph under one fixed source id, `src_curriculum`, the constant the filter checks (`src/core/session-clusters.ts`). The import pipeline names sources `src_` plus a hash of the file path, so a graph built with the pipeline is delivered under the fixed id instead. The loader and the filter share the constant, so they match by construction.
- The graph page shows the whole curriculum, by Subtopic, with Subtopics the student hasn't been taught or practiced in faint gray (decided 2026-11-27, owner). It replaces the launch rule that the graph view shows only taught propositions. The page is a view for the student. The agents' graph reads still see only taught propositions, so the Prober and the Practitioner are unchanged.
- Students never see Ideas on that page. They see Subtopics, the coarser groups the curriculum file defines, and the IB plugin draws the page from the curriculum file, the Knowledge Graph and the Practice Record.
- Data export leaves out the Curriculum Graph and the bank text.
- The same filter applies to the Practitioner's graph reads (decided 2026-11-24). Otherwise Practice would treat the whole curriculum as taught material.
- The filter is a small core change starting in `src/agent/tools/graph.ts`, a permanent fork point. Like the practice node picker hiding practice sources, it's a read-only view and doesn't change the stored graph.
- **Curriculum revisions ship as numbered changelogs, not re-imports.** Each curriculum proposition has a permanent ID that is never reused. When a student's server starts, it applies any changelogs newer than its recorded curriculum version, in order:
  - **Added:** insert the proposition with the curriculum as its only source. It is not taught.
  - **Reworded** (same meaning): same ID, new text. Provenance, and so the taught mark, is untouched.
  - **Retired:** remove the curriculum's provenance, using the existing source-removal logic (`deleteSourcesTraces`). The proposition survives only if the student's own sessions taught it.
  - **Split or merged:** the changelog maps old IDs to new ones, and code copies the taught provenance across.
- The version stamp is written only after a whole changelog applies, so a crash partway through just reruns it.
- **Authoring rules:** a change in meaning gets a new ID and retires the old one, and a rewording keeps its ID. Batch revisions, for example once a season, so each gets banker review.
- Rejected: re-importing the revised curriculum into each student's graph. It costs model calls for every student on every revision, varies by student, and mints new IDs that break bank tags and the Practice Record. Also rejected: leaving existing students on old versions, because the bank's tags would drift from their graphs.
- The changelog applier is a core change, because plugins cannot write the graph.
