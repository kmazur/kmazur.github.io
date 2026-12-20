# AI Cost Estimator

[Serve the repository](../../README.md#run-locally) and open [the estimator](http://127.0.0.1:8000/tools/cost-estimator/). All calculations run locally.

On small screens, expand **Session settings** to choose a preset, model and workload. Open **Estimate details** for assumptions and token counts. The model section includes expandable rates and limits.

## Reading the numbers

- **Session cost** covers the selected workload, including normal model calls, compaction calls and provider extras. Cache storage contributes a fee without counting the same input tokens twice.
- **Expected good-result cost** adjusts for modeled interruptions, retries, parallel agents and task success.
- **Monthly cost** uses the relative preset weights in Session mix and the selected workdays and sessions per day. Set all weights to zero to project the current session alone.
- **Inspect a turn** opens its API calls. Press Escape to return to the chart.

Prices, context limits, cache behavior, latency and success assumptions are saved in [constants.js](js/constants.js). These scenario estimates can differ from provider invoices or measured performance. The simulator warns when an input exceeds the chosen context window and continues to estimate the full workload.

**Share setup** copies a URL containing the settings in a Base64-encoded fragment. Anyone with the link can read the settings, including hourly rate and budget. [url-state.js](js/url-state.js) validates imports and handles older model IDs.

## Maintenance

Keep model IDs in `MODEL_ORDER` and provider defaults in sync with `MODELS`. Add entries to `MODEL_MIGRATIONS` when retiring IDs. When changing a slider, update its limits in [index.html](index.html) and `SLIDER_RANGES`. The browser tests compare the rendered controls against the simulation bounds.

[simulation.js](js/simulation.js) computes per-call prices, traces and portfolio projections. The selected session retains a trace for the charts. Model comparisons and sensitivity calculations skip unused call details. Run `npm run check` from the repository root after changing the estimator.
