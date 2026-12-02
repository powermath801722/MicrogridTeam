// Lazy, optional access to modules owned by other teammates (engine, sample sites, defaults, PV).
// import.meta.glob resolves at build time and yields an empty map when a file does not exist yet,
// so the shell always builds. Each getter resolves to the module namespace, or null when absent.
// Tests pass a fake `services` object (same shape) to <App services={...} />.

const groups = {
  client: import.meta.glob('../engine/worker-client.js'),
  schema: import.meta.glob('../engine/schema.js'),
  samples: import.meta.glob('../data/sample-site/index.js'),
  defaults: import.meta.glob('../data/defaults.js'),
  pv: import.meta.glob('../data/pv/index.js'),
  pvwatts: import.meta.glob('../data/pv/pvwatts-client.js'),
};

const cache = new Map();

function loader(name) {
  return () => {
    if (!cache.has(name)) {
      const keys = Object.keys(groups[name]);
      cache.set(name, keys.length ? groups[name][keys[0]]().catch(() => null) : Promise.resolve(null));
    }
    return cache.get(name);
  };
}

let enginePromise = null;

export const defaultServices = {
  getSchema: loader('schema'),
  getSamples: loader('samples'),
  getDefaults: loader('defaults'),
  getPv: loader('pv'),
  getPvwattsClient: loader('pvwatts'),
  /** The engine client is created once per app (ADR 0002 section 3.13). */
  getEngine() {
    if (!enginePromise) {
      enginePromise = loader('client')().then((m) => (m && m.createEngineClient ? m.createEngineClient() : null));
    }
    return enginePromise;
  },
  fetch: (...args) => globalThis.fetch(...args),
};
