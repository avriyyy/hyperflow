# Hyperflow public site

Run `npm ci` from the repository root with Node.js 24 or later. Use `npm run check:site` to check the source and `npm run build:site` to build and verify the HTML pages, guides, links, template previews and installer metadata. The web build generates `website/dist` and Nginx includes in `website/.ssr`.

The production site uses the Dockerfile at `website/Dockerfile` with the repository root as its build context. It serves static content on port 3000 with a health check at `/api/status`. The image has no desktop engine, database or provider credentials.

The build reads the public GitHub star count for the navbar when available. The container refreshes `/github-stars.json` every ten minutes and keeps the last valid count if GitHub is unavailable. Browsers read the count from this site.

```sh
docker build -f website/Dockerfile -t hyperflow-site .
docker run --rm -p 127.0.0.1:3000:3000 hyperflow-site
```

With Python Playwright and its Chromium browser installed, run `python3 website/smoke.py http://127.0.0.1:3000`. A second argument names a screenshot directory. The test checks the destinations of installer links without downloading the packages.

After a stable release has all six installers and SHA256SUMS, run `gh api repos/avriyyy/hyperflow/releases/latest | node website/release.mjs`. Verify the changes to `website/release.json` and the release notes before deploying. Download links go directly to GitHub Releases.

Product videos are silent recordings of scripted agent actions in the desktop editors. The Circuits recording follows the Distance alarm example through wiring, Run, the sensor control and the Serial output. Keep both MP4 resolutions and matching WebP posters in `website/media/films`. A build updates their versioned URLs.
