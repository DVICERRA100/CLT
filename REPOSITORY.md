# CLT repository

Private repository: https://github.com/DVICERRA100/CLT. The authenticated personal account is DVICERRA100; the branch is main.

This repository contains the completed desktop v3.1 application, tests, import fixtures, deterministic source data, original reference PDFs, project instructions and current verification. Runtime files and protected source bytes are unchanged by repository preparation. Commit identity uses the verified account’s GitHub noreply address.

Dependencies, virtual environments, credentials, caches, ZIP archives, full generated browser galleries/downloads and interrupted historical QA runs remain local and are ignored. Selected current screenshots, reports and required source fixtures remain tracked. Incidental workstation paths in selected docs/evidence are normalized; Library/source identifiers retain their provenance purpose.

Start the preview with `node visualizer/server.mjs`. Install test dependencies with `npm ci` in visualizer, then run `npm test`; Python foundation tests use the dependencies in requirements.txt. Desktop browser checks use `npm run test:browser` after installing visualizer development dependencies and starting the preview.

No GitHub Actions workflow is configured initially. CI status must be inspected for the pushed commit; absent workflows/checks are not reported as passing CI. This upload is version control, not deployment.
