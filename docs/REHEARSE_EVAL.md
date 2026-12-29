# Rehearse-4B independent evaluation

On 29 December 2026, a closed-loop evaluation of the public
[Rehearse-4B-LIBERO checkpoint](https://huggingface.co/zcheng256/Rehearse-4B-LIBERO/tree/c8113d0439852ced6cd008d0185ed466324f2100)
at SFT step 2,560 produced **10,000 scored episodes**. The model generated fresh
actions for 2,000 original LIBERO episodes and 8,000 LIBERO-PRO episodes.
All Rehearse scores below come from this evaluation or the separate replay
identified below. The cited papers document comparison protocols.

## LIBERO-PRO

Each perturbation covers 40 tasks across four suites, with 50 initial states
per task (indices 0–49). Each suite cell counts successes out of 500 per perturbation.

| Perturbation | Spatial | Object | Goal | Long | Successes | Success rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Language | 447 | 497 | 428 | 359 | 1,731 / 2,000 | 86.55% |
| Object | 439 | 451 | 365 | 247 | 1,502 / 2,000 | 75.10% |
| Swap | 121 | 204 | 47 | 19 | 391 / 2,000 | 19.55% |
| Task | 224 | 40 | 88 | 27 | 379 / 2,000 | 18.95% |
| All four | 1,231 | 1,192 | 928 | 652 | **4,003 / 8,000** | **50.0375%** |

The four rates carry equal weight, matching the counts per perturbation in
[PEAR Table 3](https://arxiv.org/html/2611.18562v2#A3.T3). The leaderboard displays **50.04%**.
The average excludes unperturbed tasks and the [environment changes omitted from the public release](https://github.com/Zxy-MLlab/LIBERO-PRO/issues/9).
[SPAR Table 13](https://arxiv.org/html/2612.22941v2#A6.T13)
uses different task counts and 1,510 episodes. The exact mapping to those
episodes is unknown, so this report gives no score for that protocol.

### Task and Swap subset

Selecting initial states 1–10 as in [RoboHarness-RL Appendix A.1](https://arxiv.org/html/2611.32016#A1.T1)
gives 100 episodes per suite per perturbation. These **800 episodes are
already included** in the 8,000 above.

| Perturbation | Spatial | Object | Goal | Long | Successes | Success rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Task | 43 | 7 | 18 | 4 | 72 / 400 | 18.00% |
| Swap | 22 | 42 | 12 | 2 | 78 / 400 | 19.50% |
| Both | 65 | 49 | 30 | 6 | **150 / 800** | **18.75%** |

## Original LIBERO and replay

Replaying the [authors’ released actions](https://huggingface.co/datasets/zcheng256/rehearse-4b-libero-eval-results/tree/aec211635265377be80e74d3449f977b303bd43f/traces)
without model inference reproduced all 2,000 published verdicts. Fresh inference
solved 13 fewer episodes (−0.65 percentage points). Long accounted for 12 of the 13 net losses.
The original leaderboard rounds 87.15% to **87.2%**. Hardware and concurrency
differed from the original setup. The cause of the gap is unknown.

| Evaluation | Spatial / 500 | Object / 500 | Goal / 500 | Long / 500 | Successes | Success rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Independent inference | 441 | 496 | 434 | 359 | 1,730 / 2,000 | 86.50% |
| Published action replay | 444 | 494 | 434 | 371 | 1,743 / 2,000 | 87.15% |

## Run settings and verification

The [Rehearse evaluator](https://github.com/JayCheng113/Rehearse-4B/tree/eeee09e3d2f605fa76be9b4188780905ee73e891)
used [TurboRUA](https://github.com/Littleor/TurboRUA/tree/742b00148a5af9113363fac0a7cffbd7c36c4d7a)
with RTX 4090 GPUs, CUDA 12.9, PyTorch 2.13.0 and vLLM 0.28.0. Decoding was
greedy with temperature 0 and thinking disabled. The run and simulator seeds
were 64 and 7. Each episode used two 512 × 512 RGB views and interaction history.
The simulator determined success. Spatial, Object, Goal and Long allowed 220,
280, 300 and 520 native steps respectively. Failures include 269 step limits
and one parse failure on LIBERO, plus 3,992 step limits and five parse failures on PRO.

Checks against seven run archives verified all 10,000 distinct episode keys,
record hashes, actions, step counts and outcomes. The original 10,000-row
results CSV has SHA-256 `818047cf8587344d6557e8529bbff78bca60c364674537cf3068d60dd5669377`.
