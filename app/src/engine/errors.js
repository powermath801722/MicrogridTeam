// errors.js: the error-convention helpers of ADR 0002 section 0.5.
// Owner: data-schema-engineer (Sam). Pure, no I/O, no clock, no randomness.
//
// Three channels (ADR 0002 section 0.5):
//   1. validation errors   -> returned as { ok:false, errors: ValidationError[] }   (vErr)
//   2. EngineError         -> thrown for contract violations inside the engine       (EngineError)
//   3. warnings            -> returned in the Result                                 (warn)
//
// Key order of every object built here is fixed by construction so that a Result that contains
// warnings still serialises canonically (ADR 0002 section 0.4 rule 7).

/**
 * Thrown for contract violations inside the engine (wrong array length, NaN produced,
 * impossible state). These are bugs, not user errors. `index.js` converts them to
 * `{ ok:false, errors:[{ code:'ENGINE_'+code, ... }] }`.
 *
 * Constructor order used by every engine module: (code, path, message, details).
 * `new EngineError('UNKNOWN_SAMPLE')` and `new EngineError('X', 'message text')` are tolerated:
 * with two arguments the second one is the message.
 */
export class EngineError extends Error {
  /**
   * @param {string} code UPPER_SNAKE, stable and testable
   * @param {string} [path] dotted path, for example 'design.bess.kwh_usable'
   * @param {string} [message] plain English
   * @param {any} [details] JSON-safe extra data
   */
  constructor(code, path, message, details) {
    let p = path;
    let m = message;
    if (m === undefined) {
      m = p === undefined || p === '' ? String(code) : String(p);
      p = '';
    }
    super(m);
    this.name = 'EngineError';
    this.code = String(code);
    this.path = p === undefined || p === null ? '' : String(p);
    this.details = details === undefined ? null : details;
  }
}

/**
 * Build a ValidationError. Key order: code, path, message, then row, line, bound, value when given.
 * @param {string} code
 * @param {string} path dotted path prefixed with site., design. or assumptions.
 * @param {string} message plain English, with the field name and bound included (REQ-SEC-03 AC1)
 * @param {{ row?: number, line?: number, bound?: {min:number,max:number}, value?: any }} [extra]
 * @returns {{ code: string, path: string, message: string, row?: number, line?: number, bound?: {min:number,max:number}, value?: any }}
 */
export function vErr(code, path, message, extra) {
  const e = { code: String(code), path: String(path), message: String(message) };
  if (extra) {
    if (extra.row !== undefined) e.row = extra.row;
    if (extra.line !== undefined) e.line = extra.line;
    if (extra.bound !== undefined) e.bound = extra.bound;
    if (extra.value !== undefined) e.value = extra.value;
  }
  return e;
}

const SEVERITIES = Object.freeze(['info', 'warn', 'block']);

/**
 * Build a Warning. Key order: code, severity, module, message, then result_key when given.
 * Severity defaults to 'warn'. 'block' is accepted here but is not allowed in a successful Result
 * (anything that must block is a validation error).
 * @param {string} code
 * @param {string} module engine module name, for example 'genset'
 * @param {string} message
 * @param {{ severity?: 'info'|'warn'|'block', result_key?: string }} [extra]
 */
export function warn(code, module, message, extra) {
  const severity = extra && extra.severity !== undefined ? extra.severity : 'warn';
  if (!SEVERITIES.includes(severity)) {
    throw new EngineError('BAD_SEVERITY', 'warning.severity', "Warning severity must be 'info', 'warn' or 'block'.");
  }
  const w = { code: String(code), severity, module: String(module), message: String(message) };
  if (extra && extra.result_key !== undefined) w.result_key = extra.result_key;
  return w;
}
