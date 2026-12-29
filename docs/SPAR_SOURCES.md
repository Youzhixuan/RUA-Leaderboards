# LIBERO-PRO results from SPAR and PEAR

The [local results](../data/libero-pro/local/results.json) record published
percentages. Each entry is **Paper Reported**. The site has no episode logs,
agent traces or replay files for these evaluations. The [source registry](../data/libero-pro/sources.json)
defines the protocols and links to the papers.

## SPAR versions and scoring

Checked the [arXiv version history](https://arxiv.org/abs/2612.22941) on
29 December 2026. Zhang et al. changed “Native Robot Control” in the title
of [v1, 14 December](https://arxiv.org/html/2612.22941v1#S5.T3) to
“Native Robot Use” in [v2, 20 December](https://arxiv.org/html/2612.22941v2#S5.T3).
All 14 numeric entries in the LIBERO-Pro column of Table 3 agree across
versions. We retain the v1 attribution and record v2 as the latest version
checked. Four frontier model rows have no LIBERO-Pro score.

In [v2 §5.1](https://arxiv.org/html/2612.22941v2#S5.SS1) and
[Appendix F, Table 13](https://arxiv.org/html/2612.22941v2#A6.T13), the authors
specify 10 episodes per task and 1,510 perturbed episodes in total. Language
has 400 episodes, Object 370, Swap 380 and Task 360. Each category contributes
one quarter of the final score. The unperturbed (`none`) and environment
(`env`) splits are excluded. The appendix gives a temperature of 0.2 and
top-p of 0.95. The site identifies this protocol as `macro-1510`.

### SPAR-9B

SPAR uses the [native JSON action interface](https://arxiv.org/html/2612.22941v2#S2.SS1).
The two Co-SFT modes share a pre-RL checkpoint. The authors released separate
LIBERO RL checkpoints for Fast and Think. All numbers below are percentages.
An em dash means there is no independent numerical label for that cell.

| Checkpoint | Inference mode | Average | Language | Object | Swap | Task |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [LIBERO RL Fast](https://huggingface.co/manyuan97/SPAR-9B-RL-LIBERO-Fast) | Fast (0-CoT) | 80.25 | — | — | 62.9 | 80.2 |
| [LIBERO RL Think](https://huggingface.co/manyuan97/SPAR-9B-RL-LIBERO-Think) | Think | 78.11 | 96 | — | — | — |
| [Co-SFT](https://huggingface.co/manyuan97/SPAR-9B-CoSFT) | Fast (0-CoT) | 68.86 | — | — | — | — |
| [Co-SFT](https://huggingface.co/manyuan97/SPAR-9B-CoSFT) | Think | 73.95 | — | — | — | — |

[Figure 8b](https://arxiv.org/pdf/2612.22941v2#page=15) prints the Fast
Task and Swap scores in green. We attribute the single blue “96” over
Language to Think, following the legend. The adjacent Fast bar has no
separate label. The figure omits Object, and the other three groups of
bars belong to LIBERO-Plus. We did not estimate bar heights, infer missing
scores from averages or copy the LIBERO-2000 suite scores.

The [Fast model card](https://huggingface.co/manyuan97/SPAR-9B-RL-LIBERO-Fast#evaluation-summary)
reports **79.15%**. Both paper versions and the [project page](https://manyuan97.github.io/spar/)
report **80.25%**. The sources do not establish that the card describes the
same evaluation run. We use the paper consistently and flag the discrepancy
on the Fast entry. The Think and Co-SFT cards agree with Table 3.

### Other Table 3 results under the SPAR protocol

The linked model papers identify the methods. The averages come from
[SPAR Table 3](https://arxiv.org/html/2612.22941v2#S5.T3), and the four
explicit Swap values come from [§5.2, point 3](https://arxiv.org/html/2612.22941v2#S5.SS2).
A printed zero is a measured value. The VLA action heads below describe
the models' architectures.

| Model | Checkpoint, reasoning mode or action head | Average (%) | Swap (%) |
| --- | --- | ---: | ---: |
| [StarVLA-FAST](https://arxiv.org/abs/2604.05014) | FAST Action | 44.34 | — |
| [StarVLA-GR00T](https://arxiv.org/abs/2604.05014) | Flow DiT-B | 43.96 | 0.0 |
| [ABot-M0](https://arxiv.org/abs/2602.11236) | DiT Manifold | 49.73 | 2.1 |
| [StarVLA-OFT](https://arxiv.org/abs/2604.05014) | Parallel MLP/L1 | 50.29 | 0.0 |
| [Xiaomi-Robotics-0](https://arxiv.org/abs/2602.12684) | 16L Flow DiT | 49.67 | 1.6 |
| [Qwen3.5-9B](https://huggingface.co/Qwen/Qwen3.5-9B) | Base, Fast (0-CoT) | 0.00 | — |
| [Qwen3.8-27B](https://huggingface.co/Qwen/Qwen3.8-27B) | Base, xhigh | 1.89 | — |
| [PEAR-27B](https://arxiv.org/abs/2611.18562) | LIBERO only, low | 18.55 | — |

## Why PEAR xhigh and π0.5 have separate protocols

SPAR calls its 1,510-episode split a match for PEAR. Yet
[Tang et al., PEAR v2, Appendix C, Table 3](https://arxiv.org/html/2611.18562v2#A3.T3)
gives different evaluation details for two matching totals. We retain the
SPAR cross-references, list each result once under the more specific source
and keep both out of the 1,510-episode ranking. Equal totals alone cannot
establish that the authors used the same runs.

| Model | Protocol | Average (%) | Language | Object | Swap | Task |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [PEAR-27B, LIBERO only, xhigh](https://huggingface.co/mit-han-lab/Qwen3.8-27B-PEAR-LIBERO_only) | `pear-8000` | 62.1 | 73.3 | 60.2 | 57.5 | 57.4 |
| [π0.5, LIBERO SFT](https://arxiv.org/abs/2504.16054) | `pear-suites` | 53.3 | 95.8 | 96.0 | 20.8 | 0.75 |

- **PEAR xhigh** uses 2,000 episodes per perturbation, or 8,000 in total.
  Table 3 gives the four-way mean. PEAR Table 4 includes unperturbed tasks
  and reports 64.5% under that broader definition. The low-effort 18.55%
  entry follows SPAR because PEAR Table 3 covers xhigh only.
- **π0.5** uses PEAR's published aggregation of the four suites in
  [Zhou et al., LIBERO-PRO v1, §5 and Tables 2–5](https://arxiv.org/html/2510.03827v1#S5.T2).
  Zhou et al. specify 50 episodes per task. PEAR averages the suite scores
  within each of the four perturbations before taking the four-way mean.
  The site preserves PEAR's reported precision. The [VLA registry entry](VLA_SOURCES.md)
  separately reports 53% with environment metrics and an unspecified total
  formula.
