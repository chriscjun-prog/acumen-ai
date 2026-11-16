# Acumen AI: decisions and working assumptions

Planning notes for turning LearnHarness into an IB technical-interview prep product.
These items are working assumptions. Some are still open; they are marked **Open**.
Prices were checked on 2026-11-16 and change often. Recheck them before you rely on them.

See [IB-FORK-MAP.md](IB-FORK-MAP.md) for which features are plugins and which need core changes.

## Repository

- Private repo `chriscjun-prog/acumen-ai`, imported from `amosblomqvist/learnharness` (`upstream` remote, push disabled).
- GitHub Actions is **disabled** on the repo. The upstream `ci.yml` runs on every push to `main`, and `release.yml` builds installers for every platform on `v*` tags. Upstream tags were not pushed. Enable Actions when you have adapted these workflows.
- Keep IB features in plugins where possible, so that upstream fixes merge cleanly.

## License: **Open**

- Upstream is AGPL-3.0. Users of the app, including users of any hosted version, are entitled to its source code. A private repo is allowed, but it does not remove that obligation.
- Treat the IB plugins as AGPL. Proprietary assets are the question bank and curriculum content, the brand, and the hosted proxy service.
- Option: negotiate a commercial license with the upstream author.
- Get a lawyer's review before launch.

## Inference

- **Default:** managed inference through our own proxy. The app connects to it as a custom OpenAI-compatible endpoint, and each user authenticates with a per-user token. Bring-your-own-key and subscription sign-in are advanced options only. Check each provider's terms of service before you enable subscription sign-in in a commercial build.
- **Live sessions:** a cheap model. Shortlist: Claude Haiku 5.5, DeepSeek V4.1 Flash, MiniMax M3.1 Flash or Xiaomi MiMo v2.6 Flash. Choose with the question-bank test (below), not by price alone.
- **Mock interviews:** Sonnet-class model (paid feature). Test whether it is good enough before you use Opus.
- **Content generation:** one-time run with Opus 5.5 or Sonnet 5.5 through the Batch API (about $10–20 for 1,000 questions). Generate an explanation, a grading rubric, the common wrong answers, and follow-up questions for each question. A banker reviews the result.
- **Numeric grading:** deterministic code, not a model.
- **Classification cascade (JEV or similar):** not at launch. Test it on mistake classification after there are real student answers.

### Cost model (modeled, not measured)

| | Per session | Typical user (20 sessions per month) | Heavy user (60 sessions per month) |
|---|---|---|---|
| Cheap tier (Haiku-class) | ~$0.02–0.05 | ~$0.50–1.00 | ~$1.50–3.00 |
| Sonnet 5.5 | ~$0.68 | ~$13.50 | ~$40 |
| Opus 5.5 | ~$1.35 | ~$27 | ~$81 |

Assumptions: about 30 model calls per session, about 1M cached input tokens, 60K new input tokens, and 45K output tokens.
The cache read price decides the ranking. Use long cache TTLs, because learners often pause for more than 5 minutes.
**Next step:** measure 10–20 real sessions with the in-app cost meter and replace these figures.

### Cost levers

Prompt caching, shorter IB-specific prompts, earlier compaction, lower thinking effort for drills, non-AI paths (code grading, flashcards, pre-written explanations), and the Batch API for offline work.

## Question-bank evaluation

Use 100–200 bank questions with realistic right, wrong, and partly right student answers. Measure the grading agreement and the explanation error rate of each candidate model. For each task, choose the cheapest model that meets the accuracy target. Use a high accuracy target for explanations.
Write all content ourselves. Do not use copied content from BIWS, WSO, Vault, or M&I.

## Pricing: **Open**, starting points to test

- Subscription with a recruiting-season pass, not credits as the main model.
  - Monthly: $29
  - Season pass (4 months): $79
  - Full cycle (12 months): $149
- Credits only for expensive extras: include a few mock interviews per month, and sell extra packs (for example, 5 for $10).
- No permanent free tier. A trial is still recommended: 3 sessions and 1 mock interview, no card required, about $1 of cost per sign-up. **Open.**
- Later: group licenses for clubs and career centers.
- Set prices against current BIWS, WSO, Wall Street Prep, and M&I pricing.

## Security: required before launch

1. Limit agent file access to attached files only. Upstream defaults to the user's whole home directory.
2. Remove the Coding Questions plugin, which runs code without a sandbox, and remove community plugin installation.
3. Keep the provider API key on the server only. The proxy accepts only listed models and request sizes, and it enforces usage caps and rate limits for each user.
4. Set a spending limit and billing alerts on the provider account.
5. Sign macOS and Windows builds. Serve updates over HTTPS from a feed we control.

Also required:
- Use an established auth provider. Store the session token in the OS keychain.
- Use Stripe Checkout and verify webhook signatures.
- Collect as little data as possible. Write a privacy policy that discloses model providers. Support account deletion and data export.
- Set a minimum user age.
- Monitor dependency vulnerabilities, and merge upstream security fixes.
- Run a penetration test of the proxy and account system before launch.

## Build order

1. Rebrand and build our own signed installer and update feed.
2. Finance-problem plugin with deterministic grading, forked from `coding-questions`.
3. IB instructions plugin and curriculum import.
4. Mock-interview view.
5. Managed proxy and sign-in.
6. Question bank, dashboard, and flashcards, based on alpha feedback.
