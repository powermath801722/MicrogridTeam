import { describe, it, expect } from 'vitest';
import { EngineError, vErr, warn } from './errors.js';

describe('errors.js (ADR 0002 section 0.5)', () => {
  it('EngineError carries code, path, message, details (engine constructor order)', () => {
    const e = new EngineError('LENGTH', 'pv.profile', 'bad length', { got: 3 });
    expect(e).toBeInstanceOf(Error);
    expect([e.name, e.code, e.path, e.message, e.details]).toEqual(['EngineError', 'LENGTH', 'pv.profile', 'bad length', { got: 3 }]);
  });
  it('tolerates the one- and two-argument forms', () => {
    const a = new EngineError('UNKNOWN_SAMPLE');
    expect([a.code, a.path, a.message]).toEqual(['UNKNOWN_SAMPLE', '', 'UNKNOWN_SAMPLE']);
    const b = new EngineError('X', 'just text');
    expect([b.path, b.message]).toEqual(['', 'just text']);
  });
  it('vErr has a fixed key order and optional extras', () => {
    expect(Object.keys(vErr('A', 'site.x', 'm'))).toEqual(['code', 'path', 'message']);
    const e = vErr('A', 'site.x', 'm', { value: 5, bound: { min: 0, max: 1 }, line: 3, row: 2 });
    expect(Object.keys(e)).toEqual(['code', 'path', 'message', 'row', 'line', 'bound', 'value']);
  });
  it('warn defaults to severity warn, orders keys and validates severity', () => {
    expect(warn('C', 'genset', 'msg')).toEqual({ code: 'C', severity: 'warn', module: 'genset', message: 'msg' });
    expect(Object.keys(warn('C', 'm', 'x', { severity: 'info', result_key: 'a.b' }))).toEqual(['code', 'severity', 'module', 'message', 'result_key']);
    expect(() => warn('C', 'm', 'x', { severity: 'loud' })).toThrow(EngineError);
  });
});
