// common/reference: what the queries of every reference table share (ADR-006): the condition that picks the version
// of a row by a date. Infrastructure: it never imports a module, and it has no Nest class, so a file of queries that
// uses it stays plain SQL.
export { inForceOn } from './in-force.js';
