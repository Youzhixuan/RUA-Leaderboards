# LIBERO-PRO source audit

The initial import used VLA Leaderboard commit
[`c5b3dde`](https://github.com/k1000dai/vlaleaderboard/tree/c5b3dde8ae3d20e0b805a47dd7ccb6b542acd427).
The [LIBERO_PRO declaration](https://github.com/k1000dai/vlaleaderboard/blob/c5b3dde8ae3d20e0b805a47dd7ccb6b542acd427/src/data/benchmarks.ts#L456-L562)
contains seven scores referencing seven entries in
[MODELS](https://github.com/k1000dai/vlaleaderboard/blob/c5b3dde8ae3d20e0b805a47dd7ccb6b542acd427/src/data/models.ts).
The import preserves these fractions and their suite-level metrics. The
[current snapshot](../data/libero-pro/upstream/vla-leaderboard.json) identifies
the last commit that changed the imported data. The registry's own
`lastUpdated` field predates some results.

## Four-suite registry entries

The [official LIBERO-PRO table](https://github.com/Zxy-MLlab/LIBERO-PRO#-libero-pro-model-leaderboard)
defines numbers from 0 to 1. These five totals and all 92 available detail
values match the VLA registry. A suite is one of Goal, Spatial, LIBERO-10 and
Object. In the official [evaluation configuration](https://github.com/Zxy-MLlab/LIBERO-PRO#custom-evaluation-optional),
Pos denotes Swap, Sem denotes Language, Obj denotes an object attribute
change, and Env denotes a change of environment. The `obj_` prefix identifies
the Object **suite**. The `_obj` suffix identifies an object **perturbation**.

| Registry ID | Published total | Metrics per suite | Checkpoint evidence |
| --- | ---: | --- | --- |
| `pi0.5` | 53% | Obj, Pos, Sem, Task, Env | Single official checkpoint |
| `openvla` | 52% | Obj, Pos, Sem, Task, Env | Four official suite checkpoints |
| `x-vla` | 46% | Obj, Pos, Sem, Task | Unspecified |
| `pi0` | 44% | Obj, Pos, Sem, Task, Env | Single official checkpoint |
| `molmoact` | 41% | Obj, Pos, Sem, Task | Unspecified |

[Zhou et al., version 2, §5.1](https://arxiv.org/html/2510.03827v2#S5.SS1)
specify 50 episodes per task for OpenVLA, Pi0 and Pi0.5. The paper does
not establish the same setting for x-VLA or Molmoact. The official table
omits Env for those two. Neither the table nor the registry defines how
the total weights individual tasks or suites, or whether an unperturbed
split enters the denominator. Treat the totals as **Protocol Unverified**
and retain the raw details. In particular, a mean of the displayed cells
may differ from the reported total because the cells are rounded.

## Agent evaluations on six splits

Both studies use code-generating robot agents. Each evaluates the Object,
Goal and Spatial suites under Pos and Task only. These totals exclude
LIBERO-10, None, Env, Language and object attribute changes. The number
of trials and test-time methods differ, so these are separate protocols.
The registry's name alone does not determine the model type.

| Source | Object Pos / Task | Goal Pos / Task | Spatial Pos / Task | Published total |
| --- | ---: | ---: | ---: | ---: |
| [ASPIRE v2, Table 5](https://arxiv.org/html/2607.00272v2#A2.T5) | 98% / 95% | 81% / 45% | 51% / 60% | 72% |
| [RATs v1, Table 1](https://arxiv.org/html/2606.19419v1#S4.T1) | 61% / 63% | 43% / 36% | 29% / 31% | 43.8% |

- **ASPIRE.** [§§3.1–3.3 and Figure 4](https://arxiv.org/html/2607.00272v2#S3)
  describe Claude Opus 4.6 writing a Python program per task. Evaluation
  uses 50 held-out seeds (1–50) after debugging on seeds 51–65. Six
  splits × 10 tasks × 50 seeds gives 3,000 trials. Appendix B.1, Table 5
  explicitly reports macro-averages of 77% for Pos and 67% for Task.
  The paper supplies the six detail values above. The registry stores
  the overall score and mentions Pos and Task in a note.
- **RATs.** [§§3.5 and 4.1–4.2](https://arxiv.org/html/2606.19419v1#S4)
  describe code policies with a frozen library of learned skills. The
  Table 1 mean covers six equally sized splits. [Appendix D.2, Table 11](https://arxiv.org/html/2606.19419v1#A4.SS2)
  specifies 10 tasks per split and 10 initial states per task, or 600
  trials. The separate Table 4 ablation uses five trials per task for
  RATs Exec. Its values cannot substitute for Table 1.

## Import boundary

The [importer](../scripts/sync-vla-leaderboard.mjs) reads the two Git blobs at
one revision. TypeScript parses the syntax tree without executing downloaded
code. Only literal fields from the target benchmark and referenced metadata
are extracted. Dynamic expressions in the target data, unknown metric
definitions, invalid units, missing models, deleted rows or changed protocol
evidence stop the import before the snapshot is replaced. A new row needs
independent evidence before it can share an existing protocol's rank.
