// Browser entry for the static demo (docs/). Loads the bundled SAMPLE data and installs
// window.RR_API, which public/app.js uses instead of fetch() when it is present.

import { createDemoEngine, createDemoApi } from './engine.js';

const enginePromise = fetch('demo-data.json')
  .then((r) => {
    if (!r.ok) throw new Error(`Could not load demo data (HTTP ${r.status})`);
    return r.json();
  })
  .then((bundle) => createDemoEngine(bundle));

window.RR_API = createDemoApi(enginePromise);
