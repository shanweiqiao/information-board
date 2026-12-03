---
title: "SPRI · MoE Upcycling for Speech Translation"
description: "Use spectral partitioning and residual initialization to upcycle a dense speech model into a mixture of experts for data-constrained speech-to-text translation."
---

SPRI retains the dense feed-forward network as a shared expert. It decomposes the down-projection matrix by singular value and uses separate spectral components to initialize routed experts. Experiments use Qwen3-ASR for speech-to-text translation under limited training data.

I am the first author. The paper appeared in the main proceedings of EMNLP 2026.

## Resources

- [Paper](https://aclanthology.org/2026.emnlp-main.2047/)
- [Training and evaluation code](https://github.com/shanweiqiao/SPRI)
