# Third-party notices

## RUA Leaderboards

This fork is based on [Littleor/RUA-Leaderboards](https://github.com/Littleor/RUA-Leaderboards).
The original [Apache License 2.0](LICENSE), bundled copyright notices and
[Inter font license](.github/badges/OFL.txt) are retained. The published frontend
snapshot comes from the upstream `homepage` branch at the [recorded revision](vendor/homepage.sha).
The fork adds LIBERO-PRO, adjusts paths and links for deployment, and extends
the build, synchronization, validation and documentation. See the [README](README.md)
for the original project's citation.

## VLA Leaderboard

The LIBERO-PRO registry extract and metadata are derived from
[k1000dai/vlaleaderboard](https://github.com/k1000dai/vlaleaderboard).
The [snapshot](data/libero-pro/upstream/vla-leaderboard.json) links to the exact
commit of both source files. The fork extracts the relevant entries, converts
fractions to percentages for display and annotates evaluation protocols.
The [source audit](docs/VLA_SOURCES.md) distinguishes reported data from local annotations.

The following notice applies to the VLA Leaderboard material.

```text
MIT License

Copyright (c) 2025 k1000dai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Research results

Credit for reported results and benchmark definitions belongs to the cited
authors. These include [LIBERO-PRO](https://arxiv.org/abs/2510.03827),
[ASPIRE](https://arxiv.org/abs/2607.00272), [RATs](https://arxiv.org/abs/2606.19419)
and [SPAR](https://arxiv.org/abs/2612.22941). See individual entries for model
papers and result sources. The fork does not claim independent replication.
