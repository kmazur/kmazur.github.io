# Krzysztof Mazur

A static personal website with browser tools, engineering notes and references. GitHub Pages serves the files directly. The tools use native JavaScript modules and run entirely in the browser.

## Run locally

From the repository root, start a local HTTP server with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [the homepage](http://127.0.0.1:8000/). Use HTTP for the JSON requests, SVG symbols and module imports. Serving the site requires no package installation or build step.

| Area | Purpose |
| --- | --- |
| [Homepage](index.html) | Tools, selected notes and archive links |
| [AI Cost Estimator](tools/cost-estimator/) | Session and monthly cost simulations using a saved model catalog |
| [Travel Checklist](experiments/web/travel/) | Searchable packing list with local progress |
| [Drafts](content/drafts/), [data](data/), [media](media/), [references](references/) | Markdown notes and supporting materials |

## Design

[Shared styles](assets/site.css) define typography, navigation, controls and both palettes. [The theme switch](assets/site.js) follows the system preference until a visitor chooses a theme. The homepage, estimator and checklist include their navigation as static HTML so the links work without JavaScript. Keep the three headers in sync when changing routes.

[Homepage styles](archive.css) handle the archive layout. [The terrain illustration](assets/terrain.js) draws the mesh over a static SVG background. [Tool artwork](assets/tools.svg) and [icons](assets/icons.svg) use SVG symbols. The former `design-1.html` through `design-12.html` URLs redirect to the homepage.

The site serves Latin variable subsets of Geist and Geist Mono locally. The font files come from `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` version 5.3.1. The [Geist](assets/fonts/geist-LICENSE.txt) and [Geist Mono](assets/fonts/geist-mono-LICENSE.txt) licenses accompany the fonts.

## Check changes

Use Node.js 24.8 or later in the 24.x line, npm and Python 3. Stop any server on port 8000 first. Playwright starts and stops its own loopback server.

```sh
npm ci
npx playwright install chromium
npm run check
```

- `npm run lint:html` validates the homepage, legacy redirects and both browser tools.
- `npm test` exercises the estimator and checklist logic using Node’s built-in test runner.
- `npm run test:browser` checks links, redirects, layouts, accessibility and interactive behavior in Chromium. The tests use local data and exercise both themes.

[Repository checks](.github/workflows/check.yml) run on pushes and pull requests.
