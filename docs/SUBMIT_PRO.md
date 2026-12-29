# Submit a LIBERO-PRO result

Open a pull request against this fork. Select this repository as the base in GitHub's comparison view. For corrections, include the old number, the proposed number and the source for each.

1. Identify the model, checkpoint, inference mode, model type and action interface. Reuse an existing identity when it matches. Leave uncertain classifications as `Unknown`.
2. In [sources.json](../data/libero-pro/sources.json), cite the paper URL, version and table. Record the suites, perturbations, aggregation rule, episode counts and exclusions. Choose an existing protocol only if all relevant settings match. An unclear protocol gets no rank.
3. Add percentage scores to [local/results.json](../data/libero-pro/local/results.json). Use the SPAR entries as examples. Omit missing splits. Cite separate evidence for per-perturbation values and describe any differences from the benchmark defaults. Do not estimate bar heights.
4. Follow the [build instructions](../README.md#build-and-sync). Commit the reviewed source changes and refreshed [leaderboard.json](../data/libero-pro/generated/leaderboard.json). Include the evaluation details and test outcome in your PR.

We publish paper results as aggregates. The [sample submission format](../SUBMIT.md) is for other benchmarks.
