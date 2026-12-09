# legacy/ — retired v1 backend

This folder holds CogniGraph v1: the FastAPI + Brian2 app (`backend/`, `frontend/`, `tests/`, `Dockerfile`, `fly.toml`).
It is kept for reference only. It is **not** built, tested or deployed, and nothing in v2 imports it.

The live app is v2: a single static file built from `../src/` into `../dist/index.html`. See the root [README](../README.md) and [CONTRACTS](../CONTRACTS.md).
